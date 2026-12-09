param(
  [Parameter(Mandatory = $true)]
  [string]$ServerBaseUrl,

  [Parameter(Mandatory = $true)]
  [string]$MachineToken,

  [string]$PcName = $env:COMPUTERNAME,
  [int]$IdleLogoutMinutes = 15,
  [string]$GitHubRepo = ""
)

$ErrorActionPreference = "Stop"
$installDir = Join-Path $env:LOCALAPPDATA "LabGuard"
$startupDir = [Environment]::GetFolderPath("Startup")

Write-Host "Installing LabGuard (User-Mode) to '$installDir' for PC '$PcName'..." -ForegroundColor Cyan

Stop-Process -Name "LabGuard.Kiosk","LabGuard.Service" -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 1

New-Item -ItemType Directory -Path $installDir -Force | Out-Null
Copy-Item -Path "$PSScriptRoot\*" -Destination $installDir -Recurse -Force

$configObj = [ordered]@{
  ServerBaseUrl              = $ServerBaseUrl.TrimEnd("/")
  MachineToken               = $MachineToken.Trim()
  PcName                     = $PcName
  EnforceKioskLock           = $true
  StudentWindowsUsername     = $env:USERNAME
  IdleLogoutMinutes          = $IdleLogoutMinutes
  GitHubRepo                 = $GitHubRepo.Trim()
  UpdateCheckIntervalMinutes = 5
}
$configJson = $configObj | ConvertTo-Json -Depth 3
Set-Content -Path (Join-Path $installDir "config.json") -Value $configJson -Encoding UTF8

# Auto-start Service + Kiosk on Windows login without UAC
$svcExe = Join-Path $installDir "LabGuard.Service.exe"
$kioskExe = Join-Path $installDir "LabGuard.Kiosk.exe"
$vbsPath = Join-Path $startupDir "LabGuardStart.vbs"
$vbsContent = @"
Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = "$installDir"
WshShell.Run Chr(34) & "$svcExe" & Chr(34), 0, False
WScript.Sleep 1500
WshShell.Run Chr(34) & "$kioskExe" & Chr(34), 1, False
"@
Set-Content -Path $vbsPath -Value $vbsContent -Encoding ASCII

Start-Process -FilePath $svcExe -WorkingDirectory $installDir -WindowStyle Hidden
Start-Sleep -Seconds 2
Start-Process -FilePath $kioskExe -WorkingDirectory $installDir

Write-Host "`nLabGuard User-Mode installed & launched!" -ForegroundColor Green
Write-Host "Installed in: $installDir"
Write-Host "Startup hook: $vbsPath"
