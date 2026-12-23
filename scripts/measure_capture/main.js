/**
 * What does following the screen cost? Captures the primary monitor in a
 * hidden window, the way screen sync will, and prints the frame rate and the
 * processor, graphics card and memory use of this process tree.
 *
 *   app\node_modules\.bin\electron scripts\measure_capture\main.js [options]
 *     --mode=smooth|fast        15 or 30 frames per second (default smooth)
 *     --reader=processor|canvas how pixels are read (default canvas)
 *     --size=320x180            largest frame asked from Windows
 *     --seconds=10              length of the measurement
 *     --cycles=0                start and stop this many more times, to see
 *                               whether memory grows
 *     --watch                   print the frames of every second
 *     --pattern                 show a moving test picture (a separate process,
 *                               so its own cost is not counted)
 *
 * The picture stays in memory: nothing is saved or sent. No strip is used.
 */
const { app, BrowserWindow, desktopCapturer, screen, session } = require('electron')
const { execFile, spawn } = require('node:child_process')
const { cpus, tmpdir } = require('node:os')
const { join } = require('node:path')

const arg = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const threads = cpus().length

// Its own profile: never the settings or the single-instance lock of the app.
// One fixed folder per role in the temp folder, reused by every run.
app.setPath('userData', join(tmpdir(), process.argv.includes('--pattern-window') ? 'measure-capture-pattern' : 'measure-capture'))
app.on('window-all-closed', () => {})

/** Memory as Task Manager shows it (private working set), per process. */
function memory() {
  const type = new Map(app.getAppMetrics().map((p) => [p.pid, p.type]))
  const script = `Get-CimInstance Win32_PerfFormattedData_PerfProc_Process -Filter '${[...type.keys()].map((pid) => `IDProcess=${pid}`).join(' OR ')}' |
    ForEach-Object { '{0} {1}' -f $_.IDProcess, $_.WorkingSetPrivate }`
  return new Promise((done, fail) =>
    execFile('powershell.exe', ['-NoProfile', '-Command', script], { windowsHide: true }, (error, out) => {
      if (error) return fail(error)
      const rows = out.trim().split(/\r?\n/).map((line) => line.split(' ').map(Number))
      const mb = (bytes) => (bytes / 1024 / 1024).toFixed(0)
      done(`${mb(rows.reduce((sum, [, bytes]) => sum + bytes, 0))} MB (${rows.map(([pid, bytes]) => `${type.get(pid)} ${mb(bytes)}`).join(', ')})`)
    }),
  )
}

/**
 * Processor seconds so far, over all our processes, from Windows itself:
 * Electron's cumulativeCPUUsage sometimes goes down between two calls.
 */
function usage() {
  const type = new Map(app.getAppMetrics().map((p) => [p.pid, p.type]))
  const script = `$p = Get-Process -Id ${[...type.keys()].join(',')} -ErrorAction SilentlyContinue
    [string][DateTime]::UtcNow.Ticks; $p | ForEach-Object { '{0} {1}' -f $_.Id, $_.TotalProcessorTime.Ticks }`
  return new Promise((done, fail) =>
    execFile('powershell.exe', ['-NoProfile', '-Command', script], { windowsHide: true }, (error, out) => {
      if (error) return fail(error)
      const [at, ...rows] = out.trim().split(/\r?\n/)
      const cpu = new Map(rows.map((row) => row.split(' ').map(Number)).map(([pid, t]) => [`${type.get(pid)} ${pid}`, t / 1e7]))
      done({ at: Number(at) / 1e4, cpu })
    }),
  )
}

/** Share of the whole processor between two usage() calls, as Task Manager shows it. */
function cpuShare(a, b) {
  let total = 0
  const parts = []
  for (const [key, seconds] of b.cpu) {
    const share = ((seconds - (a.cpu.get(key) ?? 0)) / ((b.at - a.at) / 1000) / threads) * 100
    total += share
    parts.push(`${key.split(' ')[0]} ${share.toFixed(2)}`)
  }
  return `${total.toFixed(2)}%  (${parts.join(', ')})`
}

/** Busiest graphics engine of our processes, in percent, averaged over the time. */
function gpuShare(seconds) {
  const pids = app.getAppMetrics().map((p) => p.pid).join('|')
  const script = `$s = Get-Counter '\\GPU Engine(*)\\Utilization Percentage' -SampleInterval 1 -MaxSamples ${seconds} -ErrorAction SilentlyContinue
    $s.CounterSamples | Where-Object { $_.InstanceName -match '^pid_(${pids})_' } |
      Group-Object { $_.InstanceName -replace '.*engtype_', '' } |
      ForEach-Object { '{0} {1:N2}%' -f $_.Name, (($_.Group | Measure-Object CookedValue -Sum).Sum / ${seconds}) }`
  return new Promise((done) =>
    execFile('powershell.exe', ['-NoProfile', '-Command', script], { windowsHide: true }, (error, out) =>
      done(out.trim().split(/\r?\n/).filter(Boolean).join(', ') || `no data${error ? ` (${error.message.split('\n')[0]})` : ''}`),
    ),
  )
}

