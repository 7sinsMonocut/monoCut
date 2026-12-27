Unicode True
Name "monoCut"
OutFile "monoCut-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\monoCut"
RequestExecutionLevel user
SetCompressor /SOLID lzma
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles
!define UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall\monoCut"

Section "monoCut"
    SetOutPath "$INSTDIR"
    File "index.html"
    File "icon.ico"
    WriteUninstaller "$INSTDIR\Uninstall.exe"
    WriteRegStr HKCU "${UNINSTALL}" "DisplayName" "monoCut"
    WriteRegStr HKCU "${UNINSTALL}" "DisplayVersion" "0.1.0"
    WriteRegStr HKCU "${UNINSTALL}" "DisplayIcon" "$INSTDIR\icon.ico"
    WriteRegStr HKCU "${UNINSTALL}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
    ReadRegStr $0 HKLM "SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe" ""
    IfFileExists "$0" edge browser
    edge:
        CreateShortcut "$SMPROGRAMS\monoCut.lnk" "$0" '--app="file:///$INSTDIR\index.html"' "$INSTDIR\icon.ico"
        Goto done
    browser:
        CreateShortcut "$SMPROGRAMS\monoCut.lnk" "$INSTDIR\index.html" "" "$INSTDIR\icon.ico"
    done:
SectionEnd

Section "Uninstall"
    Delete "$SMPROGRAMS\monoCut.lnk"
    Delete "$INSTDIR\index.html"
    Delete "$INSTDIR\icon.ico"
    Delete "$INSTDIR\Uninstall.exe"
    RMDir "$INSTDIR"
    DeleteRegKey HKCU "${UNINSTALL}"
SectionEnd
