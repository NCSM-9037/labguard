#Requires -RunAsAdministrator
param(
  [string]$StudentUsername = ""
)

$ErrorActionPreference = "Continue"
if ([string]::IsNullOrWhiteSpace($StudentUsername)) {
  $cfgPath = "C:\ProgramData\LabGuard\config.json"
  if (Test-Path $cfgPath) {
    $cfg = Get-Content $cfgPath -Raw | ConvertFrom-Json
    $StudentUsername = $cfg.StudentWindowsUsername
  }
}
Write-Host "Removing LabGuard from this PC..." -ForegroundColor Yellow

Stop-Process -Name "LabGuard.Kiosk" -Force -ErrorAction SilentlyContinue
sc.exe stop LabGuardService 2>$null | Out-Null
Start-Sleep -Seconds 2
sc.exe delete LabGuardService 2>$null | Out-Null
Unregister-ScheduledTask -TaskName "LabGuardKioskAutostart" -Confirm:$false -ErrorAction SilentlyContinue

$revertScript = "C:\Program Files\LabGuard\Revert-LabPolicies.ps1"
if (Test-Path $revertScript) {
  & $revertScript -StudentUsername $StudentUsername
}

Write-Host "LabGuard service, kiosk autostart, and policies removed." -ForegroundColor Green
