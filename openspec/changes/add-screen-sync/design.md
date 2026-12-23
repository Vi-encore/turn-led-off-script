# Design

## Context

See proposal.md for the motivation. What shapes the approach:

- The service takes ready colors (`stream_start`, `stream_color`, `stream_stop`), sends at most 30 per second and skips late ones. It turns the strip on, wins over Night Light, and gives the strip its color and power back at the end. The state has `stream`: the current target or `null`.
- `app/` does not know these commands yet.
- The main process should stay free of heavy work: it runs the tray, the IPC and the shutdown handling.
- Memory use while the app is idle matters to the author (about 43 MB now), so nothing may stay loaded when sync is off.

## Goals / Non-Goals

**Goals:**

- A strip that feels connected to the picture without flicker in the smooth mode, and with little delay in the fast mode.
- No cost while sync is off.
- Capture that can be replaced without touching the color math or the UI.

**Non-Goals:**

- See "Out of scope" in proposal.md. Also: detecting black bars around a film, and correcting HDR colors.

## Decisions

### Measure a prototype first

A small standalone Electron script in `scripts/` captures a monitor and prints the frame rate it gets; the author's strip is not involved. It is measured for both modes on a playing video and on a still desktop, and answers:

- processor, graphics card and memory cost of the whole process tree;
- which way of reading pixels is cheaper: drawing the video to a small canvas, or `MediaStreamTrackProcessor`;
- whether Windows draws a yellow capture border around the monitor (it must not);
- whether capture starts without a click inside the hidden window;
- what happens when the session is locked and when the monitor is switched off.

If a mode is over its limit, lower its capture rate and size first. If that does not help, stop and discuss it with the author before building the UI. Processor figures are shares of the whole processor, as Task Manager shows them.

Results of 2026-12-23 (figures in `docs/app/walkthrough.md`, section 13): both modes are well under the limits, 0.7% and 1.2% of the processor. Capture starts without a click. Pixels are read by drawing the video to a canvas on a timer: it costs the same processor time as `MediaStreamTrackProcessor` and about 15-25 MB less memory. `setInterval` keeps the full rate in the hidden window; frame callbacks of a hidden window are known to be slowed down. The author saw no yellow border. Locking the session ends a running capture for good, and a capture cannot start while it is locked.

### Capture in a hidden window that exists only during sync

Electron gives the video stream of a monitor only to a page, so a page is needed. A window of its own is created when sync starts and destroyed when it ends. Measured: about 90 MB more while capturing, more than the 40-80 MB estimated on 2026-12-11. About 30 MB of it stays in Electron's main process after the first sync until the app quits, plus about 2 MB per later start in a test of six. `backgroundThrottling: false` keeps its timers running although it is never shown.

- Alternative: capture in the main window's page. Rejected: that page is hidden most of the time and would mix capture with the UI.
- Alternative: capture in the Python service. Rejected on 2026-12-11: about the same memory while running, but part of it stays after the first use, and there is no simple monitor list.

### Its own page and preload

The capture window loads `capture.html` with a preload that can only receive its settings, send a color and report a failure. It does not get `window.led`, so it cannot control strips. The main process accepts its messages only from that window's `webContents` and checks that each color is three integers 0-255. The display-capture permission is granted only to this window.

Sandboxed preloads cannot load a second file, so the two preloads must not share a bundled chunk; the build is checked for this.

### Ask Windows for a small picture

The capture requests a small frame size and the mode's frame rate, so scaling happens before the pixels reach JavaScript. The page then reduces the frame to about 64x36 pixels. More detail does not change one average color.

### The color: saturated pixels count more

A plain average of a film frame is nearly always grey-brown. Every pixel is therefore weighted by its saturation and brightness, plus a small base weight so a grey picture stays grey. The hue comes from this weighted average, the brightness from the plain average of the picture, with a lower limit so a dark scene dims the strip but does not turn it off.

After the first try on the real strip (2026-12-23) the author found neutral colors too strong, a room in yellow light not warm enough and neutral light blue. Three changes:

