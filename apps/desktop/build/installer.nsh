; Lo que añade pseudoanon al instalador de electron-builder.
;
; Al desinstalar (no al actualizar, que también pasa por aquí) se quita el
; arranque al iniciar sesión: el nombre es LOGIN_ITEM_NAME de
; src/autostart.ts. Los datos de %APPDATA%\pseudoanon se quedan.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "pseudoanon"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "pseudoanon"
  ${endIf}
!macroend
