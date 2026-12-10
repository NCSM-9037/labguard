using System.Diagnostics;
using System.IO.Compression;
using System.Net.Http.Headers;
using System.Text.Json;
using LabGuard.Shared;
using LabGuard.Shared.Models;
using LabGuard.Shared.Security;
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
    private readonly HttpClient _noRedirectHttp;
    private readonly object _lock = new();
    private ActiveUpdateState? _currentUpdate;
    private bool _installerLaunched;

    public GitHubAutoUpdater(ILogger<GitHubAutoUpdater> logger, LabGuardConfig config)
    {
        _logger = logger;
        _config = config;
        _http = new HttpClient { Timeout = TimeSpan.FromMinutes(3) };
        _http.DefaultRequestHeaders.UserAgent.Add(new ProductInfoHeaderValue("LabGuard-Updater", LabGuardConstants.AppVersion));

        var handler = new HttpClientHandler { AllowAutoRedirect = false };
        _noRedirectHttp = new HttpClient(handler) { Timeout = TimeSpan.FromSeconds(15) };
        _noRedirectHttp.DefaultRequestHeaders.UserAgent.Add(new ProductInfoHeaderValue("LabGuard-Updater", LabGuardConstants.AppVersion));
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

    public async Task<bool> CheckAndApplyUpdateAsync(
        CancellationToken ct,
        Func<Task>? onUpdateStarting = null)
    {
        if (!IsEnabled) return false;
        lock (_lock)
        {
            if (_installerLaunched) return true;
        }

        string dataRoot = RuntimePathResolver.ResolveDataDirectory(
            AppContext.BaseDirectory,
            @"C:\ProgramData\LabGuard");
        string baseWorkDir = Path.Combine(dataRoot, "updates");
        string resumeFlagPath = Path.Combine(baseWorkDir, "resume-update.flag");
        string stagingDir = Path.Combine(baseWorkDir, "staging");
        string lockMarkerPath = Path.Combine(Path.GetTempPath(), LabGuardConstants.UpdateLockFileName);

        // Recover cleanly if a previous update was interrupted by a PC restart/power loss
        if (File.Exists(resumeFlagPath))
        {
            string pendingTag = (await File.ReadAllTextAsync(resumeFlagPath, ct)).Trim();
            bool stillNeedsInstall = !string.IsNullOrWhiteSpace(pendingTag)
                && GitHubUpdateEvaluator.IsUpdateAvailable(LabGuardConstants.AppVersion, pendingTag)
                && Directory.Exists(stagingDir)
                && Directory.EnumerateFileSystemEntries(stagingDir).Any();

            if (stillNeedsInstall)
            {
                _logger.LogWarning("Resuming previously interrupted LabGuard update to {Tag} from staging.", pendingTag);
                SetState(pendingTag, "installing", $"Resuming interrupted update {pendingTag}...", null);
                if (onUpdateStarting is not null)
                {
                    await onUpdateStarting();
                }

                LaunchDetachedInstaller(stagingDir, AppContext.BaseDirectory.TrimEnd('\\'), baseWorkDir, resumeFlagPath);
                lock (_lock) { _installerLaunched = true; }
                return true;
            }

            // Previous update already completed before restart — clean up leftover markers/staging
            try { File.Delete(resumeFlagPath); } catch { }
            try { if (File.Exists(lockMarkerPath)) File.Delete(lockMarkerPath); } catch { }
            try { if (Directory.Exists(stagingDir)) Directory.Delete(stagingDir, recursive: true); } catch { }
        }

        string repo = _config.GitHubRepo.Trim().Trim('/');

        try
        {
            var (tagName, fullZipUrl) = await ResolveLatestReleaseAsync(repo, ct);
            if (!GitHubUpdateEvaluator.IsUpdateAvailable(LabGuardConstants.AppVersion, tagName))
            {
                lock (_lock) { _currentUpdate = null; }
                return false;
            }

            if (string.IsNullOrEmpty(fullZipUrl))
            {
                return false;
            }

            // Try fast delta app patch (~2 MB) first when local base runtime & 3D assets already match
            string downloadUrl = fullZipUrl;
            string packageLabel = "full";
            long? contentLength = null;

            string appManifestUrl = GitHubUpdateEvaluator.BuildDirectAssetDownloadUrl(repo, tagName!, "app-manifest.json");
            string appZipUrl = GitHubUpdateEvaluator.BuildDirectAssetDownloadUrl(repo, tagName!, "LabGuard-App.zip");

            bool selectedFastApp = false;
            try
            {
                using var manifestCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
                manifestCts.CancelAfter(TimeSpan.FromSeconds(15));
                using var manifestResp = await _http.GetAsync(appManifestUrl, manifestCts.Token);
                if (manifestResp.IsSuccessStatusCode)
                {
                    string manifestJson = await manifestResp.Content.ReadAsStringAsync(manifestCts.Token);
                    if (GitHubUpdateEvaluator.CanUseFastAppUpdate(AppContext.BaseDirectory, manifestJson))
                    {
                        using var appHeadReq = new HttpRequestMessage(HttpMethod.Head, appZipUrl);
                        using var appHeadResp = await _http.SendAsync(appHeadReq, HttpCompletionOption.ResponseHeadersRead, manifestCts.Token);
                        if (appHeadResp.IsSuccessStatusCode)
                        {
                            downloadUrl = appZipUrl;
                            packageLabel = "fast patch";
                            contentLength = appHeadResp.Content.Headers.ContentLength;
                            selectedFastApp = true;
                        }
                    }
                }
            }
            catch (Exception ex) when (ex is not OperationCanceledException || !ct.IsCancellationRequested)
            {
                _logger.LogDebug(ex, "Fast app-manifest check skipped, falling back to full release zip.");
            }

            if (!selectedFastApp)
            {
                // Confirm full release ZIP finished uploading before locking the PC into update mode
                using var headReq = new HttpRequestMessage(HttpMethod.Head, fullZipUrl);
                using var headResp = await _http.SendAsync(headReq, HttpCompletionOption.ResponseHeadersRead, ct);
                if (!headResp.IsSuccessStatusCode)
                {
                    _logger.LogInformation("Release {Tag} asset {Url} not ready yet (HTTP {Code}).", tagName, fullZipUrl, (int)headResp.StatusCode);
                    return false;
                }
                contentLength = headResp.Content.Headers.ContentLength;
            }

            string sizeHint = contentLength.HasValue ? $" ({contentLength.Value / 1048576.0:F1} MB)" : "";
            SetState(tagName!, "downloading", $"Mandatory update {tagName} ({packageLabel}{sizeHint}) downloading...", null);
            if (onUpdateStarting is not null)
            {
                await onUpdateStarting();
            }

            Directory.CreateDirectory(baseWorkDir);
            string zipPath = Path.Combine(baseWorkDir, selectedFastApp ? "LabGuard-App.zip" : "LabGuard-PC.zip");
            if (Directory.Exists(stagingDir)) Directory.Delete(stagingDir, recursive: true);
            Directory.CreateDirectory(stagingDir);

            await DownloadFileStreamingAsync(downloadUrl, zipPath, tagName!, packageLabel, contentLength, ct);

            ZipFile.ExtractToDirectory(zipPath, stagingDir, overwriteFiles: true);
            try { File.Delete(zipPath); } catch { }

            // Mark staged update ready BEFORE stopping LabGuard processes so reboots mid-apply resume cleanly
            await File.WriteAllTextAsync(resumeFlagPath, tagName!, ct);

            SetState(tagName!, "installing", $"Installing LabGuard {tagName} and restarting...", null);
            LaunchDetachedInstaller(stagingDir, AppContext.BaseDirectory.TrimEnd('\\'), baseWorkDir, resumeFlagPath);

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

    private async Task<(string? TagName, string? ZipUrl)> ResolveLatestReleaseAsync(string repo, CancellationToken ct)
    {
        // Primary: non-API redirect on github.com/<repo>/releases/latest avoids GitHub's 60 req/hr per-IP limit
        try
        {
            string latestWebUrl = $"https://github.com/{repo}/releases/latest";
            using var headReq = new HttpRequestMessage(HttpMethod.Head, latestWebUrl);
            using var headResp = await _noRedirectHttp.SendAsync(headReq, ct);
            string? location = headResp.Headers.Location?.ToString();
            string? tag = GitHubUpdateEvaluator.ExtractTagFromReleaseUrl(location);
            if (!string.IsNullOrEmpty(tag))
            {
                return (tag, GitHubUpdateEvaluator.BuildDirectAssetDownloadUrl(repo, tag));
            }
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.LogDebug(ex, "Web release redirect check failed, falling back to GitHub API.");
        }

        string apiUrl = $"https://api.github.com/repos/{repo}/releases/latest";
        using var apiReq = new HttpRequestMessage(HttpMethod.Get, apiUrl);
        apiReq.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/vnd.github+json"));
        using var apiResp = await _http.SendAsync(apiReq, ct);
        if (!apiResp.IsSuccessStatusCode)
        {
            return (null, null);
        }

        string json = await apiResp.Content.ReadAsStringAsync(ct);
        using var doc = JsonDocument.Parse(json);
        var root = doc.RootElement;
        string? apiTag = root.TryGetProperty("tag_name", out var tagEl) ? tagEl.GetString() : null;
        string? apiZip = GitHubUpdateEvaluator.SelectZipAssetUrl(root);
        return (apiTag, apiZip);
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

    private async Task DownloadFileStreamingAsync(
        string url,
        string destPath,
        string tagName,
        string packageLabel,
        long? expectedTotalBytes,
        CancellationToken ct)
    {
        using var resp = await _http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, ct);
        resp.EnsureSuccessStatusCode();

        long? totalBytes = resp.Content.Headers.ContentLength ?? expectedTotalBytes;
        await using var src = await resp.Content.ReadAsStreamAsync(ct);
        await using var dst = new FileStream(destPath, FileMode.Create, FileAccess.Write, FileShare.None, 81920, useAsync: true);

        byte[] buffer = new byte[81920];
        long downloaded = 0;
        int lastPct = -1;
        int read;
        while ((read = await src.ReadAsync(buffer, ct)) > 0)
        {
            await dst.WriteAsync(buffer.AsMemory(0, read), ct);
            downloaded += read;

            if (totalBytes.HasValue && totalBytes.Value > 0)
            {
                int pct = (int)(downloaded * 100L / totalBytes.Value);
                if (pct >= lastPct + 10 || pct == 100)
                {
                    lastPct = pct;
                    SetState(
                        tagName,
                        "downloading",
                        $"Downloading {packageLabel} {tagName}: {pct}% ({downloaded / 1048576.0:F1}/{totalBytes.Value / 1048576.0:F1} MB)...",
                        null);
                }
            }
        }
    }

    private static void LaunchDetachedInstaller(string stagingDir, string installDir, string workDir, string resumeFlagPath)
    {
        string scriptPath = Path.Combine(workDir, "apply-update.ps1");
        string lockMarkerPath = Path.Combine(Path.GetTempPath(), LabGuardConstants.UpdateLockFileName);
        string script = GitHubUpdateEvaluator.BuildUpdateRunnerScript(stagingDir, installDir, lockMarkerPath, resumeFlagPath);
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
