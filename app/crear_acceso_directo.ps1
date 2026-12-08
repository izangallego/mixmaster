# Crea (o rehace) el acceso directo "MixMaster" en el escritorio.
$repo = Split-Path -Parent $PSScriptRoot
$escritorio = [Environment]::GetFolderPath('Desktop')
$atajo = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $escritorio 'MixMaster.lnk'))
# Pasa por MixMaster.bat (minimizado) para instalar lo que falte tras una actualizacion
$atajo.TargetPath = Join-Path $repo 'MixMaster.bat'
$atajo.WindowStyle = 7
$atajo.WorkingDirectory = $repo
$atajo.IconLocation = Join-Path $repo 'app\mixmaster.ico'
$atajo.Description = 'MixMaster: mezcla y master'
$atajo.Save()
Write-Host "Acceso directo creado en $escritorio"