async function showPattern() {
  const win = new BrowserWindow({ width: 1280, height: 720, show: false, alwaysOnTop: true, autoHideMenuBar: true })
  await win.loadFile(join(__dirname, 'pattern.html'))
  win.showInactive() // do not take the keyboard from the user
  win.on('closed', () => app.quit())
}

async function measure() {
  const fps = arg('mode', 'smooth') === 'fast' ? 30 : 15
  const reader = arg('reader', 'canvas')
  const seconds = Number(arg('seconds', '10'))
  const [width, height] = arg('size', '320x180').split('x').map(Number)
  console.log(`${fps} frames per second, reader ${reader}, ${width}x${height}, ${threads} processor threads`)

  let pattern = null
  if (process.argv.includes('--pattern')) {
    pattern = spawn(process.execPath, [__filename, '--pattern-window'], { stdio: 'ignore' })
    await sleep(2000)
  }
  try {
    // An empty window first: the app has a page and a graphics process anyway.
    const idleWin = new BrowserWindow({ show: false })
    await idleWin.loadURL('about:blank')
    await sleep(1500)
    const idle0 = await usage()
    await sleep(2000)
    const idle1 = await usage()
    console.log(`before:    processor ${cpuShare(idle0, idle1)}`)
    console.log(`           memory ${await memory()}`)

    session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
      const primary = String(screen.getPrimaryDisplay().id)
      callback({ video: sources.find((s) => s.display_id === primary) ?? sources[0] })
    })
    const openCapture = async () => {
      const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false, sandbox: true } })
      await win.loadFile(join(__dirname, 'capture.html'))
      return win
    }
    const win = await openCapture()
    const run = (code, gesture = false) => win.webContents.executeJavaScript(code, gesture)
    const start = `start(${JSON.stringify({ fps, reader, width, height })})`
    const asked = performance.now()
    let settings
    try {
      settings = await run(start)
      console.log('started without a user gesture')
    } catch (e) {
      console.log(`without a user gesture: ${e?.message ?? e}`)
      settings = await run(start, true)
      console.log('started with a simulated user gesture')
    }
    console.log(`capture:   ${settings}, started in ${(performance.now() - asked).toFixed(0)} ms`)
    await sleep(2000)

    const s0 = await run('stats()')
    const u0 = await usage()
    const gpu = gpuShare(seconds)
    if (process.argv.includes('--watch')) {
      console.log('frames in every second (lock the screen now to see what happens):')
      let before = s0
      for (let i = 1; i <= seconds; i++) {
        await sleep(1000)
        const now = await run('stats()')
        console.log(`  ${i} s: ${now.reads - before.reads} read, ${now.changed - before.changed} new${now.ended ? ', ENDED' : ''}`)
        before = now
      }
    } else await sleep(seconds * 1000)
    const u1 = await usage()
    const s1 = await run('stats()')
    const time = (s1.at - s0.at) / 1000
    const reads = s1.reads - s0.reads
    console.log(`frames:    ${(reads / time).toFixed(1)} read per second, ${((s1.changed - s0.changed) / time).toFixed(1)} of them new, ` +
      `${reads ? ((s1.readMs - s0.readMs) / reads).toFixed(2) : '-'} ms each; last average color ${s1.color}${s1.ended ? '; WINDOWS ENDED THE CAPTURE' : ''}`)
    console.log(`capturing: processor ${cpuShare(u0, u1)}`)
    console.log(`           memory ${await memory()}`)
    console.log(`graphics:  ${await gpu}`)

    win.destroy()
    await sleep(1500)
    console.log(`after:     memory ${await memory()}`)
    const cycles = Number(arg('cycles', '0'))
    for (let i = 0; i < cycles; i++) {
      const again = await openCapture()
      await again.webContents.executeJavaScript(start)
      await sleep(1500)
      again.destroy()
      await sleep(500)
    }
    if (cycles) console.log(`after ${cycles} more starts: memory ${await memory()}`)
  } finally {
    pattern?.kill()
  }
}

app.whenReady().then(async () => {
  if (process.argv.includes('--pattern-window')) return showPattern()
  try {
    await measure()
  } catch (e) {
    console.error(e)
    process.exitCode = 1
  }
  app.exit(process.exitCode ?? 0)
})
