; Inno Setup script for ArmorDesk.
; Build: dotnet publish (see build-installer.ps1), then compile this file with ISCC.exe.

; tests/update.mjs passes its own name, id and folders, so a test install never touches the real one.
#ifndef AppName
  #define AppName "ArmorDesk"
#endif
#ifndef AppId
  #define AppId "5D0E7B1C-93A4-4F2B-8E67-1C4A9F3D2B58"
#endif
#ifndef PublishDir
  #define PublishDir "..\publish"
#endif
#ifndef RelaunchArgs
  #define RelaunchArgs ""
#endif
; The kind of address Windows opens with ArmorDesk.
#define Scheme LowerCase(AppName)
; The version is passed in by build-installer.ps1 (/DAppVersion=x.y.z); this is only a fallback.
#ifndef AppVersion
  #define AppVersion "0.0.0-local"
#endif
#define AppExe "ArmorDesk.exe"

[Setup]
AppId={{{#AppId}}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=Jack Mutsers
DefaultDirName={autopf}\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
UninstallDisplayIcon={app}\{#AppExe}
SetupIconFile=..\Assets\ArmorDesk.ico
OutputDir=..\dist
OutputBaseFilename=ArmorDesk-Setup-{#AppVersion}
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
PrivilegesRequiredOverridesAllowed=dialog

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "{#PublishDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#AppExe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; Tasks: desktopicon

[Registry]
; Bungie sends people back to armordesk://signin after they sign in with their browser.
Root: HKA; Subkey: "Software\Classes\{#Scheme}"; ValueType: string; ValueData: "URL:ArmorDesk"; Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\{#Scheme}"; ValueType: string; ValueName: "URL Protocol"; ValueData: ""
Root: HKA; Subkey: "Software\Classes\{#Scheme}\DefaultIcon"; ValueType: string; ValueData: "{app}\{#AppExe},0"
Root: HKA; Subkey: "Software\Classes\{#Scheme}\shell\open\command"; ValueType: string; ValueData: """{app}\{#AppExe}"" ""%1"""

[Run]
Filename: "{app}\{#AppExe}"; Description: "{cm:LaunchProgram,{#AppName}}"; Flags: nowait postinstall skipifsilent
; ArmorDesk updates itself with a silent install and /RELAUNCH=1.
Filename: "{app}\{#AppExe}"; Parameters: "{#RelaunchArgs}"; Flags: nowait runasoriginaluser; Check: OpenAgain

[Code]
function OpenAgain: Boolean;
begin
  Result := WizardSilent and (ExpandConstant('{param:RELAUNCH|0}') = '1');
end;
