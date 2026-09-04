# Erstellt ein Desktop-Icon fuer das ES-Futures Research Tool.
# Ausfuehren per Rechtsklick -> "Mit PowerShell ausfuehren", einmalig nach dem Klonen/Pullen.

$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$projectDir = Split-Path -Parent $scriptDir
$startScript = Join-Path $scriptDir "start.bat"
$desktop = [Environment]::GetFolderPath("Desktop")
$shortcutPath = Join-Path $desktop "ES-Futures Research Tool.lnk"

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $startScript
$shortcut.WorkingDirectory = $projectDir
$shortcut.WindowStyle = 1
$shortcut.IconLocation = "$env:SystemRoot\System32\imageres.dll,15"
$shortcut.Description = "ES-Futures Research Tool lokal starten (http://127.0.0.1:4173)"
$shortcut.Save()

Write-Host "Desktop-Verknuepfung erstellt: $shortcutPath"
Write-Host "Doppelklick startet den lokalen Server und oeffnet den Browser."
