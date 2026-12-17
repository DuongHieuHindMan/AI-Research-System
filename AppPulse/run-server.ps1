# Keeps Gplay Research running: restarts node server.js whenever it exits, logging to data\server.log.
# Start it detached (survives closing the terminal):
#   Start-Process powershell -WindowStyle Hidden -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File "D:\Hieucc\AI-Research-System\AppPulse\run-server.ps1"'
$ErrorActionPreference = 'Continue'
Set-Location $PSScriptRoot
$log = Join-Path $PSScriptRoot 'data\server.log'
New-Item -ItemType Directory -Force (Join-Path $PSScriptRoot 'data') | Out-Null

while ($true) {
  # Keep the log small: roll it over past 5 MB.
  if ((Test-Path $log) -and (Get-Item $log).Length -gt 5MB) { Move-Item $log "$log.old" -Force }
  Add-Content $log "`n===== $(Get-Date -Format s) starting node server.js ====="
  & cmd /c "node server.js >> `"$log`" 2>&1"
  Add-Content $log "===== $(Get-Date -Format s) server exited (code $LASTEXITCODE), restarting in 5s ====="
  Start-Sleep -Seconds 5
}
