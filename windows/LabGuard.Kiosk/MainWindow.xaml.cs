using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Windows;
using System.Windows.Forms;
using System.Windows.Input;
using System.Windows.Interop;
using LabGuard.Kiosk.Services;
using LabGuard.Shared;
using LabGuard.Shared.Models;
using LabGuard.Shared.Security;
using Microsoft.Web.WebView2.Core;

namespace LabGuard.Kiosk;

public partial class MainWindow : Window
{
    private readonly PipeClient _pipe = new();
    private readonly KioskKeyboardGuard _keyboardGuard = new();
    private readonly SecondaryMonitorCover _monitorCover = new();
    private readonly ActivitySampler _activitySampler;
    private NotifyIcon? _trayIcon;
    private PermissionRequestWindow? _permissionWindow;
    private System.Windows.Threading.DispatcherTimer? _usbWatchTimer;
    private System.Windows.Threading.DispatcherTimer? _scheduleWatchTimer;
    private System.Windows.Threading.DispatcherTimer? _lockCountdownTimer;
    private HashSet<string> _knownRemovableDrives = [];
    private bool _enforceKioskLock;
    private bool _configSynced;
    private DateTimeOffset _lastServiceRestartAttempt = DateTimeOffset.MinValue;
    private int _idleLogoutMinutes = 15;
    private const int LockedIdleShutdownSeconds = 60;
    private DateTimeOffset _lockedSinceUtc = DateTimeOffset.UtcNow;
    private DateTimeOffset _lastIdleShutdownAttemptUtc = DateTimeOffset.MinValue;
    private bool _isUpdateInProgress;
    private bool _allowClose;
    private bool _isLoggingOut;
    private string? _activeSessionId;
    private string _activeStudentName = string.Empty;
    private string? _activeScreenWatchId;
    private CancellationTokenSource? _screenStreamCts;
    private const int WmQueryEndSession = 0x0011;
    private const int WmEndSession = 0x0016;
    private const int SwRestore = 9;
    private const uint SwpNoSize = 0x0001;
    private const uint SwpNoMove = 0x0002;
    private const uint SwpNoActivate = 0x0010;
    private const uint SwpShowWindow = 0x0040;
    private static readonly IntPtr HwndTopMost = new(-1);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool ShutdownBlockReasonCreate(IntPtr hWnd, string pwszReason);

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool ShutdownBlockReasonDestroy(IntPtr hWnd);

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool BringWindowToTop(IntPtr hWnd);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsChild(IntPtr hWndParent, IntPtr hWnd);

    private HwndSource? _hwndSource;
    private bool _isReassertingFocus;
    private volatile bool _streamWebRtcConnected;
    private volatile bool _streamFallbackMode;

    public MainWindow()
    {
        InitializeComponent();
        _activitySampler = new ActivitySampler(_pipe);
        _activitySampler.ForceOrIdleLogoutTriggered += reason =>
        {
            Dispatcher.InvokeAsync(() => LogoutAndLockAsync(reason));
        };
        Microsoft.Win32.SystemEvents.SessionEnding += SystemEvents_SessionEnding;
        Deactivated += MainWindow_Deactivated;
        Loaded += MainWindow_Loaded;
    }

    private void MainWindow_Deactivated(object? sender, EventArgs e)
    {
        if (!_enforceKioskLock || _allowClose || !string.IsNullOrEmpty(_activeSessionId) || IsUpdateLockActive())
        {
            return;
        }
        if (_isReassertingFocus) return;
        _isReassertingFocus = true;
        Dispatcher.InvokeAsync(() =>
        {
            try
            {
                if (_enforceKioskLock && !_allowClose && string.IsNullOrEmpty(_activeSessionId) && !IsUpdateLockActive())
                {
                    ForceBringToFront();
                    _keyboardGuard.Enable();
                }
            }
            finally
            {
                _isReassertingFocus = false;
            }
        });
    }

    private void ForceBringToFront()
    {
        try
        {
            if (!IsVisible) Show();
            if (WindowState == WindowState.Minimized)
            {
                IntPtr minHandle = new WindowInteropHelper(this).Handle;
                if (minHandle != IntPtr.Zero) ShowWindow(minHandle, SwRestore);
            }
            if (WindowStyle != WindowStyle.None) WindowStyle = WindowStyle.None;
            if (ResizeMode != ResizeMode.NoResize) ResizeMode = ResizeMode.NoResize;
            if (WindowState != WindowState.Maximized) WindowState = WindowState.Maximized;
            Topmost = true;
            ShowInTaskbar = false;

            IntPtr handle = new WindowInteropHelper(this).Handle;
            if (handle != IntPtr.Zero)
            {
                IntPtr fgHwnd = GetForegroundWindow();
                bool ownedBySelf = fgHwnd != IntPtr.Zero && (fgHwnd == handle || IsChild(handle, fgHwnd));

                if (ownedBySelf)
                {
                    SetWindowPos(handle, HwndTopMost, 0, 0, 0, 0, SwpNoMove | SwpNoSize | SwpNoActivate | SwpShowWindow);
                }
                else
                {
                    SetWindowPos(handle, HwndTopMost, 0, 0, 0, 0, SwpNoMove | SwpNoSize | SwpShowWindow);
                    BringWindowToTop(handle);
                    SetForegroundWindow(handle);
                    Activate();
                }
            }
            else
            {
                Activate();
            }
        }
        catch
        {
            // Keep UI responsive during transient window state transitions
        }
    }

