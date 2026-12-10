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

# Avoid running alongside an old Admin Windows Service or duplicate scheduled tasks
$existingSvc = Get-Service -Name "LabGuardService" -ErrorAction SilentlyContinue
if ($existingSvc) {
  try {
    sc.exe stop LabGuardService 2>$null | Out-Null
    sc.exe delete LabGuardService 2>$null | Out-Null
  } catch { }
  $svcNow = Get-Service -Name "LabGuardService" -ErrorAction SilentlyContinue
  if ($svcNow -and $svcNow.Status -eq 'Running') {
    Write-Warning "Windows Service 'LabGuardService' is running on this PC. If switching from Admin mode to User-Mode, stop/remove it from an Admin shell or they will conflict."
  }
}
Unregister-ScheduledTask -TaskName "LabGuardKioskAutostart" -Confirm:$false -ErrorAction SilentlyContinue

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

# Best-effort HKCU restrictions for Standard Account (process enforcer also blocks these live)
try {
  $hkcuSys = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Policies\System"
  $hkcuExp = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Policies\Explorer"
  New-Item -Path $hkcuSys -Force -ErrorAction SilentlyContinue | Out-Null
  New-Item -Path $hkcuExp -Force -ErrorAction SilentlyContinue | Out-Null
  Set-ItemProperty -Path $hkcuSys -Name "DisableTaskMgr" -Value 1 -Type DWord -ErrorAction SilentlyContinue
  Set-ItemProperty -Path $hkcuSys -Name "DisableRegistryTools" -Value 1 -Type DWord -ErrorAction SilentlyContinue
  Set-ItemProperty -Path $hkcuExp -Name "NoControlPanel" -Value 1 -Type DWord -ErrorAction SilentlyContinue
} catch { }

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
