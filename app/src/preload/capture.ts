import { contextBridge, ipcRenderer } from 'electron'
import { CaptureChannels, type CaptureApi } from '@shared/captureChannels'
import type { CaptureLook } from '@shared/screenSync'

/** The bridge of the capture page: colors out, the mode and the warmth in, and nothing of window.led. */
const capture: CaptureApi = {
  color: (r, g, b) => ipcRenderer.send(CaptureChannels.color, r, g, b),
  failed: (reason) => ipcRenderer.send(CaptureChannels.failed, reason),
  onLook: (listener) => void ipcRenderer.on(CaptureChannels.look, (_event, look: CaptureLook) => listener(look)),
}

contextBridge.exposeInMainWorld('capture', capture)