    protected override void OnSourceInitialized(EventArgs e)
    {
        base.OnSourceInitialized(e);
        IntPtr handle = new WindowInteropHelper(this).Handle;
        if (handle != IntPtr.Zero)
        {
            _hwndSource = HwndSource.FromHwnd(handle);
            _hwndSource?.AddHook(WndProcHook);
        }
        UpdateShutdownBlockReason();
    }

    private IntPtr WndProcHook(IntPtr hwnd, int msg, IntPtr wParam, IntPtr lParam, ref bool handled)
    {
        bool lockedAtLogin = _enforceKioskLock && !_allowClose && string.IsNullOrEmpty(_activeSessionId);

        if (msg == WmQueryEndSession && lockedAtLogin)
        {
            UpdateShutdownBlockReason();
            ForceBringToFront();
            _keyboardGuard.Enable();
            handled = true;
            return IntPtr.Zero;
        }

        if (msg == WmEndSession && wParam == IntPtr.Zero)
        {
            // Shutdown was cancelled by the user: immediately re-assert lock and revive Service if Windows stopped it.
            Dispatcher.InvokeAsync(() =>
            {
                if (_enforceKioskLock && !_allowClose && string.IsNullOrEmpty(_activeSessionId))
                {
                    UpdateShutdownBlockReason();
                    ForceBringToFront();
                    _keyboardGuard.Enable();
                }
                EnsureServiceRunningIfNotUpdating();
            });
        }

        return IntPtr.Zero;
    }

    private void UpdateShutdownBlockReason()
    {
        IntPtr handle = new WindowInteropHelper(this).Handle;
        if (handle == IntPtr.Zero) return;

        try
        {
            if (_enforceKioskLock && !_allowClose && string.IsNullOrEmpty(_activeSessionId))
            {
                ShutdownBlockReasonCreate(handle, "LabGuard login screen is active. Sign in to use this computer.");
            }
            else
            {
                ShutdownBlockReasonDestroy(handle);
            }
        }
        catch
        {
            // Best-effort OS shutdown guard
        }
    }

    private async void SystemEvents_SessionEnding(object sender, Microsoft.Win32.SessionEndingEventArgs e)
    {
        if (_enforceKioskLock && !_allowClose && string.IsNullOrEmpty(_activeSessionId))
        {
            e.Cancel = true;
            UpdateShutdownBlockReason();
            await Dispatcher.InvokeAsync(() =>
            {
                ForceBringToFront();
                _keyboardGuard.Enable();
            });
            return;
        }

        if (!string.IsNullOrEmpty(_activeSessionId))
        {
            await _activitySampler.FlushNowAsync();
            await _pipe.SendAsync(new PipeRequest
            {
                Action = "logout",
                SessionId = _activeSessionId,
                Reason = "shutdown",
            });
        }
    }

    private async void MainWindow_Loaded(object sender, RoutedEventArgs e)
    {
        // Immediately enforce fallback lock from config.json so slow Service startup cannot expose desktop
        _enforceKioskLock = RuntimePathResolver.ResolveEnforceKioskLockFallback(
            AppContext.BaseDirectory,
            LabGuardConstants.ProgramDataConfigPath);
        ApplyWindowLockMode(_enforceKioskLock);

        NetworkChange.NetworkAvailabilityChanged += SystemNetwork_AvailabilityChanged;
        await LoadRuntimeConfigAsync();
        await InitializeWebViewAsync();
        SetupTrayIcon();
        StartScheduleWatch();
    }

    private void SystemNetwork_AvailabilityChanged(object? sender, NetworkAvailabilityEventArgs e)
    {
        if (!e.IsAvailable) return;

        Dispatcher.InvokeAsync(() =>
        {
            if (string.IsNullOrEmpty(_activeSessionId) && KioskWebView.CoreWebView2 is not null)
            {
                KioskWebView.CoreWebView2.PostWebMessageAsJson(
                    JsonSerializer.Serialize(new { type = "network_online" }));
            }
        });
    }

