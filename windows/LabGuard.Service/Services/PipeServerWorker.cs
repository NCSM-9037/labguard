using System.Diagnostics;
using System.IO.Pipes;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Text.Json;
using LabGuard.Shared;
using LabGuard.Shared.Models;
using LabGuard.Shared.Scheduling;
using LabGuard.Shared.Security;

namespace LabGuard.Service.Services;

public sealed class PipeServerWorker : BackgroundService
{
    private readonly ILogger<PipeServerWorker> _logger;
    private readonly CloudApiClient _api;
    private readonly LabGuardConfig _config;
    private readonly WindowsPolicyManager _policyManager;
    private readonly WebsiteBlockerManager _websiteBlocker;
    private readonly OfflineTelemetryQueue _offlineQueue;
    private readonly GitHubAutoUpdater _updater;
    private readonly object _sessionLock = new();
    private readonly SemaphoreSlim _heartbeatWakeSignal = new(0, 1);
    private string? _activeSessionId;
    private string? _serverForceLogoutSessionId;
    private string _appliedBlocklistHash = string.Empty;
    private string _appliedSchedulesHash = string.Empty;
    private List<ScheduleRuleDto> _cachedSchedules = [];
    private ScheduleRuleDto? _activeScheduleLock;
    private string _forceLogoutReason = "forced";
    private string? _forcedSuspensionJson;
    private string? _activeScreenWatchId;
    private string? _activeScreenWatchStatus;
    private bool _adminForceShutdownPending;
    private DateTimeOffset _lastKioskIpcUtc = DateTimeOffset.UtcNow;
    private Dictionary<string, DateTimeOffset> _activeGrants = new(StringComparer.OrdinalIgnoreCase);

    private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    private static bool HasVisibleWindowForProcess(int pid)
    {
        bool found = false;
        EnumWindows((hWnd, _) =>
        {
            if (!IsWindowVisible(hWnd)) return true;
            GetWindowThreadProcessId(hWnd, out uint winPid);
            if (winPid == (uint)pid)
            {
                found = true;
                return false;
            }
            return true;
        }, IntPtr.Zero);
        return found;
    }

    public PipeServerWorker(
        ILogger<PipeServerWorker> logger,
        CloudApiClient api,
        LabGuardConfig config,
        WindowsPolicyManager policyManager,
        WebsiteBlockerManager websiteBlocker,
        OfflineTelemetryQueue offlineQueue,
        GitHubAutoUpdater updater)
    {
        _logger = logger;
        _api = api;
        _config = config;
        _policyManager = policyManager;
        _websiteBlocker = websiteBlocker;
        _offlineQueue = offlineQueue;
        _updater = updater;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        _logger.LogInformation("LabGuard.Service started for PC {PcName} (EnforceKioskLock={Enforce})",
            _config.PcName, _config.EnforceKioskLock);

        if (_config.EnforceKioskLock)
        {
            _policyManager.ApplyStudentPolicies(_config.StudentWindowsUsername);
            ApplyCachedBlocklistOnStartup();
        }

        LoadCachedSchedulesOnStartup();
        await RecoverUnclosedLocalSessionAsync(stoppingToken);
        NetworkChange.NetworkAvailabilityChanged += OnNetworkAvailabilityChanged;

        Task pipeLoop = RunPipeLoopAsync(stoppingToken);
        Task heartbeatLoop = RunHeartbeatLoopAsync(stoppingToken);
        Task watchdogLoop = RunWatchdogLoopAsync(stoppingToken);
        Task permissionExpiryLoop = RunPermissionExpiryLoopAsync(stoppingToken);
        Task scheduleLoop = RunScheduleEvaluatorLoopAsync(stoppingToken);
        Task autoUpdateLoop = RunAutoUpdateLoopAsync(stoppingToken);

        await Task.WhenAll(pipeLoop, heartbeatLoop, watchdogLoop, permissionExpiryLoop, scheduleLoop, autoUpdateLoop);
    }

    private async Task RunPipeLoopAsync(CancellationToken ct)
    {
        var pipeSecurity = new PipeSecurity();
        var currentUser = WindowsIdentity.GetCurrent().User;
        if (currentUser is not null)
        {
            pipeSecurity.AddAccessRule(new PipeAccessRule(
                currentUser,
                PipeAccessRights.FullControl,
                AccessControlType.Allow));
        }
        pipeSecurity.AddAccessRule(new PipeAccessRule(
            new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null),
            PipeAccessRights.FullControl,
            AccessControlType.Allow));
        pipeSecurity.AddAccessRule(new PipeAccessRule(
            new SecurityIdentifier(WellKnownSidType.AuthenticatedUserSid, null),
            PipeAccessRights.ReadWrite,
            AccessControlType.Allow));

