import { basename } from 'node:path'

/** Passed by the startup task: start in the tray, no window. */
export const HIDDEN_ARG = '--hidden'

/** The installed app's exe (electron-builder names it after productName). */
export const INSTALLED_EXE_NAME = 'LED Strip.exe'

/** The part of Electron's `app` this module needs; tests pass a fake. */
export interface LoginItemApp {
  isPackaged: boolean
  getAppPath(): string
  setLoginItemSettings(settings: { openAtLogin: boolean; path: string; args: string[] }): void
  getLoginItemSettings(options: { path: string; args: string[] }): { openAtLogin: boolean }
}

/** Runs schtasks.exe; tests pass a fake. */
export type RunSchtasks = (args: string[]) => Promise<{ code: number; stdout: string; stderr: string }>

export interface AutostartDeps {
  app: LoginItemApp
  execPath: string
  /** DOMAIN\user, the account whose sign-in starts the app. */
  user: string
  schtasks: RunSchtasks
  /** Writes the task definition where schtasks can read it; returns its path. */
  writeTaskFile(xml: string): Promise<string>
  /** Whether a file exists; tests pass a fake. */
  fileExists(path: string): boolean
  log(message: string): void
}

/**
 * What to run at sign-in.
 *
 * Packaged: the app's own exe. In a development checkout `execPath` is
 * electron.exe, which needs the app folder as its first argument; it then
 * runs the last build in app/out (package.json "main").
 */
export function launchTarget(app: LoginItemApp, execPath: string): { path: string; args: string[] } {
  return app.isPackaged
    ? { path: execPath, args: [HIDDEN_ARG] }
    : { path: execPath, args: [app.getAppPath(), HIDDEN_ARG] }
}

export function taskName(user: string): string {
  // One task per Windows user; the name has no backslash (that would mean a folder).
  return `LED Strip autostart (${user.split('\\').pop()})`
}

const xmlEscape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Windows command-line quoting for one argument (paths with spaces). */
const quoteArg = (a: string) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a)

/**
 * The scheduled task, in Task Scheduler's XML format.
 *
 * - Logon trigger for this user only: it fires right at sign-in, unlike the
 *   "Run" registry list that Windows starts with a delay (~40 s measured).
 * - InteractiveToken + LeastPrivilege: runs on the user's desktop, as the
 *   user, without admin rights (needed for the tray icon and Bluetooth).
 * - Priority 5 = normal. The default for tasks is 7, below normal, which
 *   would make the app start and react slower.
 * - Battery settings off: a laptop on battery must still get the app.
 * - No time limit: the default would stop the app after 3 days.
 */
