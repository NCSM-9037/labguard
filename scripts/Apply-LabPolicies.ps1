<#
.SYNOPSIS
Applies OS-level Windows 10 Pro restrictions strictly to the shared LabStudent Standard account.
Run as Administrator on laboratory computers during deployment (never on your dev account).
#>
param(
    [string]$StudentUsername = ""
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($StudentUsername)) {
    $cfgPath = "C:\ProgramData\LabGuard\config.json"
    if (Test-Path $cfgPath) {
        $cfg = Get-Content $cfgPath -Raw | ConvertFrom-Json
        $StudentUsername = $cfg.StudentWindowsUsername
    }
}
if ([string]::IsNullOrWhiteSpace($StudentUsername)) {
    throw "Specify -StudentUsername `"<WindowsAccountName>`" (e.g. Student or User)."
}

if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw "Please run this script in an elevated Administrator PowerShell window."
}

$account = New-Object System.Security.Principal.NTAccount($StudentUsername)
$sid = $account.Translate([System.Security.Principal.SecurityIdentifier]).Value
Write-Host "Applying LabGuard policies to $StudentUsername ($sid)..." -ForegroundColor Cyan

# Load user hive if not currently signed in
$hiveLoadedByScript = $false
$hiveRoot = "Registry::HKEY_USERS\$sid"
if (-not (Test-Path $hiveRoot)) {
    $ntUserDat = "C:\Users\$StudentUsername\NTUSER.DAT"
    if (-not (Test-Path $ntUserDat)) {
        throw "User profile $ntUserDat does not exist yet. Sign into $StudentUsername once first."
    }
    reg load "HKU\$sid" "$ntUserDat" | Out-Null
    $hiveLoadedByScript = $true
}

try {
    $sysPol = "$hiveRoot\Software\Microsoft\Windows\CurrentVersion\Policies\System"
    $cmdPol = "$hiveRoot\Software\Policies\Microsoft\Windows\System"
    $expPol = "$hiveRoot\Software\Microsoft\Windows\CurrentVersion\Policies\Explorer"
    $disPol = "$expPol\DisallowRun"
    $usbPol = "$hiveRoot\Software\Policies\Microsoft\Windows\RemovableStorageDevices\{53f5630d-b6bf-11d0-94f2-00a0c91e9efb}"
    $stkPol = "$hiveRoot\Control Panel\Accessibility\StickyKeys"

    foreach ($p in @($sysPol, $cmdPol, $expPol, $disPol, $usbPol, $stkPol)) {
        New-Item -Path $p -Force | Out-Null
    }

    Set-ItemProperty -Path $sysPol -Name "DisableTaskMgr" -Value 1 -Type DWord
    Set-ItemProperty -Path $sysPol -Name "DisableRegistryTools" -Value 1 -Type DWord
    Set-ItemProperty -Path $sysPol -Name "DisableLockWorkstation" -Value 1 -Type DWord
    Set-ItemProperty -Path $sysPol -Name "DisableChangePassword" -Value 1 -Type DWord
    Set-ItemProperty -Path $cmdPol -Name "DisableCMD" -Value 2 -Type DWord

    Set-ItemProperty -Path $expPol -Name "NoControlPanel" -Value 1 -Type DWord
    Set-ItemProperty -Path $expPol -Name "NoWinKeys" -Value 1 -Type DWord
    Set-ItemProperty -Path $expPol -Name "DisallowRun" -Value 1 -Type DWord

    $tools = @("taskmgr.exe", "regedit.exe", "cmd.exe", "powershell.exe", "pwsh.exe", "mmc.exe", "msconfig.exe", "control.exe")
    for ($i = 0; $i -lt $tools.Count; $i++) {
        Set-ItemProperty -Path $disPol -Name "$($i + 1)" -Value $tools[$i] -Type String
    }

    Set-ItemProperty -Path $usbPol -Name "Deny_Execute" -Value 1 -Type DWord
    Set-ItemProperty -Path $usbPol -Name "Deny_Read" -Value 1 -Type DWord
    Set-ItemProperty -Path $usbPol -Name "Deny_Write" -Value 1 -Type DWord
    Set-ItemProperty -Path $stkPol -Name "Flags" -Value "506" -Type String

    $hklmSys = "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System"
    New-Item -Path $hklmSys -Force | Out-Null
    Set-ItemProperty -Path $hklmSys -Name "HideFastUserSwitching" -Value 1 -Type DWord

    Write-Host "OS-level policies applied cleanly." -ForegroundColor Green
}
finally {
    if ($hiveLoadedByScript) {
        [gc]::Collect()
        Start-Sleep -Milliseconds 300
        reg unload "HKU\$sid" | Out-Null
    }
}
