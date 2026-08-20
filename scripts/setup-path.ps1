# Установка Node.js в PATH (Windows)
# Запустите один раз от имени пользователя:
#   powershell -ExecutionPolicy Bypass -File scripts/setup-path.ps1

$nodeDir = "C:\Program Files\nodejs"
$npmGlobal = "$env:APPDATA\npm"

foreach ($dir in @($nodeDir, $npmGlobal)) {
  if (-not (Test-Path $dir)) { continue }
  $current = [Environment]::GetEnvironmentVariable("Path", "User")
  if ($current -notlike "*$dir*") {
    [Environment]::SetEnvironmentVariable("Path", "$current;$dir", "User")
    Write-Host "Added to PATH: $dir"
  } else {
    Write-Host "Already in PATH: $dir"
  }
}

Write-Host ""
Write-Host "Close and reopen PowerShell, then run:"
Write-Host "  cd C:\Users\TimeAgent\WarDay"
Write-Host "  pnpm install"
Write-Host "  pnpm dev"
