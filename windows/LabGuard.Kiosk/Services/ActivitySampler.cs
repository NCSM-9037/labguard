using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using LabGuard.Shared.Models;
using LabGuard.Shared.Monitoring;

namespace LabGuard.Kiosk.Services;

/// <summary>
/// Runs in Session 1 (the student's desktop session) to sample foreground app, open user windows,
/// browser domain, and Win32 idle time every 2 seconds, flushing deltas every 10 seconds.
/// </summary>
public sealed class ActivitySampler : IDisposable
{
    private static readonly HashSet<string> IgnoredProcesses = new(StringComparer.OrdinalIgnoreCase)
    {
        "LabGuard.Kiosk",
        "LabGuard.Service",
        "TextInputHost",
        "ApplicationFrameHost",
        "ShellExperienceHost",
        "SearchHost",
        "StartMenuExperienceHost",
        "SystemSettings",
        "LockApp",
        "Idle",
    };

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [StructLayout(LayoutKind.Sequential)]
    private struct LastInputInfo
    {
        public uint cbSize;
        public uint dwTime;
    }

    [DllImport("user32.dll")]
    private static extern bool GetLastInputInfo(ref LastInputInfo plii);

    private readonly PipeClient _pipe;
    private readonly Dictionary<string, int> _appDeltas = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<(string Domain, string Title), int> _webDeltas = new();

    private CancellationTokenSource? _cts;
    private Task? _loopTask;
    private string? _sessionId;
    private int _idleLogoutMinutes = 15;
    private bool _enforceIdleLogout;
    private string _lastSeenFocusKey = string.Empty;
    private string _lastInspectedFocusKey = string.Empty;
    private int _focusStableTicks;
    private DateTimeOffset _lastAiInspectUtc = DateTimeOffset.MinValue;
    private int _aiInspectInFlight;

    public event Action<string>? ForceOrIdleLogoutTriggered;

    public ActivitySampler(PipeClient pipe)
    {
        _pipe = pipe;
    }

    public void Start(string sessionId, int idleLogoutMinutes, bool enforceIdleLogout)
    {
        Stop();
        _sessionId = sessionId;
        _idleLogoutMinutes = Math.Max(1, idleLogoutMinutes);
        _enforceIdleLogout = enforceIdleLogout;
        _appDeltas.Clear();
        _webDeltas.Clear();
        _lastSeenFocusKey = string.Empty;
        _lastInspectedFocusKey = string.Empty;
        _focusStableTicks = 0;
        _lastAiInspectUtc = DateTimeOffset.MinValue;

        _cts = new CancellationTokenSource();
        _loopTask = Task.Run(() => RunLoopAsync(_cts.Token));
    }

    public async Task FlushNowAsync()
    {
        string? sid = _sessionId;
        if (string.IsNullOrEmpty(sid)) return;

        try
        {
            var (fgApp, fgTitle, fgDomain, runningApps, idleSec) = SampleOnce();
            await FlushTelemetryAsync(sid, fgApp, fgTitle, fgDomain, runningApps, idleSec, CancellationToken.None);
        }
        catch
        {
            // Best-effort flush on logout/shutdown
        }
    }

    public void Stop()
    {
        if (_cts is not null)
        {
            _cts.Cancel();
            _cts.Dispose();
            _cts = null;
        }
        _sessionId = null;
    }

