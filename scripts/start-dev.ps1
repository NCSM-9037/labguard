# Launches the local Next.js API, Windows Monitoring Service, and Kiosk UI together.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

$envPath = Join-Path $root "web\.env.local"
if (-not (Test-Path $envPath)) {
    Write-Warning "Missing web\.env.local! Copy web\.env.example to web\.env.local and fill in your Supabase URL & Service Role Key."
}

$cfgPath = Join-Path $root "windows\LabGuard.Service\config.dev.json"
$cfgRaw = Get-Content $cfgPath -Raw
if ($cfgRaw -match "REPLACE_WITH_TOKEN") {
    Write-Warning "Update MachineToken in windows\LabGuard.Service\config.dev.json using: cd web && npm run register-pc LAB-PC-01"
}

Write-Host "Starting Next.js API (http://localhost:3000)..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root\web'; npm run dev"

Write-Host "Starting LabGuard.Service (Dev Console Mode)..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "dotnet run --project '$root\windows\LabGuard.Service'"

Write-Host "Waiting for LabGuard Named Pipe..." -ForegroundColor Yellow
for ($i = 0; $i -lt 30; $i++) {
    if ([System.IO.Directory]::GetFiles("\\.\pipe\") | Where-Object { $_ -match "LabGuardIpcPipe" }) {
        break
    }
    Start-Sleep -Milliseconds 500
}

Write-Host "Starting LabGuard.Kiosk..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "dotnet run --project '$root\windows\LabGuard.Kiosk'"
