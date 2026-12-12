using System.Security.Cryptography;
using System.Text.Json;

namespace LabGuard.Shared.Updating;

/// <summary>
/// Pure helper for parsing GitHub Release tags and selecting the Windows installer zip asset.
/// </summary>
public static class GitHubUpdateEvaluator
{
    public static bool TryParseSemVer(string? tagOrVersion, out Version parsed)
    {
        parsed = new Version(0, 0, 0);
        if (string.IsNullOrWhiteSpace(tagOrVersion)) return false;

        string clean = tagOrVersion.Trim().TrimStart('v', 'V');
        int dashIdx = clean.IndexOf('-');
        if (dashIdx > 0) clean = clean[..dashIdx];

        if (!Version.TryParse(clean, out var v)) return false;
        int major = Math.Max(0, v.Major);
        int minor = Math.Max(0, v.Minor);
        int build = v.Build >= 0 ? v.Build : 0;
        parsed = new Version(major, minor, build);
        return true;
    }

    public static bool IsUpdateAvailable(string currentVersion, string? latestTag)
    {
        if (!TryParseSemVer(currentVersion, out var curr)) return false;
        if (!TryParseSemVer(latestTag, out var latest)) return false;
        return latest > curr;
    }

    public static string? SelectZipAssetUrl(JsonElement releaseRoot, string preferredAssetName = "LabGuard-PC.zip")
    {
        if (!releaseRoot.TryGetProperty("assets", out var assetsEl) ||
            assetsEl.ValueKind != JsonValueKind.Array)
        {
            return null;
        }

        string? fallbackZipUrl = null;
        foreach (var asset in assetsEl.EnumerateArray())
        {
            string? name = asset.TryGetProperty("name", out var nEl) ? nEl.GetString() : null;
            string? url = asset.TryGetProperty("browser_download_url", out var uEl) ? uEl.GetString() : null;
            if (string.IsNullOrWhiteSpace(name) || string.IsNullOrWhiteSpace(url)) continue;

            if (string.Equals(name, preferredAssetName, StringComparison.OrdinalIgnoreCase))
            {
                return url;
            }
            if (fallbackZipUrl is null && name.EndsWith(".zip", StringComparison.OrdinalIgnoreCase))
            {
                fallbackZipUrl = url;
            }
        }

        return fallbackZipUrl;
    }

    public static string? ExtractTagFromReleaseUrl(string? url)
    {
        if (string.IsNullOrWhiteSpace(url)) return null;

        int idx = url.IndexOf("/releases/tag/", StringComparison.OrdinalIgnoreCase);
        if (idx < 0) return null;

        string tail = url[(idx + "/releases/tag/".Length)..].Trim();
        int qIdx = tail.IndexOfAny(['?', '#', '/']);
        if (qIdx >= 0) tail = tail[..qIdx];
        return string.IsNullOrWhiteSpace(tail) ? null : Uri.UnescapeDataString(tail);
    }

    public static string BuildDirectAssetDownloadUrl(
        string repo,
        string tagName,
        string assetName = "LabGuard-PC.zip")
    {
        string cleanRepo = repo.Trim().Trim('/');
        string cleanTag = Uri.EscapeDataString(tagName.Trim());
        string cleanAsset = Uri.EscapeDataString(assetName.Trim());
        return $"https://github.com/{cleanRepo}/releases/download/{cleanTag}/{cleanAsset}";
    }