    private async Task LoadRuntimeConfigAsync()
    {
        var resp = await _pipe.SendAsync(new PipeRequest { Action = "get_config" });
        if (resp.Success && resp.Data is not null)
        {
            _configSynced = true;
            if (resp.Data.Value.TryGetProperty("enforce_kiosk_lock", out var enforceProp))
            {
                _enforceKioskLock = enforceProp.GetBoolean();
            }
            if (resp.Data.Value.TryGetProperty("idle_logout_minutes", out var idleProp))
            {
                _idleLogoutMinutes = idleProp.GetInt32();
            }
            ApplyWindowLockMode(_enforceKioskLock);
        }
    }

    private void ApplyWindowLockMode(bool enforce)
    {
        if (enforce)
        {
            WindowStyle = WindowStyle.None;
            ResizeMode = ResizeMode.NoResize;
            WindowState = WindowState.Maximized;
            Topmost = true;
            ShowInTaskbar = false;
            _keyboardGuard.Enable();
            _monitorCover.ShowCovers();
        }
        else
        {
            _keyboardGuard.Disable();
            _monitorCover.HideCovers();
            WindowStyle = WindowStyle.SingleBorderWindow;
            ResizeMode = ResizeMode.CanResize;
            WindowState = WindowState.Normal;
            Topmost = false;
            ShowInTaskbar = true;
        }
        UpdateShutdownBlockReason();
    }

    private async Task InitializeWebViewAsync()
    {
        string userDataFolder = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "LabGuard",
            "WebView2");
        Directory.CreateDirectory(userDataFolder);

        var env = await CoreWebView2Environment.CreateAsync(null, userDataFolder);
        await KioskWebView.EnsureCoreWebView2Async(env);

        var core = KioskWebView.CoreWebView2;

        // Lock down WebView2 so students cannot open DevTools, context menus, or external URLs
        core.Settings.AreDevToolsEnabled = !_enforceKioskLock;
        core.Settings.AreDefaultContextMenusEnabled = false;
        core.Settings.IsZoomControlEnabled = false;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.AreBrowserAcceleratorKeysEnabled = false;

        string webDir = Path.Combine(AppContext.BaseDirectory, "Assets", "Web");
        string modelsDir = Path.Combine(AppContext.BaseDirectory, "Assets", "Models");

        core.SetVirtualHostNameToFolderMapping(
            "kiosk.local",
            webDir,
            CoreWebView2HostResourceAccessKind.Allow);

        core.SetVirtualHostNameToFolderMapping(
            "assets.local",
            modelsDir,
            CoreWebView2HostResourceAccessKind.Allow);

        core.NavigationStarting += (_, args) =>
        {
            if (!args.Uri.StartsWith("https://kiosk.local/", StringComparison.OrdinalIgnoreCase) &&
                !args.Uri.StartsWith("https://assets.local/", StringComparison.OrdinalIgnoreCase))
            {
                args.Cancel = true;
            }
        };

        core.NewWindowRequested += (_, args) => args.Handled = true;
        core.WebMessageReceived += Core_WebMessageReceived;
        KioskWebView.PreviewKeyDown += KioskWebView_PreviewKeyDown;

