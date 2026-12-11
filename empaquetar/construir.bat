@echo off
chcp 65001 >nul
rem Construye dist\MixMaster-Instalador-x.y.z.exe (necesita .venv e Inno Setup 6).
cd /d "%~dp0\.."
".venv\Scripts\python.exe" -m pip install -q --disable-pip-version-check pyinstaller || exit /b 1
".venv\Scripts\python.exe" -m PyInstaller --noconfirm --clean --distpath dist --workpath build empaquetar\mixmaster.spec || exit /b 1
set "ISCC=%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe"
if not exist "%ISCC%" set "ISCC=%ProgramFiles(x86)%\Inno Setup 6\ISCC.exe"
if not exist "%ISCC%" (echo Falta Inno Setup 6: winget install -e --id JRSoftware.InnoSetup & exit /b 1)
for /f "delims=" %%v in ('".venv\Scripts\python.exe" empaquetar\version.py') do set "VER=%%v"
for /f "delims=" %%n in ('".venv\Scripts\python.exe" empaquetar\nombre.py') do set "NOM=%%n"
"%ISCC%" /DVersion=%VER% "/DNombre=%NOM%" empaquetar\mixmaster.iss || exit /b 1
echo.
echo Instalador listo en la carpeta dist
