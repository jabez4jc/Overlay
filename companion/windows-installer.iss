; Windows installer for the Overlay Lyrics Bridge (Inno Setup 6).
; Built in GitHub Actions after companion/build.js:
;   iscc /DAppVersion=1.0.1 companion\windows-installer.iss  → dist\overlay-lyrics-bridge-setup-windows-x64.exe
; Installs for the current user (no administrator prompt), adds a Start menu shortcut,
; an optional desktop shortcut, an optional "start when I sign in" shortcut, and an uninstaller.
; The app runs in the background and shows its window in the web browser.

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif

[Setup]
AppId={{6B2E4C7A-3F1D-4B8E-9C25-0D7A1E5F9B43}
AppName=Overlay Lyrics Bridge
AppVersion={#AppVersion}
AppPublisher=Jabez Vettriselvan
AppPublisherURL=https://github.com/jabez4jc/Overlay
AppSupportURL=https://github.com/jabez4jc/Overlay#lyrics-bridge-app-over-the-internet
DefaultDirName={autopf}\Overlay Lyrics Bridge
DefaultGroupName=Overlay Lyrics Bridge
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
LicenseFile=..\LICENSE
; The NDI® runtime's own terms and trademark notice, shown after the licence.
InfoBeforeFile=ndi\NDI-NOTICE.txt
OutputDir=..\dist
OutputBaseFilename=overlay-lyrics-bridge-setup-windows-x64
UninstallDisplayIcon={app}\overlay-lyrics-bridge.exe
UninstallDisplayName=Overlay Lyrics Bridge
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern

[Tasks]
Name: desktopicon; Description: "Create a desktop shortcut"
Name: startup; Description: "Start the Lyrics Bridge when I sign in to Windows"; Flags: unchecked

[Files]
Source: "..\dist\overlay-lyrics-bridge.exe"; DestDir: "{app}"; Flags: ignoreversion
; NDI® output: the NDI® runtime and addon, kept in the app's folder (never the system path), with their licences.
Source: "..\dist\ndi\*"; DestDir: "{app}\ndi"; Flags: ignoreversion recursesubdirs

[InstallDelete]
; 1.0.x had a separate setup shortcut; settings are now in the app's window.
Type: files; Name: "{group}\Set up Overlay Lyrics Bridge again.lnk"

[Icons]
Name: "{group}\Overlay Lyrics Bridge"; Filename: "{app}\overlay-lyrics-bridge.exe"
Name: "{group}\Uninstall Overlay Lyrics Bridge"; Filename: "{uninstallexe}"
Name: "{autodesktop}\Overlay Lyrics Bridge"; Filename: "{app}\overlay-lyrics-bridge.exe"; Tasks: desktopicon
Name: "{userstartup}\Overlay Lyrics Bridge"; Filename: "{app}\overlay-lyrics-bridge.exe"; Parameters: "--background"; Tasks: startup

[Run]
Filename: "{app}\overlay-lyrics-bridge.exe"; Description: "Open the Lyrics Bridge now"; Flags: postinstall nowait skipifsilent
