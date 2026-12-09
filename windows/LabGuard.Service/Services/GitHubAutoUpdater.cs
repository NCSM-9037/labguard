using System.Diagnostics;
using System.IO.Compression;
using System.Net.Http.Headers;
using System.Text.Json;
using LabGuard.Shared;
using LabGuard.Shared.Models;
using LabGuard.Shared.Updating;

namespace LabGuard.Service.Services;

public sealed class ActiveUpdateState
{
    public bool Required { get; set; }
    public string CurrentVersion { get; set; } = LabGuardConstants.AppVersion;
    public string TargetVersion { get; set; } = string.Empty;
    public string Status { get; set; } = "checking"; // downloading | installing | failed
    public string Message { get; set; } = string.Empty;
    public string? Error { get; set; }
}

public sealed class GitHubAutoUpdater
{
    private readonly ILogger<GitHubAutoUpdater> _logger;
    private readonly LabGuardConfig _config;
    private readonly HttpClient _http;
    private readonly object _lock = new();
    private ActiveUpdateState? _currentUpdate;
    private bool _installerLaunched;

    public GitHubAutoUpdater(ILogger<GitHubAutoUpdater> logger, LabGuardConfig config)
    {
        _logger = logger;
        _config = config;
        _http = new HttpClient { Timeout = TimeSpan.FromMinutes(3) };
        _http.DefaultRequestHeaders.UserAgent.Add(new ProductInfoHeaderValue("LabGuard-Updater", LabGuardConstants.AppVersion));
    }

    public ActiveUpdateState? GetCurrentUpdate()
    {
        lock (_lock)
        {
            return _currentUpdate is null
                ? null
                : new ActiveUpdateState
                {
                    Required = _currentUpdate.Required,
                    CurrentVersion = _currentUpdate.CurrentVersion,
                    TargetVersion = _currentUpdate.TargetVersion,
                    Status = _currentUpdate.Status,
                    Message = _currentUpdate.Message,
                    Error = _currentUpdate.Error,
                };
        }
    }

    public bool IsEnabled => !string.IsNullOrWhiteSpace(_config.GitHubRepo);

    public async Task<bool> CheckAndApplyUpdateAsync(CancellationToken ct)
    {
        if (!IsEnabled) return false;
        lock (_lock)
        {
            if (_installerLaunched) return true;
        }

        string repo = _config.GitHubRepo.Trim().Trim('/');
        string apiUrl = $"https://api.github.com/repos/{repo}/releases/latest";

        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, apiUrl);
            req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/vnd.github+json"));
            using var resp = await _http.SendAsync(req, ct);

            if (!resp.IsSuccessStatusCode)
            {
                // If an update was already flagged as required, keep blocking until reachable
                lock (_lock)
                {
                    if (_currentUpdate is not null)
                    {
                        _currentUpdate.Status = "failed";
                        _currentUpdate.Error = $"GitHub returned HTTP {(int)resp.StatusCode}. Retrying...";
                        return true;
                    }
                }
                return false;
            }

            string json = await resp.Content.ReadAsStringAsync(ct);
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;

            string? tagName = root.TryGetProperty("tag_name", out var tagEl) ? tagEl.GetString() : null;
            if (!GitHubUpdateEvaluator.IsUpdateAvailable(LabGuardConstants.AppVersion, tagName))
            {
                lock (_lock) { _currentUpdate = null; }
                return false;
            }

            string? zipUrl = GitHubUpdateEvaluator.SelectZipAssetUrl(root);
            if (string.IsNullOrEmpty(zipUrl))
            {
                SetState(tagName!, "failed", $"Update {tagName} found, waiting for LabGuard-PC.zip asset...", "Release asset LabGuard-PC.zip missing.");
                return true;
            }

            SetState(tagName!, "downloading", $"Mandatory update {tagName} available. Downloading...", null);

            string baseWorkDir = Directory.Exists(@"C:\ProgramData\LabGuard")
                ? @"C:\ProgramData\LabGuard\updates"
                : Path.Combine(Path.GetTempPath(), "LabGuardUpdate");
            Directory.CreateDirectory(baseWorkDir);

            string zipPath = Path.Combine(baseWorkDir, "LabGuard-PC.zip");
            string stagingDir = Path.Combine(baseWorkDir, "staging");
            if (Directory.Exists(stagingDir)) Directory.Delete(stagingDir, recursive: true);
            Directory.CreateDirectory(stagingDir);

            byte[] zipBytes = await _http.GetByteArrayAsync(zipUrl, ct);
            await File.WriteAllBytesAsync(zipPath, zipBytes, ct);

            ZipFile.ExtractToDirectory(zipPath, stagingDir, overwriteFiles: true);

            SetState(tagName!, "installing", $"Installing LabGuard {tagName} and restarting...", null);
            LaunchDetachedInstaller(stagingDir, AppContext.BaseDirectory.TrimEnd('\\'), baseWorkDir);

            lock (_lock) { _installerLaunched = true; }
            return true;
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.LogWarning(ex, "GitHub auto-update check/download failed");
            lock (_lock)
            {
                if (_currentUpdate is not null)
                {
                    _currentUpdate.Status = "failed";
                    _currentUpdate.Error = ex.Message;
                    return true;
                }
            }
            return false;
        }
    }

    private void SetState(string targetVersion, string status, string message, string? error)
    {
        lock (_lock)
        {
            _currentUpdate = new ActiveUpdateState
            {
                Required = true,
                CurrentVersion = LabGuardConstants.AppVersion,
                TargetVersion = targetVersion,
                Status = status,
                Message = message,
                Error = error,
            };
        }
    }

    private static void LaunchDetachedInstaller(string stagingDir, string installDir, string workDir)
    {
        string scriptPath = Path.Combine(workDir, "apply-update.ps1");
        string script = $$"""
            Start-Sleep -Seconds 2
            $svc = Get-Service -Name "LabGuardService" -ErrorAction SilentlyContinue
            if ($svc) { sc.exe stop LabGuardService | Out-Null }
            Stop-Process -Name "LabGuard.Kiosk","LabGuard.Service" -Force -ErrorAction SilentlyContinue
            Start-Sleep -Seconds 2
            Copy-Item -Path "{{stagingDir}}\*" -Destination "{{installDir}}" -Recurse -Force
            if ($svc) {
              sc.exe start LabGuardService | Out-Null
            } else {
              Start-Process -FilePath "{{installDir}}\LabGuard.Service.exe" -WorkingDirectory "{{installDir}}" -WindowStyle Minimized
              Start-Sleep -Seconds 2
              $kioskExe = "{{installDir}}\LabGuard.Kiosk.exe"
              if (Test-Path $kioskExe) {
                Start-Process -FilePath $kioskExe -WorkingDirectory "{{installDir}}"
              }
            }
            """;
        File.WriteAllText(scriptPath, script);

        Process.Start(new ProcessStartInfo
        {
            FileName = "powershell.exe",
            Arguments = $"-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"{scriptPath}\"",
            UseShellExecute = true,
            WindowStyle = ProcessWindowStyle.Hidden,
        });
    }
}
