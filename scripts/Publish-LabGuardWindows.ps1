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

$distRoot = Split-Path -Parent $target
$zipPath = Join-Path $distRoot "LabGuard-PC.zip"
if (Test-Path $zipPath) {
  Remove-Item $zipPath -Force
}
Compress-Archive -Path "$target\*" -DestinationPath $zipPath -CompressionLevel Optimal

# Build tiny fast-update package (LabGuard binaries + Web UI + scripts) and SHA-256 base manifest
$appStage = Join-Path $distRoot "LabGuard-App-Stage"
if (Test-Path $appStage) {
  Remove-Item $appStage -Recurse -Force
}
New-Item -ItemType Directory -Path $appStage -Force | Out-Null

$baseFiles = [System.Collections.Generic.List[object]]::new()
$allFiles = Get-ChildItem -Path $target -Recurse -File
foreach ($f in $allFiles) {
  $rel = $f.FullName.Substring($target.Length + 1).Replace('\', '/')
  $isRoot = -not $rel.Contains('/')
  $isAppFile = ($rel -like "Assets/Web/*") -or ($isRoot -and (($f.Name -like "LabGuard.*") -or ($f.Extension -eq ".ps1")))

  if ($isAppFile) {
    $destFile = Join-Path $appStage ($rel.Replace('/', '\'))
    $destDir = Split-Path -Parent $destFile
    if (-not (Test-Path $destDir)) {
      New-Item -ItemType Directory -Path $destDir -Force | Out-Null
    }
    Copy-Item $f.FullName $destFile -Force
  } else {
    $hash = (Get-FileHash -Path $f.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    $baseFiles.Add([pscustomobject]@{
      path   = $rel
      sha256 = $hash
    })
  }
}

$appZipPath = Join-Path $distRoot "LabGuard-App.zip"
if (Test-Path $appZipPath) {
  Remove-Item $appZipPath -Force
}
Compress-Archive -Path "$appStage\*" -DestinationPath $appZipPath -CompressionLevel Optimal
Remove-Item $appStage -Recurse -Force

$manifestPath = Join-Path $distRoot "app-manifest.json"
$manifestObj = [ordered]@{
  base_files = $baseFiles
}
[System.IO.File]::WriteAllText($manifestPath, ($manifestObj | ConvertTo-Json -Depth 4 -Compress))

Write-Host "`nPublished lab installer bundle to: $target" -ForegroundColor Green
Write-Host "Created GitHub Release full zip:   $zipPath" -ForegroundColor Green
Write-Host "Created GitHub Release app patch:  $appZipPath" -ForegroundColor Green
Write-Host "Created base manifest:             $manifestPath" -ForegroundColor Green
