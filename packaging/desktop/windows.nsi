; The Windows installer: only for the person who runs it, so it needs no administrator.
Unicode True
!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"
!ifndef APP_VERSION
  !define APP_VERSION "0.1.0"
!endif
!define UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall\monoCut"
!define WEBVIEW "Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
!define TYPES "Software\Classes"
Name "monoCut"
OutFile "monoCut-Setup.exe"
BrandingText "monoCut ${APP_VERSION}"
InstallDir "$LOCALAPPDATA\Programs\monoCut"
RequestExecutionLevel user
SetCompressor /SOLID lzma
VIProductVersion "${APP_VERSION}.0"
VIAddVersionKey "ProductName" "monoCut Video Editor"
VIAddVersionKey "FileDescription" "monoCut Video Editor Setup"
VIAddVersionKey "CompanyName" "7sinsMonocut"
VIAddVersionKey "LegalCopyright" "Copyright (c) 7sinsMonocut"
VIAddVersionKey "FileVersion" "${APP_VERSION}"

!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_WELCOMEPAGE_TITLE "Install monoCut ${APP_VERSION}"
!define MUI_WELCOMEPAGE_TEXT "monoCut edits videos on this computer. It needs no account and uploads nothing.$\r$\n$\r$\nClose monoCut if it is open, then click Next."
!define MUI_FINISHPAGE_RUN "$INSTDIR\monoCut.exe"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Section "monoCut" main
    SectionIn RO
    SetOutPath "$INSTDIR"
    File "monoCut.exe"
    File "icon.ico"
    CreateShortcut "$SMPROGRAMS\monoCut.lnk" "$INSTDIR\monoCut.exe"
    ; Versions up to 0.9.0 were a page in Edge. Projects autosaved there can only be opened the old way.
    ${If} ${FileExists} "$INSTDIR\index.html"
        ReadRegStr $0 HKLM "SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe" ""
        ${If} ${FileExists} "$0"
            CreateShortcut "$SMPROGRAMS\monoCut (older projects).lnk" "$0" '--app="file:///$INSTDIR\index.html"' "$INSTDIR\icon.ico"
        ${EndIf}
    ${EndIf}

    ; The WebView2 Runtime shows the page. It is part of Windows 11 and of most Windows 10 computers.
    ReadRegStr $0 HKLM "SOFTWARE\WOW6432Node\${WEBVIEW}" "pv"
    ${If} $0 == ""
        ReadRegStr $0 HKCU "Software\${WEBVIEW}" "pv"
    ${EndIf}
    ${If} $0 == ""
    ${OrIf} $0 == "0.0.0.0"
        DetailPrint "Installing the Microsoft Edge WebView2 Runtime"
        InitPluginsDir
        File "/oname=$PLUGINSDIR\webview2.exe" "webview2.exe"
        ExecWait '"$PLUGINSDIR\webview2.exe" /silent /install' $1
        ${If} $1 != 0
            MessageBox MB_OK|MB_ICONEXCLAMATION "The Microsoft Edge WebView2 Runtime could not be installed ($1). Connect to the internet and run this installer again." /SD IDOK
        ${EndIf}
    ${EndIf}

    WriteRegStr HKCU "${TYPES}\.monocut" "" "monoCut.project"
    WriteRegStr HKCU "${TYPES}\monoCut.project" "" "monoCut project"
    WriteRegStr HKCU "${TYPES}\monoCut.project\DefaultIcon" "" "$INSTDIR\monoCut.exe,0"
    WriteRegStr HKCU "${TYPES}\monoCut.project\shell\open\command" "" '"$INSTDIR\monoCut.exe" "%1"'
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'

    WriteUninstaller "$INSTDIR\Uninstall.exe"
    WriteRegStr HKCU "${UNINSTALL}" "DisplayName" "monoCut"
    WriteRegStr HKCU "${UNINSTALL}" "DisplayVersion" "${APP_VERSION}"
    WriteRegStr HKCU "${UNINSTALL}" "Publisher" "7sinsMonocut"
    WriteRegStr HKCU "${UNINSTALL}" "URLInfoAbout" "https://github.com/7sinsMonocut/monoCut"
    WriteRegStr HKCU "${UNINSTALL}" "DisplayIcon" "$INSTDIR\monoCut.exe"
    WriteRegStr HKCU "${UNINSTALL}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
    WriteRegStr HKCU "${UNINSTALL}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
    WriteRegDWORD HKCU "${UNINSTALL}" "NoModify" 1
    WriteRegDWORD HKCU "${UNINSTALL}" "NoRepair" 1
    ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
    WriteRegDWORD HKCU "${UNINSTALL}" "EstimatedSize" $0
SectionEnd

Section "Shortcut on the desktop" desktop
    CreateShortcut "$DESKTOP\monoCut.lnk" "$INSTDIR\monoCut.exe"
SectionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
    !insertmacro MUI_DESCRIPTION_TEXT ${main} "The video editor."
    !insertmacro MUI_DESCRIPTION_TEXT ${desktop} "An icon on the desktop next to the entry in Start."
!insertmacro MUI_FUNCTION_DESCRIPTION_END

; Autosaved projects in %LOCALAPPDATA%\monoCut stay, in case monoCut is installed again.
Section "Uninstall"
    Delete "$SMPROGRAMS\monoCut.lnk"
    Delete "$SMPROGRAMS\monoCut (older projects).lnk"
    Delete "$DESKTOP\monoCut.lnk"
    Delete "$INSTDIR\monoCut.exe"
    Delete "$INSTDIR\index.html"
    Delete "$INSTDIR\icon.ico"
    Delete "$INSTDIR\Uninstall.exe"
    RMDir "$INSTDIR"
    DeleteRegKey HKCU "${UNINSTALL}"
    DeleteRegKey HKCU "${TYPES}\monoCut.project"
    DeleteRegKey HKCU "${TYPES}\.monocut"
SectionEnd
