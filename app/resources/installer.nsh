; Extra steps for the NSIS uninstaller built by electron-builder.
;
; Runs after electron-builder has closed "LED Strip.exe" and before the
; program files are deleted. It also runs when a newer installer replaces
; this version (then ${isUpdated} is true).

!macro customUnInstall
  ; The service may outlive the app for a moment (it stops when its stdin
  ; closes). Its files must not be in use when they are deleted or replaced.
  nsExec::Exec 'taskkill /IM led-service.exe /F'
  Pop $0

  ; Only a real uninstall removes the startup task, so Windows does not try
  ; to start a missing program at sign-in. An update keeps it: the new
  ; version has the same exe path. The name matches taskName() in
  ; src/main/autostart.ts. Settings, remembered colors and logs stay.
  ${ifNot} ${isUpdated}
    ReadEnvStr $1 USERNAME
    nsExec::Exec 'schtasks /Delete /TN "LED Strip autostart ($1)" /F'
    Pop $0
  ${endIf}
!macroend