    public static bool CanUseFastAppUpdate(string installDir, string? manifestJson)
    {
        if (string.IsNullOrWhiteSpace(installDir) || string.IsNullOrWhiteSpace(manifestJson))
        {
            return false;
        }

        try
        {
            using var doc = JsonDocument.Parse(manifestJson);
            if (!doc.RootElement.TryGetProperty("base_files", out var baseFiles) ||
                baseFiles.ValueKind != JsonValueKind.Array ||
                baseFiles.GetArrayLength() == 0)
            {
                return false;
            }

            string normalizedRoot = Path.GetFullPath(installDir);
            if (!normalizedRoot.EndsWith(Path.DirectorySeparatorChar))
            {
                normalizedRoot += Path.DirectorySeparatorChar;
            }

            foreach (var entry in baseFiles.EnumerateArray())
            {
                string? relPath = entry.TryGetProperty("path", out var pEl) ? pEl.GetString() : null;
                string? expectedHash = entry.TryGetProperty("sha256", out var hEl) ? hEl.GetString() : null;
                if (string.IsNullOrWhiteSpace(relPath) || string.IsNullOrWhiteSpace(expectedHash))
                {
                    return false;
                }

                string cleanRel = relPath.Trim().Replace('/', Path.DirectorySeparatorChar);
                if (Path.IsPathRooted(cleanRel) || cleanRel.Contains("..", StringComparison.Ordinal))
                {
                    return false;
                }

                string fullPath = Path.GetFullPath(Path.Combine(normalizedRoot, cleanRel));
                if (!fullPath.StartsWith(normalizedRoot, StringComparison.OrdinalIgnoreCase) ||
                    !File.Exists(fullPath))
                {
                    return false;
                }

                using var fs = File.OpenRead(fullPath);
                byte[] hashBytes = SHA256.HashData(fs);
                string actualHash = Convert.ToHexString(hashBytes);
                if (!string.Equals(actualHash, expectedHash.Trim(), StringComparison.OrdinalIgnoreCase))
                {
                    return false;
                }
            }

            return true;
        }
        catch
        {
            return false;
        }
    }