        while (!ct.IsCancellationRequested)
        {
            NamedPipeServerStream? server = null;
            try
            {
                server = NamedPipeServerStreamAcl.Create(
                    LabGuardConstants.PipeName,
                    PipeDirection.InOut,
                    NamedPipeServerStream.MaxAllowedServerInstances,
                    PipeTransmissionMode.Byte,
                    PipeOptions.Asynchronous,
                    inBufferSize: 4096,
                    outBufferSize: 65536,
                    pipeSecurity);

                await server.WaitForConnectionAsync(ct);
                _ = HandleClientAsync(server, ct);
            }
            catch (OperationCanceledException)
            {
                if (server is not null) await server.DisposeAsync();
                break;
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Pipe accept failed");
                if (server is not null) await server.DisposeAsync();
                await Task.Delay(500, ct);
            }
        }
    }

    private async Task HandleClientAsync(NamedPipeServerStream server, CancellationToken ct)
    {
        await using (server)
        {
            try
            {
                using var reader = new StreamReader(server, Encoding.UTF8, leaveOpen: true);
                await using var writer = new StreamWriter(server, Encoding.UTF8, leaveOpen: true)
                {
                    AutoFlush = true
                };

                string? line = await reader.ReadLineAsync(ct);
                if (string.IsNullOrWhiteSpace(line)) return;

                var req = JsonSerializer.Deserialize<PipeRequest>(line);
                PipeResponse resp = req is null
                    ? new PipeResponse { Success = false, Error = "Invalid IPC request.", ErrorCode = "BAD_REQUEST" }
                    : await DispatchAsync(req, ct);

                await writer.WriteLineAsync(JsonSerializer.Serialize(resp));
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Pipe client handling error");
            }
        }
    }

    private async Task<PipeResponse> DispatchAsync(PipeRequest req, CancellationToken ct)
    {
        lock (_sessionLock)
        {
            _lastKioskIpcUtc = DateTimeOffset.UtcNow;
        }
        switch (req.Action)
        {
            case "bootstrap":
                return await _api.GetBootstrapAsync(ct);

            case "set_password":
            {
                if (TryGetUpdateLockRejection(out var updResp)) return updResp;
                if (TryGetScheduleLockRejection(out var lockResp)) return lockResp;
                lock (_sessionLock)
                {
                    if (!string.IsNullOrEmpty(_activeSessionId))
                    {
                        return new PipeResponse { Success = false, Error = "Already signed in on this computer.", ErrorCode = "ALREADY_SIGNED_IN" };
                    }
                }
                var res = await _api.SetPasswordAsync(req.StudentId ?? "", req.Password ?? "", ct);
                UpdateSessionIfSuccess(res);
                return res;
            }

            case "login":
            {
                if (TryGetUpdateLockRejection(out var updResp)) return updResp;
                if (TryGetScheduleLockRejection(out var lockResp)) return lockResp;
                lock (_sessionLock)
                {
                    if (!string.IsNullOrEmpty(_activeSessionId))
                    {
                        return new PipeResponse { Success = false, Error = "Already signed in on this computer.", ErrorCode = "ALREADY_SIGNED_IN" };
                    }
                }
                var res = await _api.LoginAsync(req.StudentId ?? "", req.Password ?? "", ct);
                UpdateSessionIfSuccess(res);
                return res;
            }

            case "logout":
            {
                string? sid;
                lock (_sessionLock) { sid = req.SessionId ?? _activeSessionId; }
                ClearAllTemporaryPermissions();
                if (string.IsNullOrEmpty(sid))
                {
                    return new PipeResponse { Success = true };
                }
                string reason = req.Reason ?? "normal";
                var res = await _api.LogoutAsync(sid, reason, ct);
                if (!res.Success && res.ErrorCode == "OFFLINE")
                {
                    _offlineQueue.EnqueueLogout(sid, reason);
                    res = new PipeResponse { Success = true };
                }
                lock (_sessionLock)
                {
                    _activeSessionId = null;
                    _serverForceLogoutSessionId = null;
                    _forceLogoutReason = "forced";
                }
                _offlineQueue.ClearActiveSession();
                return res;
            }

            case "request_permission":
            {
                string? sid;
                lock (_sessionLock) { sid = req.SessionId ?? _activeSessionId; }
                if (string.IsNullOrEmpty(sid))
                {
                    return new PipeResponse { Success = false, Error = "No active student session.", ErrorCode = "NO_SESSION" };
                }
                return await _api.RequestPermissionAsync(sid, req.ResourceType ?? "", req.Reason ?? "", ct);
            }

            case "get_permissions":
            {
                string? sid;
                lock (_sessionLock) { sid = req.SessionId ?? _activeSessionId; }
                if (string.IsNullOrEmpty(sid))
                {
                    return new PipeResponse { Success = false, Error = "No active student session.", ErrorCode = "NO_SESSION" };
                }
                var res = await _api.GetPermissionStatusAsync(sid, ct);
                if (res.Success && res.Data is not null &&
                    res.Data.Value.TryGetProperty("active_grants", out var grantsEl))
                {
                    SyncActiveGrantsFromJson(grantsEl);
                }
                return res;
            }

            case "telemetry":
            {
                if (string.IsNullOrWhiteSpace(req.TelemetryJson))
                {
                    return new PipeResponse { Success = false, Error = "Empty telemetry.", ErrorCode = "BAD_REQUEST" };
                }

                var res = await _api.SendTelemetryJsonAsync(req.TelemetryJson, ct);
                if (!res.Success && res.ErrorCode == "OFFLINE")
                {
                    _offlineQueue.Enqueue(req.TelemetryJson);
                    return new PipeResponse { Success = true };
                }

                if (res.Success && res.Data is not null &&
                    res.Data.Value.TryGetProperty("force_logout", out var fl) &&
                    fl.GetBoolean())
                {
                    RecordRemoteForceLogout(req.SessionId ?? _activeSessionId, res.Data.Value);
                    ClearAllTemporaryPermissions();
                }
                return res;
            }

            case "ai_inspect":
            {
                if (string.IsNullOrWhiteSpace(req.PayloadJson))
                {
                    return new PipeResponse { Success = false, Error = "Empty AI inspect payload.", ErrorCode = "BAD_REQUEST" };
                }
                return await _api.SendAiInspectJsonAsync(req.PayloadJson, ct);
            }

            case "get_session_state":
            {
                string? sid;
                string? serverForceSid;
                ScheduleRuleDto? activeLock;
                string logoutReason;
                string? forcedSuspensionJson;
                string? watchId;
                string? watchStatus;
                bool adminForceShutdown;
                lock (_sessionLock)
                {
                    sid = _activeSessionId;
                    serverForceSid = _serverForceLogoutSessionId;
                    activeLock = _activeScheduleLock;
                    logoutReason = _forceLogoutReason;
                    forcedSuspensionJson = _forcedSuspensionJson;
                    watchId = _activeScreenWatchId;
                    watchStatus = _activeScreenWatchStatus;
                    adminForceShutdown = _adminForceShutdownPending;
                }

                // If service restarted mid-session or lost in-memory state while Kiosk still holds a session ID,
                // verify with the server rather than immediately kicking the student out as a false forced logout.
                if (string.IsNullOrEmpty(sid) && !string.IsNullOrEmpty(req.SessionId) && serverForceSid != req.SessionId)
                {
                    var verify = await _api.HeartbeatAsync(req.SessionId, ct);
                    if (verify.Success && verify.Data is not null)
                    {
                        bool remoteForced = verify.Data.Value.TryGetProperty("force_logout", out var vfl) && vfl.GetBoolean();
                        if (remoteForced)
                        {
                            RecordRemoteForceLogout(req.SessionId, verify.Data.Value);
                            lock (_sessionLock)
                            {
                                serverForceSid = _serverForceLogoutSessionId;
                                logoutReason = _forceLogoutReason;
                                forcedSuspensionJson = _forcedSuspensionJson;
                            }
                        }
                        else
                        {
                            lock (_sessionLock)
                            {
                                _activeSessionId = req.SessionId;
                                sid = req.SessionId;
                                _offlineQueue.SetActiveSession(req.SessionId);
                            }
                        }
                    }
                }

                bool confirmedForceLogout = RuntimePathResolver.ShouldForceLogoutFromSessionState(
                    req.SessionId,
                    serverForceSid);

                JsonElement? forcedSuspension = null;
                if (!string.IsNullOrEmpty(forcedSuspensionJson))
                {
                    try { forcedSuspension = JsonSerializer.Deserialize<JsonElement>(forcedSuspensionJson); }
                    catch { /* ignore malformed cached suspension json */ }
                }

                var activeUpdate = _updater.GetCurrentUpdate();
                var doc = JsonSerializer.SerializeToElement(new
                {
                    active_session_id = sid,
                    force_shutdown = adminForceShutdown,
                    force_logout = confirmedForceLogout,
                    force_logout_reason = logoutReason,
                    forced_suspension = forcedSuspension,
                    active_schedule_lock = activeLock is null
                        ? null
                        : new
                        {
                            id = activeLock.Id,
                            title = activeLock.Title,
                            start_time = activeLock.StartTime,
                            end_time = activeLock.EndTime,
                        },
                    active_screen_watch = string.IsNullOrEmpty(watchId)
                        ? null
                        : new
                        {
                            id = watchId,
                            status = watchStatus ?? "pending",
                        },
                    active_update = activeUpdate is null
                        ? null
                        : new
                        {
                            required = activeUpdate.Required,
                            current_version = activeUpdate.CurrentVersion,
                            target_version = activeUpdate.TargetVersion,
                            status = activeUpdate.Status,
                            message = activeUpdate.Message,
                            error = activeUpdate.Error,
                        },
                });
                return new PipeResponse { Success = true, Data = doc };
            }

            case "get_screen_signal":
            {
                if (string.IsNullOrWhiteSpace(req.ViewId))
                {
                    return new PipeResponse { Success = false, Error = "Missing viewId.", ErrorCode = "BAD_REQUEST" };
                }
                var res = await _api.GetScreenSignalAsync(req.ViewId, ct);
                if (res.Success && res.Data is not null &&
                    res.Data.Value.TryGetProperty("session", out var sessEl) &&
                    sessEl.TryGetProperty("status", out var stEl) &&
                    stEl.GetString() == "closed")
                {
                    lock (_sessionLock)
                    {
                        if (_activeScreenWatchId == req.ViewId)
                        {
                            _activeScreenWatchId = null;
                            _activeScreenWatchStatus = null;
                        }
                    }
                }
                return res;
            }

            case "post_screen_signal":
            {
                if (string.IsNullOrWhiteSpace(req.ViewId))
                {
                    return new PipeResponse { Success = false, Error = "Missing viewId.", ErrorCode = "BAD_REQUEST" };
                }
                return await _api.PostScreenSignalJsonAsync(req.ViewId, req.PayloadJson ?? "{}", ct);
            }

            case "force_shutdown_self":
            {
                _ = Task.Run(() => ExecuteAdminForceShutdownAsync(CancellationToken.None));
                return new PipeResponse { Success = true };
            }

            case "get_config":
            {
                var doc = JsonSerializer.SerializeToElement(new
                {
                    pc_name = _config.PcName,
                    enforce_kiosk_lock = _config.EnforceKioskLock,
                    idle_logout_minutes = _config.IdleLogoutMinutes,
                });
                return new PipeResponse { Success = true, Data = doc };
            }

            default:
                return new PipeResponse
                {
                    Success = false,
                    Error = $"Unknown IPC action: {req.Action}",
                    ErrorCode = "UNKNOWN_ACTION",
                };
        }
    }

    private void UpdateSessionIfSuccess(PipeResponse res)
    {
        if (!res.Success || res.Data is null) return;
        if (res.Data.Value.TryGetProperty("session_id", out var prop))
        {
            string? sid = prop.GetString();
            lock (_sessionLock)
            {
                _activeSessionId = sid;
                _serverForceLogoutSessionId = null;
                _forceLogoutReason = "forced";
                _forcedSuspensionJson = null;
            }
            if (!string.IsNullOrEmpty(sid))
            {
                _offlineQueue.SetActiveSession(sid);
            }
            try { _heartbeatWakeSignal.Release(); } catch (SemaphoreFullException) { }
        }
    }

    private async Task ExecuteAdminForceShutdownAsync(CancellationToken ct)
    {
        string? sidToClose = null;
        lock (_sessionLock)
        {
            if (_adminForceShutdownPending) return;
            _adminForceShutdownPending = true;
            if (!string.IsNullOrEmpty(_activeSessionId))
            {
                sidToClose = _activeSessionId;
                _serverForceLogoutSessionId = sidToClose;
                _activeSessionId = null;
                _forceLogoutReason = "shutdown";
            }
            _activeScreenWatchId = null;
            _activeScreenWatchStatus = null;
        }

        _logger.LogWarning("Admin force shutdown command received; shutting down immediately without cancel option.");
        ClearAllTemporaryPermissions();

        if (!string.IsNullOrEmpty(sidToClose))
        {
            try
            {
                var logoutRes = await _api.LogoutAsync(sidToClose, "shutdown", ct);
                if (!logoutRes.Success && logoutRes.ErrorCode == "OFFLINE")
                {
                    _offlineQueue.EnqueueLogout(sidToClose, "shutdown");
                }
            }
            catch
            {
                // Never delay admin force shutdown on transient logout failure
            }
            _offlineQueue.ClearActiveSession();
        }

        // Brief grace window so Kiosk releases ShutdownBlockReasonDestroy if polling, then force immediate OS power-off
        try { await Task.Delay(500, ct); } catch { }

        try
        {
            string shutdownExe = Path.Combine(Environment.SystemDirectory, "shutdown.exe");
            Process.Start(new ProcessStartInfo(shutdownExe, "/s /f /t 0")
            {
                CreateNoWindow = true,
                UseShellExecute = false,
                WindowStyle = ProcessWindowStyle.Hidden,
            });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to invoke shutdown.exe /s /f /t 0");
        }
    }

    private void RecordRemoteForceLogout(string? sessionId, JsonElement data)
    {
        string reason = data.TryGetProperty("logout_reason", out var lr) &&
                        !string.IsNullOrWhiteSpace(lr.GetString())
            ? lr.GetString()!
            : "forced";

        string? suspJson = data.TryGetProperty("suspension", out var suspEl) &&
                           suspEl.ValueKind == JsonValueKind.Object
            ? suspEl.GetRawText()
            : null;

        lock (_sessionLock)
        {
            _serverForceLogoutSessionId = sessionId ?? _activeSessionId;
            _activeSessionId = null;
            _forceLogoutReason = reason;
            _forcedSuspensionJson = suspJson;
            _activeScreenWatchId = null;
            _activeScreenWatchStatus = null;
        }
    }

    private async Task RecoverUnclosedLocalSessionAsync(CancellationToken ct)
    {
        string? staleSid = _offlineQueue.GetActiveSession();
        if (string.IsNullOrEmpty(staleSid)) return;

        var res = await _api.RecoverSessionAsync(staleSid, ct);
        if (res.Success)
        {
            _offlineQueue.ClearActiveSession();
            _logger.LogInformation("Recovered unclosed local session {Sid} as unexpected_shutdown.", staleSid);
        }
    }

    private async Task RunHeartbeatLoopAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try
            {
                string? sid;
                lock (_sessionLock) { sid = _activeSessionId; }
                var res = await _api.HeartbeatAsync(sid, ct);
                if (res.Success && res.Data is not null)
                {
                    if (res.Data.Value.TryGetProperty("force_shutdown", out var fsdProp) && fsdProp.GetBoolean())
                    {
                        await ExecuteAdminForceShutdownAsync(ct);
                        return;
                    }

                    if (res.Data.Value.TryGetProperty("force_logout", out var fl) && fl.GetBoolean())
                    {
                        RecordRemoteForceLogout(sid, res.Data.Value);
                        ClearAllTemporaryPermissions();
                    }
                    else if (res.Data.Value.TryGetProperty("active_permissions", out var permsEl))
                    {
                        SyncActiveGrantsFromJson(permsEl);
                    }

                    if (res.Data.Value.TryGetProperty("blocklist_hash", out var bhProp))
                    {
                        string? remoteHash = bhProp.GetString();
                        if (!string.IsNullOrEmpty(remoteHash) && remoteHash != _appliedBlocklistHash)
                        {
                            await SyncWebsitesBlocklistAsync(ct);
                        }
                    }

                    if (res.Data.Value.TryGetProperty("schedules_hash", out var shProp))
                    {
                        string? remoteSchedHash = shProp.GetString();
                        if (!string.IsNullOrEmpty(remoteSchedHash) && remoteSchedHash != _appliedSchedulesHash)
                        {
                            await SyncSchedulesAsync(ct);
                        }
                    }

                    if (res.Data.Value.TryGetProperty("active_screen_watch", out var swProp))
                    {
                        lock (_sessionLock)
                        {
                            if (swProp.ValueKind == JsonValueKind.Object)
                            {
                                _activeScreenWatchId = swProp.TryGetProperty("id", out var idEl) ? idEl.GetString() : null;
                                _activeScreenWatchStatus = swProp.TryGetProperty("status", out var stEl) ? stEl.GetString() : null;
                            }
                            else
                            {
                                _activeScreenWatchId = null;
                                _activeScreenWatchStatus = null;
                            }
                        }
                    }

                    await FlushOfflineQueueAsync(ct);
                }
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                _logger.LogDebug(ex, "Heartbeat skipped");
            }

            // Lighten Supabase Egress/Log Ingestion: 45s idle, 20s active, 3s only during live screen watch
            bool hasSession;
            bool hasScreenWatch;
            lock (_sessionLock)
            {
                hasSession = !string.IsNullOrEmpty(_activeSessionId);
                hasScreenWatch = !string.IsNullOrEmpty(_activeScreenWatchId);
            }
            int delaySec = hasScreenWatch ? 3 : hasSession ? 20 : 45;
            try
            {
                await _heartbeatWakeSignal.WaitAsync(TimeSpan.FromSeconds(delaySec), ct);
            }
            catch (OperationCanceledException)
            {
                break;
            }
        }
    }

    private void OnNetworkAvailabilityChanged(object? sender, NetworkAvailabilityEventArgs e)
    {
        if (e.IsAvailable)
        {
            try { _heartbeatWakeSignal.Release(); } catch (SemaphoreFullException) { }
        }
    }

    private void ApplyCachedBlocklistOnStartup()
    {
        var cached = _offlineQueue.GetBlocklistCache();
        if (cached is null) return;

        try
        {
            var rules = JsonSerializer.Deserialize<List<BlockedWebsiteRuleDto>>(cached.Value.RulesJson) ?? [];
            _websiteBlocker.ApplyBlocklist(rules);
            _appliedBlocklistHash = cached.Value.RulesHash;
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Could not load cached blocklist.");
        }
    }

    private async Task SyncWebsitesBlocklistAsync(CancellationToken ct)
    {
        var res = await _api.GetWebsitesBlocklistAsync(ct);
        if (!res.Success || res.Data is null) return;

        var payload = JsonSerializer.Deserialize<BlocklistSyncResponseDto>(res.Data.Value.GetRawText());
        if (payload is null) return;

        _offlineQueue.SaveBlocklistCache(payload.RulesHash, JsonSerializer.Serialize(payload.Rules));
        _appliedBlocklistHash = payload.RulesHash;

        if (_config.EnforceKioskLock)
        {
            _websiteBlocker.ApplyBlocklist(payload.Rules);
        }
    }

    private async Task FlushOfflineQueueAsync(CancellationToken ct)
    {
        var queuedLogouts = _offlineQueue.PeekLogouts(10);
        foreach (var (id, sessionId, reason) in queuedLogouts)
        {
            var res = await _api.LogoutAsync(sessionId, reason, ct);
            if (!res.Success && res.ErrorCode == "OFFLINE")
            {
                break;
            }
            _offlineQueue.RemoveLogout(id);
        }

        var queued = _offlineQueue.PeekBatch(10);
        foreach (var (id, json) in queued)
        {
            var res = await _api.SendTelemetryJsonAsync(json, ct);
            if (!res.Success && res.ErrorCode == "OFFLINE")
            {
                break;
            }
            _offlineQueue.Remove(id);
        }
    }

    private bool TryGetUpdateLockRejection(out PipeResponse rejection)
    {
        var upd = _updater.GetCurrentUpdate();
        if (upd is null || !upd.Required)
        {
            rejection = new PipeResponse { Success = true };
            return false;
        }

        rejection = new PipeResponse
        {
            Success = false,
            Error = $"System update ({upd.TargetVersion}) is required before using this PC.",
            ErrorCode = "UPDATE_REQUIRED",
        };
        return true;
    }

    private async Task RunAutoUpdateLoopAsync(CancellationToken ct)
    {
        if (!_updater.IsEnabled) return;
        await Task.Delay(TimeSpan.FromSeconds(5), ct);

        while (!ct.IsCancellationRequested)
        {
            bool updateRequired = await _updater.CheckAndApplyUpdateAsync(ct, async () =>
            {
                await ForceLogoutActiveSessionForUpdateAsync(ct);
            });
            if (updateRequired)
            {
                await ForceLogoutActiveSessionForUpdateAsync(ct);
                await Task.Delay(TimeSpan.FromSeconds(20), ct);
            }
            else
            {
                int mins = Math.Max(1, _config.UpdateCheckIntervalMinutes);
                await Task.Delay(TimeSpan.FromMinutes(mins), ct);
            }
        }
    }

    private async Task ForceLogoutActiveSessionForUpdateAsync(CancellationToken ct)
    {
        string? sidToLogout = null;
        lock (_sessionLock)
        {
            if (!string.IsNullOrEmpty(_activeSessionId))
            {
                sidToLogout = _activeSessionId;
                _serverForceLogoutSessionId = sidToLogout;
                _activeSessionId = null;
                _forceLogoutReason = "shutdown";
            }
        }
        if (!string.IsNullOrEmpty(sidToLogout))
        {
            ClearAllTemporaryPermissions();
            var res = await _api.LogoutAsync(sidToLogout, "shutdown", ct);
            if (!res.Success && res.ErrorCode == "OFFLINE")
            {
                _offlineQueue.EnqueueLogout(sidToLogout, "shutdown");
            }
            _offlineQueue.ClearActiveSession();
        }
    }

    private bool TryGetScheduleLockRejection(out PipeResponse rejection)
    {
        ScheduleRuleDto? activeLock;
        lock (_sessionLock) { activeLock = _activeScheduleLock; }

        if (activeLock is null)
        {
            rejection = new PipeResponse { Success = true };
            return false;
        }

        rejection = new PipeResponse
        {
            Success = false,
            Error = $"Computer is locked by schedule \"{activeLock.Title}\" ({activeLock.StartTime} - {activeLock.EndTime}).",
            ErrorCode = "SCHEDULE_LOCKED",
        };
        return true;
    }

    private void LoadCachedSchedulesOnStartup()
    {
        var cached = _offlineQueue.GetSchedulesCache();
        if (cached is null) return;

        try
        {
            var rules = JsonSerializer.Deserialize<List<ScheduleRuleDto>>(cached.Value.SchedulesJson) ?? [];
            var active = ScheduleEvaluator.GetActiveLock(rules, DateTime.Now);
            lock (_sessionLock)
            {
                _cachedSchedules = rules;
                _appliedSchedulesHash = cached.Value.SchedulesHash;
                _activeScheduleLock = active;
            }
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Could not load cached schedules.");
        }
    }

    private async Task SyncSchedulesAsync(CancellationToken ct)
    {
        var res = await _api.GetSchedulesAsync(ct);
        if (!res.Success || res.Data is null) return;

        var payload = JsonSerializer.Deserialize<SchedulesSyncResponseDto>(res.Data.Value.GetRawText());
        if (payload is null) return;

        _offlineQueue.SaveSchedulesCache(payload.SchedulesHash, JsonSerializer.Serialize(payload.Schedules));
        var active = ScheduleEvaluator.GetActiveLock(payload.Schedules, DateTime.Now);

        lock (_sessionLock)
        {
            _cachedSchedules = payload.Schedules;
            _appliedSchedulesHash = payload.SchedulesHash;
            _activeScheduleLock = active;
        }
    }

    private async Task RunScheduleEvaluatorLoopAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try
            {
                List<ScheduleRuleDto> rulesSnapshot;
                lock (_sessionLock) { rulesSnapshot = _cachedSchedules; }

                var activeLock = ScheduleEvaluator.GetActiveLock(rulesSnapshot, DateTime.Now);
                string? sidToLogout = null;

                lock (_sessionLock)
                {
                    _activeScheduleLock = activeLock;
                    if (activeLock is not null && !string.IsNullOrEmpty(_activeSessionId))
                    {
                        sidToLogout = _activeSessionId;
                        _serverForceLogoutSessionId = sidToLogout;
                        _activeSessionId = null;
                        _forceLogoutReason = "schedule";
                    }
                }

                if (!string.IsNullOrEmpty(sidToLogout))
                {
                    ClearAllTemporaryPermissions();
                    var res = await _api.LogoutAsync(sidToLogout, "schedule", ct);
                    if (!res.Success && res.ErrorCode == "OFFLINE")
                    {
                        _offlineQueue.EnqueueLogout(sidToLogout, "schedule");
                    }
                    _offlineQueue.ClearActiveSession();
                    _logger.LogInformation("Session {Sid} logged out by schedule lock '{Title}'.", sidToLogout, activeLock!.Title);
                }
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                _logger.LogDebug(ex, "Schedule evaluator cycle skipped");
            }

            await Task.Delay(TimeSpan.FromSeconds(5), ct);
        }
    }

    private async Task RunPermissionExpiryLoopAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            List<string> expired = [];
            HashSet<string>? remaining = null;

            lock (_sessionLock)
            {
                if (_activeGrants.Count > 0)
                {
                    var now = DateTimeOffset.UtcNow;
                    foreach (var kv in _activeGrants)
                    {
                        if (kv.Value <= now)
                        {
                            expired.Add(kv.Key);
                        }
                    }

                    if (expired.Count > 0)
                    {
                        foreach (string key in expired)
                        {
                            _activeGrants.Remove(key);
                        }
                        remaining = new HashSet<string>(_activeGrants.Keys, StringComparer.OrdinalIgnoreCase);
                    }
                }
            }

            if (expired.Count > 0 && _config.EnforceKioskLock)
            {
                _policyManager.ApplyStudentPolicies(_config.StudentWindowsUsername, remaining);
                _policyManager.TerminateExpiredTools(expired);
            }

            await Task.Delay(TimeSpan.FromSeconds(2), ct);
        }
    }

    private void SyncActiveGrantsFromJson(JsonElement grantsEl)
    {
        if (grantsEl.ValueKind != JsonValueKind.Array) return;

        var nextGrants = new Dictionary<string, DateTimeOffset>(StringComparer.OrdinalIgnoreCase);
        foreach (var item in grantsEl.EnumerateArray())
        {
            string? res = item.TryGetProperty("resource_type", out var rProp) ? rProp.GetString() : null;
            string? expStr = item.TryGetProperty("expires_at", out var eProp) ? eProp.GetString() : null;
            if (!string.IsNullOrEmpty(res) && DateTimeOffset.TryParse(expStr, out var exp))
            {
                nextGrants[res] = exp;
            }
        }

        List<string> removed = [];
        bool changed = false;

        lock (_sessionLock)
        {
            foreach (var oldKey in _activeGrants.Keys)
            {
                if (!nextGrants.ContainsKey(oldKey))
                {
                    removed.Add(oldKey);
                    changed = true;
                }
            }
            if (nextGrants.Count != _activeGrants.Count)
            {
                changed = true;
            }
            else
            {
                foreach (var kv in nextGrants)
                {
                    if (!_activeGrants.TryGetValue(kv.Key, out var oldExp) || oldExp != kv.Value)
                    {
                        changed = true;
                        break;
                    }
                }
            }

            if (changed)
            {
                _activeGrants = nextGrants;
            }
        }

        if (changed && _config.EnforceKioskLock)
        {
            var allowed = new HashSet<string>(nextGrants.Keys, StringComparer.OrdinalIgnoreCase);
            _policyManager.ApplyStudentPolicies(_config.StudentWindowsUsername, allowed);
            if (removed.Count > 0)
            {
                _policyManager.TerminateExpiredTools(removed);
            }
        }
    }

    private void ClearAllTemporaryPermissions()
    {
        List<string> hadGrants;
        lock (_sessionLock)
        {
            hadGrants = [.. _activeGrants.Keys];
            _activeGrants.Clear();
        }

        if (hadGrants.Count > 0 && _config.EnforceKioskLock)
        {
            _policyManager.ApplyStudentPolicies(_config.StudentWindowsUsername);
            _policyManager.TerminateExpiredTools(hadGrants);
        }
    }

    private async Task RunWatchdogLoopAsync(CancellationToken ct)
    {
        int currentSessionId;
        using (var self = Process.GetCurrentProcess())
        {
            currentSessionId = self.SessionId;
        }
        DateTimeOffset? headlessSinceUtc = null;

        while (!ct.IsCancellationRequested)
        {
            try
            {
                if (_config.EnforceKioskLock)
                {
                    bool locked;
                    HashSet<string>? allowedSnapshot = null;
                    lock (_sessionLock)
                    {
                        locked = string.IsNullOrEmpty(_activeSessionId);
                        if (!locked && _activeGrants.Count > 0)
                        {
                            allowedSnapshot = new HashSet<string>(_activeGrants.Keys, StringComparer.OrdinalIgnoreCase);
                        }
                    }

                    var currentUpd = _updater.GetCurrentUpdate();
                    bool updating = currentUpd?.Required == true &&
                        !string.Equals(currentUpd.Status, "failed", StringComparison.OrdinalIgnoreCase);

                    // Only launch Kiosk from interactive User-Mode sessions; Session 0 Windows Services
                    // must never spawn an invisible Session-0 Kiosk process.
                    if (locked && !updating && currentSessionId > 0)
                    {
                        var sameSessionKiosks = new List<Process>();
                        foreach (var proc in Process.GetProcessesByName("LabGuard.Kiosk"))
                        {
                            try
                            {
                                if (proc.SessionId == currentSessionId)
                                {
                                    sameSessionKiosks.Add(proc);
                                }
                                else
                                {
                                    proc.Dispose();
                                }
                            }
                            catch
                            {
                                proc.Dispose();
                            }
                        }

                        try
                        {
                            DateTimeOffset lastIpc;
                            lock (_sessionLock) { lastIpc = _lastKioskIpcUtc; }

                            bool hasVisibleWindow = sameSessionKiosks.Any(p =>
                            {
                                try
                                {
                                    return p.MainWindowHandle != IntPtr.Zero || HasVisibleWindowForProcess(p.Id);
                                }
                                catch { return false; }
                            });
                            bool ipcAlive = (DateTimeOffset.UtcNow - lastIpc).TotalSeconds < 20;

                            if (sameSessionKiosks.Count == 0)
                            {
                                headlessSinceUtc = null;
                                LaunchKioskInCurrentSession();
                            }
                            else if (hasVisibleWindow || ipcAlive)
                            {
                                headlessSinceUtc = null;
                            }
                            else
                            {
                                headlessSinceUtc ??= DateTimeOffset.UtcNow;
                                if ((DateTimeOffset.UtcNow - headlessSinceUtc.Value).TotalSeconds >= 25)
                                {
                                    _logger.LogWarning("Detected unresponsive windowless LabGuard.Kiosk process in session {Sid}; restarting.", currentSessionId);
                                    foreach (var stuck in sameSessionKiosks)
                                    {
                                        try { stuck.Kill(entireProcessTree: true); } catch { }
                                    }
                                    headlessSinceUtc = null;
                                    LaunchKioskInCurrentSession();
                                }
                            }
                        }
                        finally
                        {
                            foreach (var p in sameSessionKiosks)
                            {
                                p.Dispose();
                            }
                        }
                    }
                    else
                    {
                        headlessSinceUtc = null;
                    }

                    // Continuously close restricted tools (Task Manager, Settings, CMD, etc.) immediately at startup.
                    if (!updating)
                    {
                        _policyManager.EnforceBlockedProcesses(allowedSnapshot);
                    }
                }
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                _logger.LogWarning(ex, "Watchdog loop iteration failed; continuing enforcement.");
            }

            await Task.Delay(500, ct);
        }
    }

    private void LaunchKioskInCurrentSession()
    {
        string kioskExe = Path.Combine(AppContext.BaseDirectory, "LabGuard.Kiosk.exe");
        if (!File.Exists(kioskExe)) return;

        try
        {
            Process.Start(new ProcessStartInfo(kioskExe)
            {
                WorkingDirectory = AppContext.BaseDirectory,
                UseShellExecute = true,
            });
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Watchdog could not launch LabGuard.Kiosk");
        }
    }

    public override async Task StopAsync(CancellationToken cancellationToken)
    {
        NetworkChange.NetworkAvailabilityChanged -= OnNetworkAvailabilityChanged;
        ClearAllTemporaryPermissions();
        string? sid;
        lock (_sessionLock) { sid = _activeSessionId; }
        if (!string.IsNullOrEmpty(sid))
        {
            await _api.LogoutAsync(sid, "shutdown", cancellationToken);
            _offlineQueue.ClearActiveSession();
        }
        await base.StopAsync(cancellationToken);
    }
}
