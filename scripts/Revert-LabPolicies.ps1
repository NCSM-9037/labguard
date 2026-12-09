<#
.SYNOPSIS
Cleanly reverts all LabGuard Windows 10 Pro policies for the LabStudent account and machine.
Run as Administrator.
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
    throw "Specify -StudentUsername `"<WindowsAccountName>`"."
}

if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw "Please run this script in an elevated Administrator PowerShell window."
}

$account = New-Object System.Security.Principal.NTAccount($StudentUsername)
$sid = $account.Translate([System.Security.Principal.SecurityIdentifier]).Value
Write-Host "Reverting LabGuard policies for $StudentUsername ($sid)..." -ForegroundColor Yellow

$hiveLoadedByScript = $false
$hiveRoot = "Registry::HKEY_USERS\$sid"
if (-not (Test-Path $hiveRoot)) {
    $ntUserDat = "C:\Users\$StudentUsername\NTUSER.DAT"
    if (Test-Path $ntUserDat) {
        reg load "HKU\$sid" "$ntUserDat" | Out-Null
        $hiveLoadedByScript = $true
    }
}

try {
    if (Test-Path $hiveRoot) {
        $sysPol = "$hiveRoot\Software\Microsoft\Windows\CurrentVersion\Policies\System"
        $cmdPol = "$hiveRoot\Software\Policies\Microsoft\Windows\System"
        $expPol = "$hiveRoot\Software\Microsoft\Windows\CurrentVersion\Policies\Explorer"
        $usbPol = "$hiveRoot\Software\Policies\Microsoft\Windows\RemovableStorageDevices\{53f5630d-b6bf-11d0-94f2-00a0c91e9efb}"

        foreach ($name in @("DisableTaskMgr", "DisableRegistryTools", "DisableLockWorkstation", "DisableChangePassword")) {
            Remove-ItemProperty -Path $sysPol -Name $name -ErrorAction SilentlyContinue
        }
        Remove-ItemProperty -Path $cmdPol -Name "DisableCMD" -ErrorAction SilentlyContinue
        foreach ($name in @("NoControlPanel", "NoWinKeys", "DisallowRun")) {
            Remove-ItemProperty -Path $expPol -Name $name -ErrorAction SilentlyContinue
        }
        Remove-Item -Path "$expPol\DisallowRun" -Recurse -Force -ErrorAction SilentlyContinue
        Remove-Item -Path $usbPol -Recurse -Force -ErrorAction SilentlyContinue
    }

    Remove-ItemProperty -Path "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System" -Name "HideFastUserSwitching" -ErrorAction SilentlyContinue

    # Clean LabGuard browser URLBlocklist / WebsiteFilter policies
    foreach ($bp in @(
        "HKLM:\SOFTWARE\Policies\Google\Chrome",
        "HKLM:\SOFTWARE\Policies\Microsoft\Edge",
        "HKLM:\SOFTWARE\Policies\Mozilla\Firefox"
    )) {
        Remove-Item -Path "$bp\URLBlocklist" -Recurse -Force -ErrorAction SilentlyContinue
        Remove-Item -Path "$bp\WebsiteFilter" -Recurse -Force -ErrorAction SilentlyContinue
        Remove-Item -Path "$bp\DNSOverHTTPS" -Recurse -Force -ErrorAction SilentlyContinue
        foreach ($prop in @("IncognitoModeAvailability", "BrowserGuestModeEnabled", "DnsOverHttpsMode", "DisablePrivateBrowsing")) {
            Remove-ItemProperty -Path $bp -Name $prop -ErrorAction SilentlyContinue
        }
    }

    # Strip LabGuard block from hosts file if present
    $hostsPath = "C:\Windows\System32\drivers\etc\hosts"
    if (Test-Path $hostsPath) {
        $raw = Get-Content $hostsPath -Raw
        $cleaned = [regex]::Replace($raw, "(?s)\r?\n?# LABGUARD-BLOCK-START.*?# LABGUARD-BLOCK-END\r?\n?", "")
        Set-Content -Path $hostsPath -Value $cleaned.TrimEnd() -Encoding ASCII
        ipconfig /flushdns | Out-Null
    }

    Write-Host "All LabGuard policies reverted cleanly." -ForegroundColor Green
}
finally {
    if ($hiveLoadedByScript) {
        [gc]::Collect()
        Start-Sleep -Milliseconds 300
        reg unload "HKU\$sid" | Out-Null
    }
}