    private async Task RunLoopAsync(CancellationToken ct)
    {
        int sampleCount = 0;

        while (!ct.IsCancellationRequested)
        {
            try
            {
                await Task.Delay(2000, ct);
                string? sid = _sessionId;
                if (string.IsNullOrEmpty(sid)) break;

                var (fgApp, fgTitle, fgDomain, runningApps, idleSec) = SampleOnce();

                if (_enforceIdleLogout && idleSec >= _idleLogoutMinutes * 60)
                {
                    ForceOrIdleLogoutTriggered?.Invoke("idle");
                    break;
                }

                if (!string.IsNullOrEmpty(fgApp))
                {
                    _appDeltas[fgApp] = _appDeltas.GetValueOrDefault(fgApp) + 2;
                }
                if (!string.IsNullOrEmpty(fgDomain))
                {
                    var key = (fgDomain.ToLowerInvariant(), fgTitle ?? string.Empty);
                    _webDeltas[key] = _webDeltas.GetValueOrDefault(key) + 2;
                }

                // Trigger AI screen check only when student switches software (Alt+Tab), browser tab, or video title
                MaybeTriggerAiScreenInspect(sid, fgApp, fgTitle, fgDomain, ct);

                sampleCount++;
                // Check force_logout every 4s and flush full telemetry every 10s
                if (sampleCount % 2 == 0)
                {
                    var stateResp = await _pipe.SendAsync(new PipeRequest
                    {
                        Action = "get_session_state",
                        SessionId = sid,
                    }, ct);

                    if (stateResp.Success && stateResp.Data is not null)
                    {
                        bool serverForce = stateResp.Data.Value.TryGetProperty("force_logout", out var fl) && fl.GetBoolean();
                        bool scheduleLocked =
                            stateResp.Data.Value.TryGetProperty("active_schedule_lock", out var sl) &&
                            sl.ValueKind == JsonValueKind.Object;

                        if (serverForce || scheduleLocked)
                        {
                            string reason = scheduleLocked
                                ? "schedule"
                                : stateResp.Data.Value.TryGetProperty("force_logout_reason", out var fr)
                                    ? (fr.GetString() ?? "forced")
                                    : "forced";
                            ForceOrIdleLogoutTriggered?.Invoke(reason);
                            break;
                        }
                    }
                }

                // Flush full telemetry every 30s (instead of 10s) to stay well inside Supabase free-tier limits
                if (sampleCount == 1 || sampleCount % 15 == 0)
                {
                    await FlushTelemetryAsync(sid, fgApp, fgTitle, fgDomain, runningApps, idleSec, ct);
                }
            }
            catch (OperationCanceledException)
            {
                break;
            }
            catch (Exception ex)
            {
                Debug.WriteLine($"ActivitySampler error: {ex.Message}");
            }
        }
    }

    private async Task FlushTelemetryAsync(
        string sessionId,
        string? activeApp,
        string? activeTitle,
        string? activeDomain,
        List<string> runningApps,
        int idleSeconds,
        CancellationToken ct)
    {
        var payload = new TelemetryPayloadDto
        {
            SessionId = sessionId,
            ActiveApp = activeApp,
            ActiveWindowTitle = activeTitle,
            ActiveDomain = activeDomain,
            RunningApps = runningApps,
            AppDeltas = _appDeltas.Select(kv => new AppDeltaDto { AppName = kv.Key, Seconds = kv.Value }).ToList(),
            WebsiteDeltas = _webDeltas
                .Select(kv => new WebsiteDeltaDto
                {
                    Domain = kv.Key.Domain,
                    Title = string.IsNullOrWhiteSpace(kv.Key.Title) ? null : kv.Key.Title,
                    Seconds = kv.Value,
                })
                .ToList(),
            LastActivityAt = DateTimeOffset.UtcNow.AddSeconds(-idleSeconds).UtcDateTime.ToString("yyyy-MM-ddTHH:mm:ss.fffZ"),
        };

        _appDeltas.Clear();
        _webDeltas.Clear();

        var resp = await _pipe.SendAsync(new PipeRequest
        {
            Action = "telemetry",
            SessionId = sessionId,
            TelemetryJson = JsonSerializer.Serialize(payload),
        }, ct);

        if (resp.Success && resp.Data is not null &&
            resp.Data.Value.TryGetProperty("force_logout", out var fl) &&
            fl.GetBoolean())
        {
            string reason = resp.Data.Value.TryGetProperty("logout_reason", out var lr) &&
                            !string.IsNullOrWhiteSpace(lr.GetString())
                ? lr.GetString()!
                : "forced";
            ForceOrIdleLogoutTriggered?.Invoke(reason);
        }
    }

