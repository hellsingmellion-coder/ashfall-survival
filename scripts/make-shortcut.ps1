# Creates "Ashfall Survival" on the Windows desktop.
# It points to start-game.bat and uses the game icon.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$target = Join-Path $root 'start-game.bat'
$icon = Join-Path $root 'web\public\ashfall.ico'

if (-not (Test-Path $target)) { throw "start-game.bat not found at $target" }
if (-not (Test-Path $icon)) { throw "ashfall.ico not found at $icon - run: bun scripts/gen-ico.mjs" }

$desktop = [Environment]::GetFolderPath('Desktop')
$link = Join-Path $desktop 'Ashfall Survival.lnk'

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($link)
$shortcut.TargetPath = $target
$shortcut.WorkingDirectory = $root
$shortcut.IconLocation = "$icon,0"
$shortcut.Description = 'Ashfall Survival - 4 player online survival game'
$shortcut.WindowStyle = 1
$shortcut.Save()

Write-Output "shortcut : $link"
Write-Output "target   : $target"
Write-Output "icon     : $icon"
