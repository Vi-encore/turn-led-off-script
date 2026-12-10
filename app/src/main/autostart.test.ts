import { describe, expect, it, vi } from 'vitest'
import {
  Autostart,
  HIDDEN_ARG,
  launchTarget,
  startedHidden,
  taskEnabled,
  taskName,
  taskXml,
  type LoginItemApp,
  type RunSchtasks,
} from './autostart'

const USER = 'DESKTOP-1\\User'

function fakeApp(isPackaged = false, runKeyOn = false) {
  return {
    isPackaged,
    getAppPath: () => 'D:\\my repo\\app',
    setLoginItemSettings: vi.fn(),
    getLoginItemSettings: vi.fn(() => ({ openAtLogin: runKeyOn })),
  } satisfies LoginItemApp
}

/** A tiny in-memory Task Scheduler. */
function fakeSchtasks() {
  const tasks = new Map<string, string>()
  const run: RunSchtasks = vi.fn(async (args: string[]) => {
    const name = args[args.indexOf('/TN') + 1]
    if (args[0] === '/Create') {
      tasks.set(name, files.get(args[args.indexOf('/XML') + 1])!)
      return { code: 0, stdout: 'SUCCESS', stderr: '' }
    }
    if (args[0] === '/Delete') {
      return tasks.delete(name) ? { code: 0, stdout: 'SUCCESS', stderr: '' } : { code: 1, stdout: '', stderr: 'not found' }
    }
    // /Query: Task Scheduler exports without the default <Enabled>true</Enabled>
    const xml = tasks.get(name)
    return xml
      ? { code: 0, stdout: xml.replace(/\s*<Enabled>true<\/Enabled>/g, ''), stderr: '' }
      : { code: 1, stdout: '', stderr: 'ERROR: The system cannot find the file specified.' }
  })
  const files = new Map<string, string>()
  const writeTaskFile = vi.fn(async (xml: string) => {
    const path = `C:\\tmp\\task${files.size}.xml`
    files.set(path, xml)
    return path
  })
  return { tasks, run, writeTaskFile }
}

function setup(app = fakeApp()) {
  const s = fakeSchtasks()
  const autostart = new Autostart({ app, execPath: 'C:\\e\\electron.exe', user: USER, schtasks: s.run, writeTaskFile: s.writeTaskFile, log: () => {} })
  return { autostart, ...s, app }
}

describe('launchTarget', () => {
  it('packaged: the exe with --hidden', () => {
    expect(launchTarget(fakeApp(true), 'C:\\LED Strip\\LED Strip.exe')).toEqual({ path: 'C:\\LED Strip\\LED Strip.exe', args: [HIDDEN_ARG] })
  })
  it('development: electron.exe, the app folder, then --hidden', () => {
    expect(launchTarget(fakeApp(false), 'C:\\e\\electron.exe')).toEqual({ path: 'C:\\e\\electron.exe', args: ['D:\\my repo\\app', HIDDEN_ARG] })
  })
})

describe('taskXml', () => {
  const xml = taskXml(USER, { path: 'C:\\e\\electron.exe', args: ['D:\\my repo\\app', HIDDEN_ARG] })

  it('starts at this user’s sign-in, as this user, without admin rights', () => {
    expect(xml).toContain('<LogonTrigger>')
    expect(xml.match(/<UserId>DESKTOP-1\\User<\/UserId>/g)).toHaveLength(2)
    expect(xml).toContain('<LogonType>InteractiveToken</LogonType>')
    expect(xml).toContain('<RunLevel>LeastPrivilege</RunLevel>')
  })

  it('normal priority, no battery or time limits', () => {
    expect(xml).toContain('<Priority>5</Priority>')
    expect(xml).toContain('<DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>')
    expect(xml).toContain('<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>')
  })

  it('quotes paths with spaces and escapes XML', () => {
    expect(xml).toContain('<Arguments>&quot;D:\\my repo\\app&quot; --hidden</Arguments>')
    expect(taskXml('A&B\\x', { path: 'p', args: [] })).toContain('<UserId>A&amp;B\\x</UserId>')
  })
})

describe('taskEnabled', () => {
  it('true when Settings has no Enabled=false (the exported default)', () => {
    expect(taskEnabled('<Task><Settings><Priority>5</Priority></Settings></Task>')).toBe(true)
  })
  it('false when the user disabled the task', () => {
    expect(taskEnabled('<Task><Settings><Priority>5</Priority><Enabled>false</Enabled></Settings></Task>')).toBe(false)
  })
  it('ignores a disabled trigger elsewhere and idle settings', () => {
    expect(
      taskEnabled('<Task><Triggers><LogonTrigger><Enabled>false</Enabled></LogonTrigger></Triggers><Settings><IdleSettings><Enabled>false</Enabled></IdleSettings></Settings></Task>'),
    ).toBe(true)
  })
})

describe('Autostart', () => {
  it('names the task per user', () => {
    expect(taskName(USER)).toBe('LED Strip autostart (User)')
  })

  it('is off when there is no task, on after creating it, off after deleting', async () => {
    const { autostart, tasks } = setup()
    expect(await autostart.refresh()).toBe(false)
    expect(await autostart.set(true)).toBe(true)
    expect(autostart.enabled).toBe(true)
    expect(tasks.has('LED Strip autostart (User)')).toBe(true)
    expect(await autostart.set(false)).toBe(false)
    expect(tasks.size).toBe(0)
  })

  it('turning off an already missing task is fine', async () => {
    const { autostart } = setup()
    expect(await autostart.set(false)).toBe(false)
  })

  it('reports a failed create', async () => {
    const { autostart, run } = setup()
    vi.mocked(run).mockResolvedValueOnce({ code: 1, stdout: '', stderr: 'ERROR: Access is denied.' })
    await expect(autostart.set(true)).rejects.toThrow('Access is denied')
  })

  it('moves an old Run-key entry to a task', async () => {
    const app = fakeApp(false, true)
    const { autostart, tasks } = setup(app)
    await autostart.migrateFromRunKey()
    expect(app.setLoginItemSettings).toHaveBeenCalledWith({ openAtLogin: false, path: 'C:\\e\\electron.exe', args: ['D:\\my repo\\app', HIDDEN_ARG] })
    expect(tasks.size).toBe(1)
    expect(autostart.enabled).toBe(true)
  })

  it('does nothing without an old entry', async () => {
    const { autostart, app, tasks } = setup()
    await autostart.migrateFromRunKey()
    expect(app.setLoginItemSettings).not.toHaveBeenCalled()
    expect(tasks.size).toBe(0)
  })
})

describe('startedHidden', () => {
  it('detects the startup flag', () => {
    expect(startedHidden(['electron.exe', 'D:\\repo\\app', '--hidden'])).toBe(true)
    expect(startedHidden(['electron.exe', 'D:\\repo\\app'])).toBe(false)
  })
})