- Vivid pixels count more against grey ones, but only up to half of the full saturation: otherwise a small vivid icon of a game (3% of the picture) would color the whole strip.
- The hue is worked out in light, not in channel values. A monitor's channel values follow the sRGB curve, while the strip's light grows with the number itself, so pale colors came out even paler.
- The strip's own white is corrected, because equal numbers give a bluish light on it. A fixed value was still bluish on the second try, and strips differ, so it became a "white tone" slider (0-100, 60 by default) that acts at once while sync is on. The author confirmed the colors on 2026-12-23 with the slider at 73 in the smooth mode.
- Vivid colors are made purer after the second try, when they still looked pale. Nearly neutral ones are left alone, or a slightly cool white would turn blue.

This is a pure module (`app/src/shared/screenColor.ts`): pixels and a region in, color out; and a smoothing step: previous color, new color, elapsed time in, next color out. No Electron or DOM in it, so it is tested with plain arrays. The region is the whole frame for now.

### Two modes are two sets of numbers

| | Smooth | Fast |
| --- | --- | --- |
| Frames captured per second | 15 | 30 |
| Smoothing time constant (95% of a change takes three times as long) | 200 ms | 40 ms |
| Colors sent per second | up to 30 | up to 30 |

These are starting values, tuned with the author on the real strip. In the smooth mode more colors are sent than captured: the smoothing fills the steps in between. Smoothing depends on elapsed time, not on the number of frames, so an uneven frame rate does not change the look. Changing the mode applies to the running capture without a restart.

### Send only what is needed

- A color equal to the last sent one is not sent, except once a second. The strip never confirms a write, so this repeats a color that was lost, also on a still picture.
- The main process keeps at most one `stream_color` request waiting for its answer and one newest color behind it. If the service is slow, colors are dropped, not queued.

### `ScreenSync` in the main process owns the on/off state

One class with three states: off, starting, on. It takes the supervisor, a capture factory and the settings as parameters, so tests run it with fakes.

- Start: `stream_start`, wait for the answer, then open the capture window. Colors sent earlier would be refused with `no_stream`.
- Stop: destroy the capture window, then `stream_stop`.
- A stop or a new target during "starting" wins over the start in progress; a late answer must not switch sync back on.
- The service's state is the authority: when it reports `stream: null` or another target, or the service is not ready, sync goes off. This covers sleep, a removed strip, a split group and a service crash without separate code for each.
- The capture failing (window crashed, monitor unplugged, no first frame within 5 s) stops sync and shows an error in the card until the next start.
- Windows ending a capture that worked is not a failure at once: it is opened again after a second, up to five times. Locking the session stops sync without an error; Windows may report the end of the capture before the lock, and the second in between covers that.

### Turning the strip off ends sync

The service would keep a strip off while colors arrive, but the capture would go on for nothing. When the user turns off the synced strip, its group or all strips from the app, sync stops after the power command succeeds. The strip then stays off, because the service remembers that power command.

### The switch sits with the tab's controls

`TabControls` is used by both the window and the tray panel, so one card serves both. It has the switch; in the main window, while it is on, it also has the mode as two buttons, "Video" and "Game" (the author's choice from a preview), and, with several monitors, the monitor. These two are app-wide, not per strip, because only one sync runs at a time. Switching it on in another tab moves the sync there.

The color control is disabled while its tab is synced. The service would accept a color and show it after the sync, but a picker that seems to do nothing looks broken.

### Remember the mode and the monitor, not the switch

Settings get `screenSync: { mode, displayId, warmth }`. Windows can give a monitor another id after a reconnection; an unknown id means the primary monitor. Sync starting by itself after a restart would be a surprise, so it is never saved.

## Risks / Trade-offs

- [Protected video, such as Netflix in some browsers, is captured as black] → Windows does this on purpose and the app cannot change it. The strip goes to its dimmest level. The README says so.
- [Some games in exclusive full screen may give no frames or slow down] → Tested with a game of the author's; the README recommends borderless full screen.
- [HDR monitors may give pale colors] → Accepted for now; noted in the README if the author has one.
- [Fast flashes in games on a bright strip can be unpleasant or dangerous for photosensitive people] → The smooth mode is the default, the fast one still smooths a little, and brightness limits the light.
- [Bluetooth audio shares the adapter] → Measured in part 1 at 30 colors per second: no difference.
- [Electron may change how capture works] → All of it is in the capture page and the class that opens it.

## Open Questions

- Should sync that was on before sleep, or before the session was locked, come back? For now it does not: Windows may wake the PC on its own at night, and the strip would light up in an empty room. If the author misses it in the live test (task 5.4), the safe variant is to resume only after the user unlocks the session, once the strip is connected again.
