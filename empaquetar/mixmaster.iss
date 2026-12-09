; Inno Setup: instalador de MixMaster para cualquier PC con Windows 10/11.
; Sin permisos de administrador: se instala en la carpeta del usuario.
#ifndef Version
  #define Version "0.6.0"
#endif

[Setup]
AppId={{8E4F6C2A-5B1D-4C7E-9A3F-6D2B1E0C9A71}
AppName=MixMaster
AppVersion={#Version}
AppPublisher=Izan
DefaultDirName={localappdata}\Programs\MixMaster
DisableProgramGroupPage=yes
DisableDirPage=yes
PrivilegesRequired=lowest
OutputDir=..\dist
OutputBaseFilename=MixMaster-Instalador-{#Version}
SetupIconFile=..\app\mixmaster.ico
UninstallDisplayIcon={app}\MixMaster.exe
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern

[Languages]
Name: "es"; MessagesFile: "compiler:Languages\Spanish.isl"

[Tasks]
Name: "escritorio"; Description: "Crear un acceso directo en el escritorio"

[Files]
Source: "..\dist\MixMaster\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\MixMaster"; Filename: "{app}\MixMaster.exe"
Name: "{autodesktop}\MixMaster"; Filename: "{app}\MixMaster.exe"; Tasks: escritorio

[Run]
Filename: "{app}\MixMaster.exe"; Description: "Abrir MixMaster"; Flags: nowait postinstall skipifsilent
; actualización automática (instalador en silencio): volver a abrir la app
Filename: "{app}\MixMaster.exe"; Flags: nowait; Check: WizardSilent