    public static string BuildUpdateRunnerScript(
        string stagingDir,
        string installDir,
        string lockMarkerPath,
        string? resumeFlagPath = null)
    {
        string resumeFlagLine = string.IsNullOrWhiteSpace(resumeFlagPath) ? "" : resumeFlagPath;
        return $$"""
            $ErrorActionPreference = "Continue"
            $lockFile = "{{lockMarkerPath}}"
            $resumeFlag = "{{resumeFlagLine}}"
            $stagingDir = "{{stagingDir}}"
            $installDir = "{{installDir}}"
            Set-Content -Path $lockFile -Value ([DateTimeOffset]::UtcNow.ToString("O")) -Force

            # Show a fullscreen dark shield so students cannot access the desktop while Kiosk restarts
            $shieldForm = $null
            try {
              Add-Type -AssemblyName System.Windows.Forms -ErrorAction SilentlyContinue
              Add-Type -AssemblyName System.Drawing -ErrorAction SilentlyContinue
              $shieldForm = New-Object System.Windows.Forms.Form
              $shieldForm.FormBorderStyle = 'None'
              $shieldForm.WindowState = 'Maximized'
              $shieldForm.TopMost = $true
              $shieldForm.ShowInTaskbar = $false
              $shieldForm.BackColor = [System.Drawing.Color]::FromArgb(17, 24, 39)
              $lbl = New-Object System.Windows.Forms.Label
              $lbl.Text = "Updating LabGuard... Please wait.`nThe login screen will appear automatically."
              $lbl.ForeColor = [System.Drawing.Color]::White
              $lbl.Font = New-Object System.Drawing.Font("Segoe UI", 18, [System.Drawing.FontStyle]::Bold)
              $lbl.TextAlign = 'MiddleCenter'
              $lbl.Dock = 'Fill'
              $shieldForm.Controls.Add($lbl)
              $shieldForm.Show()
              [System.Windows.Forms.Application]::DoEvents()
            } catch { }

            try {
              $svc = Get-Service -Name "LabGuardService" -ErrorAction SilentlyContinue
              if ($svc) { sc.exe stop LabGuardService | Out-Null }
              Stop-Process -Name "LabGuard.Kiosk","LabGuard.Service" -Force -ErrorAction SilentlyContinue

              # Poll actively for process exit (~0.2s) instead of long hardcoded sleeps
              for ($w = 0; $w -lt 25; $w++) {
                $alive = Get-Process -Name "LabGuard.Kiosk","LabGuard.Service" -ErrorAction SilentlyContinue
                if (-not $alive) { break }
                if ($w -eq 5 -or $w -eq 12) {
                  Stop-Process -Name "LabGuard.Kiosk","LabGuard.Service" -Force -ErrorAction SilentlyContinue
                }
                Start-Sleep -Milliseconds 150
              }

              # Differential + atomic (.upd.tmp -> Move) copy so only changed files are replaced
              $sha = [System.Security.Cryptography.SHA256]::Create()
              $resolvedStageRoot = (Resolve-Path $stagingDir).Path.TrimEnd('\')
              $stagedFiles = Get-ChildItem -Path $resolvedStageRoot -Recurse -File
              $stagePrefixLen = $resolvedStageRoot.Length + 1
              foreach ($src in $stagedFiles) {
                $rel = $src.FullName.Substring($stagePrefixLen)
                $dest = Join-Path $installDir $rel
                $destParent = Split-Path -Parent $dest
                if (-not (Test-Path $destParent)) {
                  New-Item -ItemType Directory -Path $destParent -Force | Out-Null
                }

                $needsCopy = $true
                if (Test-Path $dest) {
                  $destItem = Get-Item $dest
                  if ($destItem.Length -eq $src.Length) {
                    $s1 = $null
                    $s2 = $null
                    try {
                      $s1 = [System.IO.File]::OpenRead($src.FullName)
                      $s2 = [System.IO.File]::OpenRead($dest)
                      $h1 = [System.BitConverter]::ToString($sha.ComputeHash($s1))
                      $h2 = [System.BitConverter]::ToString($sha.ComputeHash($s2))
                      if ($h1 -eq $h2) { $needsCopy = $false }
                    } catch {
                      $needsCopy = $true
                    } finally {
                      if ($s1) { $s1.Dispose() }
                      if ($s2) { $s2.Dispose() }
                    }
                  }
                }

                if (-not $needsCopy) { continue }

                $tmpDest = "$dest.upd.tmp"
                for ($attempt = 1; $attempt -le 5; $attempt++) {
                  try {
                    [System.IO.File]::Copy($src.FullName, $tmpDest, $true)
                    Move-Item -LiteralPath $tmpDest -Destination $dest -Force -ErrorAction Stop
                    break
                  } catch {
                    Remove-Item -Path $tmpDest -Force -ErrorAction SilentlyContinue
                    if ($attempt -lt 5) { Start-Sleep -Milliseconds 300 }
                  }
                }
              }
              $sha.Dispose()

              if ($svc) {
                sc.exe start LabGuardService | Out-Null
              } else {
                Start-Process -FilePath "$installDir\LabGuard.Service.exe" -WorkingDirectory $installDir -WindowStyle Hidden
                Start-Sleep -Milliseconds 900
                $kioskExe = "$installDir\LabGuard.Kiosk.exe"
                if (Test-Path $kioskExe) {
                  Start-Process -FilePath $kioskExe -WorkingDirectory $installDir
                }
              }

              # Keep the shield up until LabGuard.Kiosk finishes rendering its login window
              for ($i = 0; $i -lt 40; $i++) {
                [System.Windows.Forms.Application]::DoEvents()
                $k = Get-Process -Name "LabGuard.Kiosk" -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }
                if ($k) {
                  Start-Sleep -Milliseconds 350
                  break
                }
                Start-Sleep -Milliseconds 200
              }

              if ($resumeFlag -and (Test-Path $resumeFlag)) {
                Remove-Item -Path $resumeFlag -Force -ErrorAction SilentlyContinue
              }
              Remove-Item -Path $stagingDir -Recurse -Force -ErrorAction SilentlyContinue
            } finally {
              Remove-Item -Path $lockFile -Force -ErrorAction SilentlyContinue
              if ($shieldForm) {
                try { $shieldForm.Close(); $shieldForm.Dispose() } catch { }
              }
            }
            """;
    }
}