        core.Navigate("https://kiosk.local/index.html");
    }

    private void KioskWebView_PreviewKeyDown(object sender, System.Windows.Input.KeyEventArgs e)
    {
        if (!_enforceKioskLock || !string.IsNullOrEmpty(_activeSessionId)) return;

        int vk = KeyInterop.VirtualKeyFromKey(e.Key == Key.System ? e.SystemKey : e.Key);
        var mods = Keyboard.Modifiers;
        bool blocked = KeyboardPolicyEvaluator.ShouldBlock(
            vk,
            altDown: (mods & ModifierKeys.Alt) != 0,
            ctrlDown: (mods & ModifierKeys.Control) != 0,
            shiftDown: (mods & ModifierKeys.Shift) != 0,
            winDown: (mods & ModifierKeys.Windows) != 0);

        if (blocked)
        {
            e.Handled = true;
        }
    }

    private async void Core_WebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs args)
    {
        try
        {
            using var doc = JsonDocument.Parse(args.WebMessageAsJson);
            var root = doc.RootElement;
            string requestId = root.GetProperty("requestId").GetString() ?? "";
            string action = root.GetProperty("action").GetString() ?? "";

            if (requestId == "streamer-event")
            {
                string? evViewId = root.TryGetProperty("viewId", out var vidEl) ? vidEl.GetString() : null;
                if (evViewId == _activeScreenWatchId)
                {
                    if (action == "screen_webrtc_connected")
                    {
                        _streamWebRtcConnected = true;
                        _streamFallbackMode = false;
                    }
                    else if (action == "screen_fallback_mode")
                    {
                        _streamWebRtcConnected = false;
                        _streamFallbackMode = true;
                    }
                    else if (action == "screen_remote_closed")
                    {
                        StopScreenStream();
                    }
                }
                return;
            }

            if ((action == "login" || action == "set_password") && !string.IsNullOrEmpty(_activeSessionId))
            {
                string dupReply = JsonSerializer.Serialize(new
                {
                    requestId,
                    success = false,
                    error = "Already signed in on this workstation.",
                    errorCode = "ALREADY_SIGNED_IN",
                });
                KioskWebView.CoreWebView2.PostWebMessageAsJson(dupReply);
                return;
            }

            PipeRequest pipeReq = new() { Action = action };
            if (root.TryGetProperty("studentId", out var sid)) pipeReq.StudentId = sid.GetString();
            if (root.TryGetProperty("password", out var pwd)) pipeReq.Password = pwd.GetString();
            if (root.TryGetProperty("reason", out var reason)) pipeReq.Reason = reason.GetString();
            if (root.TryGetProperty("viewId", out var viewIdProp)) pipeReq.ViewId = viewIdProp.GetString();
            if (root.TryGetProperty("payloadJson", out var payloadProp)) pipeReq.PayloadJson = payloadProp.GetString();

            PipeResponse resp = await _pipe.SendAsync(pipeReq);

            if ((action == "login" || action == "set_password") && resp.Success && resp.Data is not null)
            {
                OnStudentAuthenticated(resp.Data.Value);
            }

            string replyJson = JsonSerializer.Serialize(new
            {
                requestId,
                success = resp.Success,
                error = resp.Error,
                errorCode = resp.ErrorCode,
                data = resp.Data
            });

            KioskWebView.CoreWebView2.PostWebMessageAsJson(replyJson);
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"WebMessage error: {ex.Message}");
        }
    }

    private void OnStudentAuthenticated(JsonElement authData)
    {
        _activeSessionId = authData.TryGetProperty("session_id", out var sidProp)
            ? sidProp.GetString()
            : null;

        if (authData.TryGetProperty("student", out var stu) &&
            stu.TryGetProperty("full_name", out var nameProp))
        {
            _activeStudentName = nameProp.GetString() ?? "Student";
        }

        if (_trayIcon is not null)
        {
            _trayIcon.Text = $"LabGuard — Monitoring Active ({_activeStudentName})";
            _trayIcon.Visible = true;
            _trayIcon.ShowBalloonTip(
                3500,
                "LabGuard Monitoring Active",
                $"Signed in as {_activeStudentName}. Screen and activity monitoring are active.",
                ToolTipIcon.Info);
        }

        _keyboardGuard.Disable();
        _monitorCover.HideCovers();
        UpdateShutdownBlockReason();
        PostLockCountdown(null);
        StartUsbWatch();
        if (!string.IsNullOrEmpty(_activeSessionId))
        {
            _activitySampler.Start(_activeSessionId, _idleLogoutMinutes, _enforceKioskLock);
        }
        _ = HideAfterCelebrationAsync(_activeSessionId);
    }

    private async Task HideAfterCelebrationAsync(string? expectedSessionId)
    {
        await Task.Delay(2200);
        if (!string.IsNullOrEmpty(expectedSessionId) && _activeSessionId == expectedSessionId && !_isLoggingOut)
        {
            Hide();
        }
    }

    private async Task LogoutAndLockAsync(string reason = "normal")
    {
        if (_isLoggingOut) return;
        _isLoggingOut = true;
        try
        {
            if (reason is "normal" or "idle" or "shutdown")
            {
                try
                {
                    await _activitySampler.FlushNowAsync().WaitAsync(TimeSpan.FromMilliseconds(1200));
                }
                catch
                {
                    // Never delay locking if telemetry flush times out
                }
            }
            _activitySampler.Stop();
            StopScreenStream();
            StopUsbWatch();
            _permissionWindow?.Close();
            _permissionWindow = null;

            object? suspensionPayload = null;
            if (reason == "suspended")
            {
                var st = await _pipe.SendAsync(new PipeRequest { Action = "get_session_state" });
                if (st.Success && st.Data is not null &&
                    st.Data.Value.TryGetProperty("forced_suspension", out var fsEl) &&
                    fsEl.ValueKind == JsonValueKind.Object)
                {
                    suspensionPayload = JsonSerializer.Deserialize<JsonElement>(fsEl.GetRawText());
                }
            }

            if (!string.IsNullOrEmpty(_activeSessionId))
            {
                await _pipe.SendAsync(new PipeRequest
                {
                    Action = "logout",
                    SessionId = _activeSessionId,
                    Reason = reason == "suspended" ? "forced" : reason
                });
                _activeSessionId = null;
                _activeStudentName = string.Empty;
            }
            _lockedSinceUtc = DateTimeOffset.UtcNow;
            _lastIdleShutdownAttemptUtc = DateTimeOffset.MinValue;

            if (_trayIcon is not null)
            {
                _trayIcon.Visible = false;
            }

            ApplyWindowLockMode(_enforceKioskLock);
            Show();
            Activate();
            _ = RefreshScheduleLockOverlayAsync();

            if (KioskWebView.CoreWebView2 is not null)
            {
                KioskWebView.CoreWebView2.PostWebMessageAsJson(
                    JsonSerializer.Serialize(new
                    {
                        type = "reset_kiosk",
                        reason,
                        suspension = suspensionPayload,
                    }));
            }
        }
        finally
        {
            _isLoggingOut = false;
        }
    }

    private void SetupTrayIcon()
    {
        var menu = new ContextMenuStrip();
        menu.Items.Add("Monitoring Active", null, (_, _) => { }).Enabled = false;
        menu.Items.Add("Request Admin Permission...", null, (_, _) =>
        {
            Dispatcher.Invoke(() => OpenPermissionWindow(null));
        });
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Log Out & Lock PC", null, async (_, _) =>
        {
            await Dispatcher.InvokeAsync(() => LogoutAndLockAsync("normal"));
        });

        if (!_enforceKioskLock)
        {
            menu.Items.Add("Exit Dev Mode", null, (_, _) =>
            {
                _allowClose = true;
                System.Windows.Application.Current.Shutdown();
            });
        }

        _trayIcon = new NotifyIcon
        {
            Icon = SystemIcons.Shield,
            Text = "LabGuard — Monitoring Active",
            ContextMenuStrip = menu,
            Visible = false
        };
    }

    private void Window_Closing(object? sender, CancelEventArgs e)
    {
        if (_enforceKioskLock && !_allowClose && string.IsNullOrEmpty(_activeSessionId))
        {
            e.Cancel = true;
        }
        else if (!_enforceKioskLock)
        {
            _allowClose = true;
            DisposeTray();
            System.Windows.Application.Current.Shutdown();
        }
    }

    private void OpenPermissionWindow(string? defaultResourceType)
    {
        if (string.IsNullOrEmpty(_activeSessionId)) return;
        if (_permissionWindow is not null && _permissionWindow.IsVisible)
        {
            _permissionWindow.Activate();
            return;
        }
        _permissionWindow = new PermissionRequestWindow(_pipe, _activeSessionId, defaultResourceType);
        _permissionWindow.Closed += (_, _) => _permissionWindow = null;
        _permissionWindow.Show();
    }

    private void StartUsbWatch()
    {
        _knownRemovableDrives = DriveInfo.GetDrives()
            .Where(d => d.DriveType == DriveType.Removable)
            .Select(d => d.Name)
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        _usbWatchTimer ??= new System.Windows.Threading.DispatcherTimer
        {
            Interval = TimeSpan.FromSeconds(2)
        };
        _usbWatchTimer.Tick -= UsbWatchTimer_Tick;
        _usbWatchTimer.Tick += UsbWatchTimer_Tick;
        _usbWatchTimer.Start();
    }

    private void StopUsbWatch()
    {
        _usbWatchTimer?.Stop();
    }

    private async void UsbWatchTimer_Tick(object? sender, EventArgs e)
    {
        if (string.IsNullOrEmpty(_activeSessionId)) return;

        var current = DriveInfo.GetDrives()
            .Where(d => d.DriveType == DriveType.Removable)
            .Select(d => d.Name)
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        bool newUsbInserted = current.Any(d => !_knownRemovableDrives.Contains(d));
        _knownRemovableDrives = current;

        if (!newUsbInserted || !_enforceKioskLock) return;

        var statusResp = await _pipe.SendAsync(new PipeRequest
        {
            Action = "get_permissions",
            SessionId = _activeSessionId,
        });

        bool usbAlreadyGranted = false;
        if (statusResp.Success && statusResp.Data is not null &&
            statusResp.Data.Value.TryGetProperty("active_grants", out var grantsEl) &&
            grantsEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var g in grantsEl.EnumerateArray())
            {
                if (g.TryGetProperty("resource_type", out var rt) &&
                    string.Equals(rt.GetString(), "usb_storage", StringComparison.OrdinalIgnoreCase))
                {
                    usbAlreadyGranted = true;
                    break;
                }
            }
        }

        if (!usbAlreadyGranted)
        {
            OpenPermissionWindow("usb_storage");
        }
    }

    private void StartScheduleWatch()
    {
        _scheduleWatchTimer ??= new System.Windows.Threading.DispatcherTimer
        {
            Interval = TimeSpan.FromSeconds(3)
        };
        _scheduleWatchTimer.Tick -= ScheduleWatchTimer_Tick;
        _scheduleWatchTimer.Tick += ScheduleWatchTimer_Tick;
        _scheduleWatchTimer.Start();
        _lockCountdownTimer ??= new System.Windows.Threading.DispatcherTimer
        {
            Interval = TimeSpan.FromSeconds(1)
        };
        _lockCountdownTimer.Tick -= LockCountdownTimer_Tick;
        _lockCountdownTimer.Tick += LockCountdownTimer_Tick;
        _lockCountdownTimer.Start();
        _ = RefreshScheduleLockOverlayAsync();
    }

    private void LockCountdownTimer_Tick(object? sender, EventArgs e)
    {
        MaybeAutoShutdownIfLocked();
    }

    private async void ScheduleWatchTimer_Tick(object? sender, EventArgs e)
    {
        await RefreshScheduleLockOverlayAsync();
    }

    private async Task RefreshScheduleLockOverlayAsync()
    {
        bool hasSession = !string.IsNullOrEmpty(_activeSessionId);
        if (hasSession)
        {
            ScheduleLockOverlay.Visibility = Visibility.Collapsed;
            _lockedSinceUtc = DateTimeOffset.UtcNow;
        }
        else if (_enforceKioskLock && !_allowClose && !IsUpdateLockActive())
        {
            // Continuously re-assert Win32 HWND_TOPMOST Z-order, foreground focus, and keyboard hook while locked
            ForceBringToFront();
            _keyboardGuard.Enable();
        }

        try
        {
            if (!_configSynced)
            {
                await LoadRuntimeConfigAsync();
            }

            var resp = await _pipe.SendAsync(new PipeRequest
            {
                Action = "get_session_state",
                SessionId = _activeSessionId,
            });
            if (!resp.Success && resp.ErrorCode == "SERVICE_UNAVAILABLE")
            {
                EnsureServiceRunningIfNotUpdating();
                return;
            }

            if (resp.Success && resp.Data is not null)
            {
                if (resp.Data.Value.TryGetProperty("force_shutdown", out var fsdEl) &&
                    fsdEl.GetBoolean())
                {
                    _allowClose = true;
                    _keyboardGuard.Disable();
                    UpdateShutdownBlockReason();
                    return;
                }

                if (hasSession &&
                    resp.Data.Value.TryGetProperty("force_logout", out var flEl) &&
                    flEl.GetBoolean())
                {
                    string reason = resp.Data.Value.TryGetProperty("force_logout_reason", out var frEl) &&
                                    !string.IsNullOrWhiteSpace(frEl.GetString())
                        ? frEl.GetString()!
                        : "forced";
                    await LogoutAndLockAsync(reason);
                    return;
                }

                if (!hasSession)
                {
                    object? lockPayload = null;
                    if (resp.Data.Value.TryGetProperty("active_schedule_lock", out var lockEl) &&
                        lockEl.ValueKind == JsonValueKind.Object)
                    {
                        string title = lockEl.TryGetProperty("title", out var t) ? (t.GetString() ?? "Scheduled Lock") : "Scheduled Lock";
                        string start = lockEl.TryGetProperty("start_time", out var s) ? (s.GetString() ?? "") : "";
                        string end = lockEl.TryGetProperty("end_time", out var en) ? (en.GetString() ?? "") : "";

                        ScheduleLockTitleText.Text = title;
                        ScheduleLockWindowText.Text = $"Locked window: {start} – {end}";
                        lockPayload = new { title, start_time = start, end_time = end };
                        if (KioskWebView.CoreWebView2 is null)
                        {
                            ScheduleLockOverlay.Visibility = Visibility.Visible;
                        }
                        else
                        {
                            ScheduleLockOverlay.Visibility = Visibility.Collapsed;
                        }
                    }
                    else
                    {
                        ScheduleLockOverlay.Visibility = Visibility.Collapsed;
                    }

                    if (KioskWebView.CoreWebView2 is not null)
                    {
                        KioskWebView.CoreWebView2.PostWebMessageAsJson(
                            JsonSerializer.Serialize(new { type = "schedule_lock", @lock = lockPayload }));
                    }
                }

                object? updatePayload = null;
                bool activeUpdateInProgress = false;
                if (resp.Data.Value.TryGetProperty("active_update", out var updEl) &&
                    updEl.ValueKind == JsonValueKind.Object)
                {
                    updatePayload = JsonSerializer.Deserialize<JsonElement>(updEl.GetRawText());
                    bool req = updEl.TryGetProperty("required", out var reqEl) && reqEl.GetBoolean();
                    bool failed = updEl.TryGetProperty("status", out var stEl) &&
                                  string.Equals(stEl.GetString(), "failed", StringComparison.OrdinalIgnoreCase);
                    activeUpdateInProgress = req && !failed;
                    if (hasSession)
                    {
                        await LogoutAndLockAsync("shutdown");
                    }
                }
                _isUpdateInProgress = activeUpdateInProgress;
                if (activeUpdateInProgress)
                {
                    _lockedSinceUtc = DateTimeOffset.UtcNow;
                }

                if (KioskWebView.CoreWebView2 is not null)
                {
                    KioskWebView.CoreWebView2.PostWebMessageAsJson(
                        JsonSerializer.Serialize(new { type = "update_lock", update = updatePayload }));
                }

                string? incomingWatchId = null;
                if (resp.Data.Value.TryGetProperty("active_screen_watch", out var swEl) &&
                    swEl.ValueKind == JsonValueKind.Object &&
                    swEl.TryGetProperty("id", out var swIdProp))
                {
                    incomingWatchId = swIdProp.GetString();
                }

                if (!string.Equals(incomingWatchId, _activeScreenWatchId, StringComparison.Ordinal))
                {
                    if (!string.IsNullOrEmpty(incomingWatchId))
                    {
                        StartScreenStream(incomingWatchId);
                    }
                    else
                    {
                        StopScreenStream();
                    }
                }
            }
        }
        catch
        {
            // Keep UI responsive on transient pipe errors
        }
    }

    private void StartScreenStream(string viewId)
    {
        StopScreenStream();
        _activeScreenWatchId = viewId;
        _streamWebRtcConnected = false;
        _streamFallbackMode = false;

        if (KioskWebView.CoreWebView2 is not null)
        {
            KioskWebView.CoreWebView2.PostWebMessageAsJson(
                JsonSerializer.Serialize(new { type = "screen_watch_start", viewId }));
        }

        _screenStreamCts = new CancellationTokenSource();
        var token = _screenStreamCts.Token;
        _ = Task.Run(() => RunScreenCaptureLoopAsync(viewId, token), token);
    }

    private void StopScreenStream()
    {
        _activeScreenWatchId = null;
        _streamWebRtcConnected = false;
        _streamFallbackMode = false;
        if (_screenStreamCts is not null)
        {
            _screenStreamCts.Cancel();
            _screenStreamCts.Dispose();
            _screenStreamCts = null;
        }

        if (KioskWebView.CoreWebView2 is not null)
        {
            KioskWebView.CoreWebView2.PostWebMessageAsJson(
                JsonSerializer.Serialize(new { type = "screen_watch_stop" }));
        }
    }

    private async Task RunScreenCaptureLoopAsync(string viewId, CancellationToken ct)
    {
        int fallbackSeq = 0;
        DateTime startedUtc = DateTime.UtcNow;
        while (!ct.IsCancellationRequested && _activeScreenWatchId == viewId)
        {
            try
            {
                if (!_streamWebRtcConnected && !_streamFallbackMode &&
                    (DateTime.UtcNow - startedUtc).TotalSeconds >= 8)
                {
                    _streamFallbackMode = true;
                }

                if (_streamWebRtcConnected && !_streamFallbackMode)
                {
                    string? dataUrl = ScreenCaptureService.CapturePrimaryScreenAsDataUrl(1280, 65L);
                    if (!string.IsNullOrEmpty(dataUrl) && !ct.IsCancellationRequested)
                    {
                        _ = Dispatcher.InvokeAsync(() =>
                        {
                            KioskWebView.CoreWebView2?.PostWebMessageAsJson(
                                JsonSerializer.Serialize(new { type = "screen_frame", dataUrl }));
                        });
                    }
                    await Task.Delay(66, ct); // ~15 FPS P2P WebRTC
                }
                else if (_streamFallbackMode)
                {
                    string? dataUrl = ScreenCaptureService.CapturePrimaryScreenAsDataUrl(1024, 50L);
                    if (!string.IsNullOrEmpty(dataUrl) && !ct.IsCancellationRequested)
                    {
                        fallbackSeq++;
                        string payload = JsonSerializer.Serialize(new
                        {
                            status = "fallback_live",
                            fallback_frame_data = dataUrl,
                            fallback_frame_seq = fallbackSeq,
                        });
                        await _pipe.SendAsync(new PipeRequest
                        {
                            Action = "post_screen_signal",
                            ViewId = viewId,
                            PayloadJson = payload,
                        }, ct);
                    }
                    await Task.Delay(700, ct); // ~1.5 FPS Fallback Relay
                }
                else
                {
                    await Task.Delay(150, ct);
                }
            }
            catch (OperationCanceledException)
            {
                break;
            }
            catch
            {
                await Task.Delay(300, ct);
            }
        }
    }

    private void PostLockCountdown(int? secondsRemaining)
    {
        try
        {
            KioskWebView.CoreWebView2?.PostWebMessageAsJson(
                JsonSerializer.Serialize(new { type = "lock_countdown", seconds = secondsRemaining }));
        }
        catch
        {
            // Ignore before WebView2 is ready
        }
    }

    private void MaybeAutoShutdownIfLocked()
    {
        if (!_enforceKioskLock) return;
        if (!string.IsNullOrEmpty(_activeSessionId))
        {
            _lockedSinceUtc = DateTimeOffset.UtcNow;
            _lastIdleShutdownAttemptUtc = DateTimeOffset.MinValue;
            PostLockCountdown(null);
            return;
        }

        if (_isUpdateInProgress || IsUpdateLockActive())
        {
            _lockedSinceUtc = DateTimeOffset.UtcNow;
            _lastIdleShutdownAttemptUtc = DateTimeOffset.MinValue;
            PostLockCountdown(null);
            return;
        }

        int lockedElapsedSec = (int)Math.Max(0, (DateTimeOffset.UtcNow - _lockedSinceUtc).TotalSeconds);
        int remainingSec = Math.Max(0, LockedIdleShutdownSeconds - lockedElapsedSec);
        PostLockCountdown(remainingSec);

        if (remainingSec > 0) return;

        // Retry every 10s if shutdown.exe has not powered off the PC yet
        if ((DateTimeOffset.UtcNow - _lastIdleShutdownAttemptUtc).TotalSeconds < 10) return;
        _lastIdleShutdownAttemptUtc = DateTimeOffset.UtcNow;

        bool prevAllowClose = _allowClose;
        _allowClose = true;
        _keyboardGuard.Disable();
        UpdateShutdownBlockReason();

        bool startedDirect = false;
        try
        {
            string shutdownExe = Path.Combine(Environment.SystemDirectory, "shutdown.exe");
            var proc = Process.Start(new ProcessStartInfo(shutdownExe, "/s /f /t 0")
            {
                CreateNoWindow = true,
                UseShellExecute = false,
                WindowStyle = ProcessWindowStyle.Hidden,
            });
            startedDirect = proc is not null;
        }
        catch (Exception ex)
        {
            Debug.WriteLine($"Lock auto-shutdown failed: {ex.Message}");
        }

        // Also ask LabGuard.Service (runs as SYSTEM in Service mode) to execute forced shutdown
        _ = _pipe.SendAsync(new PipeRequest { Action = "force_shutdown_self" });

        if (!startedDirect)
        {
            _allowClose = prevAllowClose;
            if (_enforceKioskLock && string.IsNullOrEmpty(_activeSessionId))
            {
                _keyboardGuard.Enable();
                UpdateShutdownBlockReason();
            }
        }
    }

    private static bool IsUpdateLockActive()
    {
        string lockMarkerPath = Path.Combine(Path.GetTempPath(), LabGuardConstants.UpdateLockFileName);
        if (!File.Exists(lockMarkerPath)) return false;
        var age = DateTime.UtcNow - File.GetLastWriteTimeUtc(lockMarkerPath);
        return age.TotalSeconds < 60;
    }

    private void EnsureServiceRunningIfNotUpdating()
    {
        if (!_enforceKioskLock || _allowClose) return;
        if ((DateTimeOffset.UtcNow - _lastServiceRestartAttempt).TotalSeconds < 6) return;

        if (IsUpdateLockActive())
        {
            return;
        }

        if (Process.GetProcessesByName("LabGuard.Service").Length > 0) return;

        string svcExe = Path.Combine(AppContext.BaseDirectory, "LabGuard.Service.exe");
        if (!File.Exists(svcExe)) return;

        _lastServiceRestartAttempt = DateTimeOffset.UtcNow;
        try
        {
            Process.Start(new ProcessStartInfo(svcExe)
            {
                WorkingDirectory = AppContext.BaseDirectory,
                UseShellExecute = false,
                CreateNoWindow = true,
                WindowStyle = ProcessWindowStyle.Hidden,
            });
        }
        catch (Exception ex)
        {
            Debug.WriteLine($"Could not restart LabGuard.Service: {ex.Message}");
        }
    }

    public void DisposeTray()
    {
        Deactivated -= MainWindow_Deactivated;
        NetworkChange.NetworkAvailabilityChanged -= SystemNetwork_AvailabilityChanged;
        Microsoft.Win32.SystemEvents.SessionEnding -= SystemEvents_SessionEnding;
        if (_hwndSource is not null)
        {
            _hwndSource.RemoveHook(WndProcHook);
            IntPtr handle = _hwndSource.Handle;
            if (handle != IntPtr.Zero)
            {
                try { ShutdownBlockReasonDestroy(handle); } catch { }
            }
            _hwndSource = null;
        }
        StopScreenStream();
        _scheduleWatchTimer?.Stop();
        _lockCountdownTimer?.Stop();
        _activitySampler.Dispose();
        StopUsbWatch();
        _keyboardGuard.Dispose();
        _monitorCover.Dispose();
        if (_trayIcon is not null)
        {
            _trayIcon.Visible = false;
            _trayIcon.Dispose();
            _trayIcon = null;
        }
    }
}