    private static (string? App, string? Title, string? Domain, List<string> RunningApps, int IdleSec) SampleOnce()
    {
        IntPtr hwnd = GetForegroundWindow();
        string? fgApp = null;
        string? fgTitle = null;
        string? fgDomain = null;

        if (hwnd != IntPtr.Zero)
        {
            GetWindowThreadProcessId(hwnd, out uint pid);
            if (pid > 0)
            {
                try
                {
                    using var proc = Process.GetProcessById((int)pid);
                    string rawName = proc.ProcessName;
                    if (!IgnoredProcesses.Contains(rawName))
                    {
                        fgApp = DomainNormalizer.ToFriendlyAppName(rawName);
                        var sb = new StringBuilder(512);
                        _ = GetWindowText(hwnd, sb, sb.Capacity);
                        fgTitle = sb.ToString().Trim();
                        if (string.IsNullOrEmpty(fgTitle)) fgTitle = null;

                        if (BrowserUrlReader.IsSupportedBrowser(rawName))
                        {
                            fgDomain = BrowserUrlReader.TryReadActiveDomain(hwnd, rawName)
                                ?? InferDomainFromTitle(fgTitle);
                        }
                    }
                }
                catch
                {
                    // Process exited mid-sample
                }
            }
        }

        var openApps = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var proc in Process.GetProcesses())
        {
            try
            {
                if (proc.MainWindowHandle != IntPtr.Zero &&
                    !string.IsNullOrWhiteSpace(proc.MainWindowTitle) &&
                    !IgnoredProcesses.Contains(proc.ProcessName))
                {
                    openApps.Add(DomainNormalizer.ToFriendlyAppName(proc.ProcessName));
                }
            }
            catch
            {
                // Access denied or exited
            }
            finally
            {
                proc.Dispose();
            }
        }

        int idleSec = GetIdleSeconds();
        return (fgApp, fgTitle, fgDomain, openApps.OrderBy(x => x).ToList(), idleSec);
    }

    private void MaybeTriggerAiScreenInspect(
        string sessionId,
        string? fgApp,
        string? fgTitle,
        string? fgDomain,
        CancellationToken ct)
    {
        if (string.IsNullOrEmpty(fgApp)) return;

        string focusKey = $"{fgApp}|{fgTitle ?? string.Empty}|{fgDomain ?? string.Empty}";
        if (!string.Equals(focusKey, _lastSeenFocusKey, StringComparison.OrdinalIgnoreCase))
        {
            _lastSeenFocusKey = focusKey;
            _focusStableTicks = 0;
            return;
        }

        _focusStableTicks++;
        if (_focusStableTicks < 2) return;
        if (string.Equals(focusKey, _lastInspectedFocusKey, StringComparison.OrdinalIgnoreCase)) return;

        var now = DateTimeOffset.UtcNow;
        if ((now - _lastAiInspectUtc).TotalSeconds < 60) return;
        if (Interlocked.CompareExchange(ref _aiInspectInFlight, 1, 0) != 0) return;

        _lastInspectedFocusKey = focusKey;
        _lastAiInspectUtc = now;

        _ = Task.Run(async () =>
        {
            try
            {
                string? dataUrl = ScreenCaptureService.CapturePrimaryScreenAsDataUrl(720, 50L);
                if (string.IsNullOrEmpty(dataUrl) || ct.IsCancellationRequested) return;

                string payloadJson = JsonSerializer.Serialize(new
                {
                    session_id = sessionId,
                    active_app = fgApp,
                    active_window_title = fgTitle,
                    active_domain = fgDomain,
                    screenshot_data_url = dataUrl,
                });

                await _pipe.SendAsync(new PipeRequest
                {
                    Action = "ai_inspect",
                    SessionId = sessionId,
                    PayloadJson = payloadJson,
                }, ct);
            }
            catch
            {
                // Non-critical background AI inspection
            }
            finally
            {
                Interlocked.Exchange(ref _aiInspectInFlight, 0);
            }
        }, ct);
    }

    private static string? InferDomainFromTitle(string? title)
    {
        if (string.IsNullOrWhiteSpace(title)) return null;
        if (title.Contains(" - YouTube", StringComparison.OrdinalIgnoreCase)) return "youtube.com";
        if (title.Contains(" - Vimeo", StringComparison.OrdinalIgnoreCase)) return "vimeo.com";
        if (title.Contains(" - Udemy", StringComparison.OrdinalIgnoreCase)) return "udemy.com";
        if (title.Contains(" - Coursera", StringComparison.OrdinalIgnoreCase)) return "coursera.org";
        if (title.Contains(" - Twitch", StringComparison.OrdinalIgnoreCase)) return "twitch.tv";
        if (title.Contains(" - Netflix", StringComparison.OrdinalIgnoreCase)) return "netflix.com";
        return null;
    }

    internal static int GetIdleSeconds()
    {
        var lii = new LastInputInfo { cbSize = (uint)Marshal.SizeOf<LastInputInfo>() };
        if (!GetLastInputInfo(ref lii)) return 0;
        uint elapsedMs = unchecked((uint)Environment.TickCount - lii.dwTime);
        return (int)(elapsedMs / 1000);
    }

    public void Dispose()
    {
        Stop();
        GC.SuppressFinalize(this);
    }
}
