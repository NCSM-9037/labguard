#Requires -RunAsAdministrator
param(
  [Parameter(Mandatory = $true)]
  [string]$ServerBaseUrl,

  [Parameter(Mandatory = $true)]
  [string]$MachineToken,

  [string]$PcName = $env:COMPUTERNAME,
  [string]$StudentUsername = "",
  [int]$IdleLogoutMinutes = 15,
  [string]$GitHubRepo = ""
)

$ErrorActionPreference = "Stop"
$installDir = "C:\Program Files\LabGuard"
$dataDir = "C:\ProgramData\LabGuard"

# Auto-detect a non-built-in student account if -StudentUsername was not specified
if ([string]::IsNullOrWhiteSpace($StudentUsername)) {
  $excluded = @("Administrator", "Guest", "DefaultAccount", "WDAGUtilityAccount")
  $candidates = Get-LocalUser | Where-Object { $_.Enabled -and ($excluded -notcontains $_.Name) }
  $adminMembers = (Get-LocalGroupMember -Group "Administrators" -ErrorAction SilentlyContinue).Name
  $nonAdmin = $candidates | Where-Object {
    $uName = $_.Name
    -not ($adminMembers -contains "$env:COMPUTERNAME\$uName" -or $adminMembers -contains $uName)
  }
  if ($nonAdmin.Count -eq 1) {
    $StudentUsername = $nonAdmin[0].Name
  } elseif ($candidates.Count -eq 1) {
    $StudentUsername = $candidates[0].Name
  } else {
    $names = ($candidates | ForEach-Object { $_.Name }) -join ", "
    throw "Multiple local accounts found ($names). Please pass -StudentUsername `"<AccountName>`"."
  }
}

Write-Host "Installing LabGuard for PC '$PcName' (Student Windows account: '$StudentUsername')..." -ForegroundColor Cyan
New-Item -ItemType Directory -Path $installDir -Force | Out-Null
New-Item -ItemType Directory -Path $dataDir -Force | Out-Null

# Stop existing service/kiosk if upgrading and clean up any conflicting User-Mode startup hook
sc.exe stop LabGuardService 2>$null | Out-Null
Stop-Process -Name "LabGuard.Kiosk","LabGuard.Service" -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 1
$userStartupVbs = "C:\Users\$StudentUsername\AppData\Roaming\Microsoft\Windows\Start Menu\Programs\Startup\LabGuardStart.vbs"
if (Test-Path $userStartupVbs) { Remove-Item -Path $userStartupVbs -Force -ErrorAction SilentlyContinue }

# Copy binaries & assets
Copy-Item -Path "$PSScriptRoot\*" -Destination $installDir -Recurse -Force

# Write production config
$configObj = [ordered]@{
  ServerBaseUrl              = $ServerBaseUrl.TrimEnd("/")
  MachineToken               = $MachineToken.Trim()
  PcName                     = $PcName
  EnforceKioskLock           = $true
  StudentWindowsUsername     = $StudentUsername
  IdleLogoutMinutes          = $IdleLogoutMinutes
  GitHubRepo                 = $GitHubRepo.Trim()
  UpdateCheckIntervalMinutes = 5
}
$configJson = $configObj | ConvertTo-Json -Depth 3
Set-Content -Path (Join-Path $dataDir "config.json") -Value $configJson -Encoding UTF8

# Register Windows Service
$serviceExe = Join-Path $installDir "LabGuard.Service.exe"
$existingSvc = Get-Service -Name "LabGuardService" -ErrorAction SilentlyContinue
if ($existingSvc) {
  sc.exe config LabGuardService binPath= "`"$serviceExe`"" start= auto | Out-Null
} else {
  sc.exe create LabGuardService binPath= "`"$serviceExe`"" start= auto DisplayName= "LabGuard Monitoring Service" | Out-Null
}
sc.exe failure LabGuardService reset= 86400 actions= restart/5000/restart/5000/restart/10000 | Out-Null
sc.exe start LabGuardService | Out-Null

# Register Kiosk auto-launch at logon for Student account
$kioskExe = Join-Path $installDir "LabGuard.Kiosk.exe"
$action = New-ScheduledTaskAction -Execute $kioskExe -WorkingDirectory $installDir
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $StudentUsername
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Days 365)
Register-ScheduledTask -TaskName "LabGuardKioskAutostart" -Action $action -Trigger $trigger -Settings $settings -User $StudentUsername -Force | Out-Null

# Apply Windows policies scoped to Student SID only
$applyScript = Join-Path $installDir "Apply-LabPolicies.ps1"
if (Test-Path $applyScript) {
  & $applyScript -StudentUsername $StudentUsername
}

Write-Host "`nLabGuard installed successfully!" -ForegroundColor Green
Write-Host "Config saved at: $dataDir\config.json"
Write-Host "Sign in as '$StudentUsername' on this PC to verify Kiosk launch."
