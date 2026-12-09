$ErrorActionPreference = "Continue"
$installDir = Join-Path $env:LOCALAPPDATA "LabGuard"
$startupDir = [Environment]::GetFolderPath("Startup")
$vbsPath = Join-Path $startupDir "LabGuardStart.vbs"

Write-Host "Removing LabGuard User-Mode from '$installDir'..." -ForegroundColor Yellow
Stop-Process -Name "LabGuard.Kiosk","LabGuard.Service" -Force -ErrorAction SilentlyContinue
if (Test-Path $vbsPath) { Remove-Item $vbsPath -Force -ErrorAction SilentlyContinue }

# Clean per-user HKCU policies if applied
$sysPol = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Policies\System"
$cmdPol = "HKCU:\Software\Policies\Microsoft\Windows\System"
$expPol = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Policies\Explorer"
$usbPol = "HKCU:\Software\Policies\Microsoft\Windows\RemovableStorageDevices\{53f5630d-b6bf-11d0-94f2-00a0c91e9efb}"

foreach ($name in @("DisableTaskMgr", "DisableRegistryTools", "DisableLockWorkstation", "DisableChangePassword")) {
  Remove-ItemProperty -Path $sysPol -Name $name -ErrorAction SilentlyContinue
}
Remove-ItemProperty -Path $cmdPol -Name "DisableCMD" -ErrorAction SilentlyContinue
foreach ($name in @("NoControlPanel", "NoWinKeys", "DisallowRun")) {
  Remove-ItemProperty -Path $expPol -Name $name -ErrorAction SilentlyContinue
}
Remove-Item -Path "$expPol\DisallowRun" -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item -Path $usbPol -Recurse -Force -ErrorAction SilentlyContinue

Write-Host "LabGuard User-Mode stopped and removed." -ForegroundColor Green
