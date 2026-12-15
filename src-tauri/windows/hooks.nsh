; After the files are copied: MeeAi downloads its AI and voice models once, in its own window with
; progress, and the installer waits for it. On updates the models are already there and it closes at once.
!macro NSIS_HOOK_POSTINSTALL
  DetailPrint "Initializing MeeAi (one time)..."
  ExecWait '"$INSTDIR\${MAINBINARYNAME}.exe" --setup'
!macroend
