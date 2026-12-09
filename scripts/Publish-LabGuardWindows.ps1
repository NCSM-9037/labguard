param(
  [string]$OutDir = ".\dist\LabGuard-PC",
  [bool]$SelfContained = $true
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$target = Join-Path $root $OutDir
if (Test-Path $target) {
  Remove-Item $target -Recurse -Force
}
New-Item -ItemType Directory -Path $target -Force | Out-Null

$scFlag = if ($SelfContained) { "true" } else { "false" }

Write-Host "Publishing LabGuard.Service (win-x64, SelfContained=$scFlag)..." -ForegroundColor Cyan
dotnet publish (Join-Path $root "windows\LabGuard.Service\LabGuard.Service.csproj") `
  -c Release -r win-x64 --self-contained $scFlag -o $target

Write-Host "Publishing LabGuard.Kiosk (win-x64, SelfContained=$scFlag)..." -ForegroundColor Cyan
dotnet publish (Join-Path $root "windows\LabGuard.Kiosk\LabGuard.Kiosk.csproj") `
  -c Release -r win-x64 --self-contained $scFlag -o $target

Copy-Item (Join-Path $PSScriptRoot "Apply-LabPolicies.ps1") $target -Force
Copy-Item (Join-Path $PSScriptRoot "Revert-LabPolicies.ps1") $target -Force
Copy-Item (Join-Path $PSScriptRoot "Install-LabGuardPC.ps1") $target -Force
Copy-Item (Join-Path $PSScriptRoot "Uninstall-LabGuardPC.ps1") $target -Force
Copy-Item (Join-Path $PSScriptRoot "Install-LabGuardUserMode.ps1") $target -Force
Copy-Item (Join-Path $PSScriptRoot "Uninstall-LabGuardUserMode.ps1") $target -Force

$zipPath = Join-Path (Split-Path -Parent $target) "LabGuard-PC.zip"
if (Test-Path $zipPath) {
  Remove-Item $zipPath -Force
}
Compress-Archive -Path "$target\*" -DestinationPath $zipPath -CompressionLevel Optimal

Write-Host "`nPublished lab installer bundle to: $target" -ForegroundColor Green
Write-Host "Created GitHub Release zip asset:  $zipPath" -ForegroundColor Green
