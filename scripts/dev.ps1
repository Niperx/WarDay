# Warday dev launcher — не требует настройки PATH
$nodeDir = "C:\Program Files\nodejs"
$npmGlobal = "$env:APPDATA\npm"

if (-not (Test-Path "$nodeDir\node.exe")) {
  Write-Host "Node.js не найден в $nodeDir" -ForegroundColor Red
  Write-Host "Установите: winget install OpenJS.NodeJS.LTS"
  exit 1
}

$env:Path = "$nodeDir;$npmGlobal;" + $env:Path

Set-Location $PSScriptRoot\..

Write-Host "Node: $(node --version)"
Write-Host "pnpm: $(pnpm.cmd --version)"
Write-Host ""
Write-Host "Arena:  http://localhost:5173"
Write-Host "Phone:  http://localhost:5174"
Write-Host "Server: ws://localhost:2567"
Write-Host ""

pnpm.cmd dev
