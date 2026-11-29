!macro customRemoveFiles
  ; Preserve portable user-data and storage-location.json across upgrades and uninstalls
  ; unless --delete-app-data is explicitly requested.
  SetOutPath $TEMP
  Delete "$INSTDIR\Hairuibo.exe"
  Delete "$INSTDIR\Hairuibo.lnk"
  Delete "$INSTDIR\Uninstall Hairuibo.exe"
  Delete "$INSTDIR\uninstallerIcon.ico"
  Delete "$INSTDIR\*.dll"
  Delete "$INSTDIR\*.pak"
  Delete "$INSTDIR\*.bin"
  Delete "$INSTDIR\*.dat"
  Delete "$INSTDIR\vk_swiftshader_icd.json"
  Delete "$INSTDIR\LICENSE*"
  Delete "$INSTDIR\version"
  Delete "$INSTDIR\debug.log"
  RMDir /r "$INSTDIR\locales"
  RMDir /r "$INSTDIR\resources"
  ${if} ${isDeleteAppData}
    RMDir /r "$INSTDIR\user-data"
  ${endif}
  RMDir "$INSTDIR"
!macroend
