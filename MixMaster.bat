@echo off
chcp 65001 >nul
title MixMaster
cd /d "%~dp0"
if not exist ".venv\Scripts\pythonw.exe" (
  echo Primera vez: preparando MixMaster. Tarda unos minutos...
  python -m venv .venv || (echo No encuentro Python. Instalalo desde python.org marcando "Add to PATH". & pause & exit /b 1)
)
type app\requirements.txt scripts\requirements.txt > .venv\requisitos_nuevos.txt
fc /b .venv\requisitos_nuevos.txt .venv\requisitos_instalados.txt >nul 2>&1 || (
  echo Instalando dependencias...
  ".venv\Scripts\python.exe" -m pip install --disable-pip-version-check -r app\requirements.txt || (pause & exit /b 1)
  copy /y .venv\requisitos_nuevos.txt .venv\requisitos_instalados.txt >nul
  powershell -NoProfile -ExecutionPolicy Bypass -File app\crear_acceso_directo.ps1
)
start "" ".venv\Scripts\pythonw.exe" app\escritorio.py
