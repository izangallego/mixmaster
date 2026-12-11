# Crea (o rehace) el acceso directo de la app en el escritorio.
# El nombre visible sale de app/marca.py (NOMBRE = "..."); no se escribe aqui.
$repo = Split-Path -Parent $PSScriptRoot
$marca = Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot 'marca.py')
$nombre = 'MixMaster'
if ($marca -match '(?m)^NOMBRE\s*=\s*"([^"]+)"') { $nombre = $Matches[1] }
$eslogan = 'mezcla y master'
if ($marca -match '(?m)^ESLOGAN\s*=\s*"([^"]+)"') { $eslogan = $Matches[1] }
$escritorio = [Environment]::GetFolderPath('Desktop')
# acceso directo con el nombre anterior: se quita para que no quede repetido
$viejo = Join-Path $escritorio 'MixMaster.lnk'
if ($nombre -ne 'MixMaster' -and (Test-Path $viejo)) { Remove-Item $viejo }
$atajo = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $escritorio "$nombre.lnk"))
# Pasa por MixMaster.bat (minimizado) para instalar lo que falte tras una actualizacion
$atajo.TargetPath = Join-Path $repo 'MixMaster.bat'
$atajo.WindowStyle = 7
$atajo.WorkingDirectory = $repo
$atajo.IconLocation = Join-Path $repo 'app\mixmaster.ico'
$atajo.Description = "${nombre}: $eslogan"
$atajo.Save()
Write-Host "Acceso directo creado en $escritorio"