export function taskXml(user: string, target: { path: string; args: string[] }, enabled = true): string {
  const u = xmlEscape(user)
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>Starts LED Strip in the tray when you sign in.</Description>
  </RegistrationInfo>
  <Triggers>
    <LogonTrigger>
      <Enabled>true</Enabled>
      <UserId>${u}</UserId>
    </LogonTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>${u}</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>5</Priority>
    <Enabled>${enabled}</Enabled>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>${xmlEscape(target.path)}</Command>
      <Arguments>${xmlEscape(target.args.map(quoteArg).join(' '))}</Arguments>
    </Exec>
  </Actions>
</Task>
`
}

/**
 * Whether a task exported by `schtasks /Query /XML` will run. Task Scheduler
 * leaves `<Enabled>true</Enabled>` out (it is the default), and writes
 * `<Enabled>false</Enabled>` in `<Settings>` when the user disables the task.
 */
export function taskEnabled(exportedXml: string): boolean {
  const settings = /<Settings>([\s\S]*?)<\/Settings>/.exec(exportedXml)?.[1] ?? ''
  return !/<Enabled>\s*false\s*<\/Enabled>/.test(settings.replace(/<IdleSettings>[\s\S]*?<\/IdleSettings>/, ''))
}

const xmlUnescape = (s: string) =>
  s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

/** The program a task exported by `schtasks /Query /XML` starts, or null. */
export function taskCommand(exportedXml: string): string | null {
  const m = /<Command>([\s\S]*?)<\/Command>/.exec(exportedXml)
  return m ? xmlUnescape(m[1]).trim().replace(/^"(.*)"$/, '$1') : null
}

const samePath = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/**
 * Start with Windows, through Task Scheduler.
 *
 * Task Scheduler is the source of truth, not settings.json: the user can
 * also disable or delete the task there. Reading it costs a schtasks call
 * (~0.1 s), so the answer is cached in `enabled` and re-read by `refresh()`
 * when the window asks; the tray menu uses the cached value.
 */
export class Autostart {
  private _enabled = false

  constructor(private readonly deps: AutostartDeps) {}

  get enabled(): boolean {
    return this._enabled
  }

  async refresh(): Promise<boolean> {
    const task = await this.query()
    this._enabled = task !== null && taskEnabled(task)
    return this._enabled
  }

  /** The task's exported XML, or null when there is none. */
  private async query(): Promise<string | null> {
    const { code, stdout } = await this.deps.schtasks(['/Query', '/TN', taskName(this.deps.user), '/XML'])
    return code === 0 ? stdout : null
  }

  private async create(target: { path: string; args: string[] }, enabled = true): Promise<void> {
    const file = await this.deps.writeTaskFile(taskXml(this.deps.user, target, enabled))
    const r = await this.deps.schtasks(['/Create', '/TN', taskName(this.deps.user), '/XML', file, '/F'])
    if (r.code !== 0) throw new Error(`could not create the startup task: ${(r.stderr || r.stdout).trim()}`)
  }

  /**
   * What the task should start. Normally this copy of the app. But when the
   * development version turns autostart on while the task already starts an
   * installed copy that still exists, the installed copy stays: the
   * development version never takes the task over.
   */
  private async wantedTarget(): Promise<{ path: string; args: string[] }> {
    const own = launchTarget(this.deps.app, this.deps.execPath)
    if (this.deps.app.isPackaged) return own
    const task = await this.query()
    const command = task && taskCommand(task)
    if (command && samePath(basename(command), INSTALLED_EXE_NAME) && this.deps.fileExists(command)) {
      return { path: command, args: [HIDDEN_ARG] }
    }
    return own
  }

  /** Returns what Task Scheduler reports after the change. */
  async set(enabled: boolean): Promise<boolean> {
    const name = taskName(this.deps.user)
    if (enabled) {
      await this.create(await this.wantedTarget())
    } else {
      const r = await this.deps.schtasks(['/Delete', '/TN', name, '/F'])
      // Already gone is fine; anything else is a real error.
      if (r.code !== 0 && (await this.refresh())) {
        throw new Error(`could not remove the startup task: ${(r.stderr || r.stdout).trim()}`)
      }
    }
    return this.refresh()
  }

  /**
   * The first version of this feature used the "Run" registry list. If that
   * entry exists, remove it and keep the user's choice as a task instead,
   * so the app is never started twice at sign-in.
   */
  async migrateFromRunKey(): Promise<void> {
    const target = launchTarget(this.deps.app, this.deps.execPath)
    if (!this.deps.app.getLoginItemSettings(target).openAtLogin) return
    this.deps.log('moving autostart from the Run registry list to Task Scheduler')
    this.deps.app.setLoginItemSettings({ openAtLogin: false, ...target })
    await this.set(true)
  }

  /**
   * Installed app only: a task left by another copy of the app (the
   * development checkout, or an installation in another folder) is pointed
   * at this exe, so Windows starts the installed app at sign-in. A disabled
   * task stays disabled: that is the user's choice in Task Scheduler.
   */
  async adopt(): Promise<void> {
    if (!this.deps.app.isPackaged) return
    const task = await this.query()
    const command = task && taskCommand(task)
    if (!task || !command || samePath(command, this.deps.execPath)) return
    const enabled = taskEnabled(task)
    this.deps.log(`startup task started ${command}; pointing it at ${this.deps.execPath}`)
    await this.create(launchTarget(this.deps.app, this.deps.execPath), enabled)
  }
}

export function startedHidden(argv: readonly string[]): boolean {
  return argv.includes(HIDDEN_ARG)
}
