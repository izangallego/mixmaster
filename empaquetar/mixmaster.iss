; Inno Setup: instalador de la app para cualquier PC con Windows 10/11.
; Nombre visible: /DNombre= (lo sacan construir.bat y el CI de app/marca.py).
; AppId, carpeta de instalación, MixMaster.exe y nombre del instalador son ID interno: no cambiar al renombrar.
; Sin permisos de administrador: se instala en la carpeta del usuario.
#ifndef Version
  #define Version "0.10.0"
#endif
#ifndef Nombre
  #error Falta /DNombre=... (lo pasan construir.bat y el CI desde app/marca.py)
#endif

[Setup]
AppId={{8E4F6C2A-5B1D-4C7E-9A3F-6D2B1E0C9A71}
AppName={#Nombre}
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
Name: "{autoprograms}\{#Nombre}"; Filename: "{app}\MixMaster.exe"
Name: "{autodesktop}\{#Nombre}"; Filename: "{app}\MixMaster.exe"; Tasks: escritorio

#if Nombre != "MixMaster"
; accesos directos con el nombre anterior (hasta v0.8.0): se quitan para que no queden repetidos
[InstallDelete]
Type: files; Name: "{autoprograms}\MixMaster.lnk"
Type: files; Name: "{autodesktop}\MixMaster.lnk"
#endif

[Run]
Filename: "{app}\MixMaster.exe"; Description: "Abrir {#Nombre}"; Flags: nowait postinstall skipifsilent
; actualización automática (instalador en silencio): volver a abrir la app
Filename: "{app}\MixMaster.exe"; Flags: nowait; Check: WizardSilent
