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

    public static string BuildUpdateRunnerScript(string stagingDir, string installDir, string lockMarkerPath)
    {
        return $$"""
            $ErrorActionPreference = "Continue"
            $lockFile = "{{lockMarkerPath}}"
            Set-Content -Path $lockFile -Value ([DateTimeOffset]::UtcNow.ToString("O")) -Force

            # Show a fullscreen black shield so students cannot access the desktop while Kiosk restarts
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
              Start-Sleep -Seconds 2
              $svc = Get-Service -Name "LabGuardService" -ErrorAction SilentlyContinue
              if ($svc) { sc.exe stop LabGuardService | Out-Null }
              Stop-Process -Name "LabGuard.Kiosk","LabGuard.Service" -Force -ErrorAction SilentlyContinue
              Start-Sleep -Seconds 2

              for ($attempt = 1; $attempt -le 5; $attempt++) {
                try {
                  Copy-Item -Path "{{stagingDir}}\*" -Destination "{{installDir}}" -Recurse -Force -ErrorAction Stop
                  break
                } catch {
                  if ($attempt -lt 5) { Start-Sleep -Seconds 1 }
                }
              }

              if ($svc) {
                sc.exe start LabGuardService | Out-Null
              } else {
                Start-Process -FilePath "{{installDir}}\LabGuard.Service.exe" -WorkingDirectory "{{installDir}}" -WindowStyle Hidden
                Start-Sleep -Seconds 2
                $kioskExe = "{{installDir}}\LabGuard.Kiosk.exe"
                if (Test-Path $kioskExe) {
                  Start-Process -FilePath $kioskExe -WorkingDirectory "{{installDir}}"
                }
              }

              # Keep the shield up until LabGuard.Kiosk finishes rendering its login window
              for ($i = 0; $i < 20; $i++) {
                [System.Windows.Forms.Application]::DoEvents()
                $k = Get-Process -Name "LabGuard.Kiosk" -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }
                if ($k) {
                  Start-Sleep -Milliseconds 700
                  break
                }
                Start-Sleep -Milliseconds 500
              }
            } finally {
              Remove-Item -Path $lockFile -Force -ErrorAction SilentlyContinue
              if ($shieldForm) {
                try { $shieldForm.Close(); $shieldForm.Dispose() } catch { }
              }
            }
            """;
    }
}
