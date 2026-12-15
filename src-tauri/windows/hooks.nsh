; After the files are copied: MeeAi downloads its AI and voice models once, in its own window with progress.
; It runs as the signed-in user, not as administrator: an elevated MeeAi could not be reached by the normal one
; later (so "open MeeAi" did nothing) and would keep its files where the normal one cannot use them.
; On updates the models are already there and the window closes at once.
!macro NSIS_HOOK_POSTINSTALL
  DetailPrint "Initializing MeeAi (one time)..."
  nsis_tauri_utils::RunAsUser "$INSTDIR\${MAINBINARYNAME}.exe" "--setup"
!macroend
