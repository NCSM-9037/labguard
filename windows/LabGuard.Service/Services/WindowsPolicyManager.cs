using System.Diagnostics;
using System.Security.Principal;
using LabGuard.Shared.Security;
using Microsoft.Win32;

namespace LabGuard.Service.Services;

/// <summary>
/// Applies and manages OS-level Windows 10 Pro policies strictly for the Student Windows SID.
/// Never applies restrictive user policies to Administrator accounts.
/// </summary>
public sealed class WindowsPolicyManager
{
    private static readonly string[] BlockedAdminTools =
    [
        "taskmgr.exe",
        "regedit.exe",
        "cmd.exe",
        "powershell.exe",
        "pwsh.exe",
        "mmc.exe",
        "msconfig.exe",
        "control.exe",
        "brave.exe",
        "opera.exe",
        "vivaldi.exe",
        "tor.exe",
        "waterfox.exe",
    ];

    private readonly ILogger<WindowsPolicyManager> _logger;

    public WindowsPolicyManager(ILogger<WindowsPolicyManager> logger)
    {
        _logger = logger;
    }

    public bool TryResolveUserSid(string username, out string sid)
    {
        sid = string.Empty;
        if (string.IsNullOrWhiteSpace(username)) return false;

        try
        {
            var account = new NTAccount(username);
            var resolved = (SecurityIdentifier)account.Translate(typeof(SecurityIdentifier));
            sid = resolved.Value;
            return true;
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Could not resolve SID for student Windows account '{User}'", username);
            return false;
        }
    }

    public void ApplyStudentPolicies(string studentUsername, IReadOnlySet<string>? allowedResources = null)
    {
        allowedResources ??= new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        bool allowTaskMgr = allowedResources.Contains("task_manager");
        bool allowSettings = allowedResources.Contains("settings");
        bool allowUsb = allowedResources.Contains("usb_storage");
        bool allowCmd = allowedResources.Contains("command_prompt");

        bool useCurrentUser =
            Environment.UserInteractive &&
            (string.IsNullOrWhiteSpace(studentUsername) ||
             string.Equals(Environment.UserName, studentUsername, StringComparison.OrdinalIgnoreCase));

        RegistryKey? openedHive = null;
        string targetLabel = studentUsername;
        RegistryKey? userHive = null;

        try
        {
            if (useCurrentUser)
            {
                userHive = Registry.CurrentUser;
                targetLabel = Environment.UserName;
            }
            else if (TryResolveUserSid(studentUsername, out string sid))
            {
                openedHive = Registry.Users.OpenSubKey(sid, writable: true);
                userHive = openedHive;
                targetLabel = $"{studentUsername} ({sid})";
            }

            if (userHive is null)
            {
                _logger.LogInformation("Student hive for '{User}' is not currently loaded; skipping registry policy apply.", studentUsername);
                return;
            }

            TryApplySection(() =>
            {
                SetDword(userHive, @"Software\Microsoft\Windows\CurrentVersion\Policies\System", "DisableTaskMgr", allowTaskMgr ? 0 : 1);
                SetDword(userHive, @"Software\Microsoft\Windows\CurrentVersion\Policies\System", "DisableRegistryTools", 1);
                SetDword(userHive, @"Software\Microsoft\Windows\CurrentVersion\Policies\System", "DisableLockWorkstation", 1);
                SetDword(userHive, @"Software\Microsoft\Windows\CurrentVersion\Policies\System", "DisableChangePassword", 1);
            });

            TryApplySection(() =>
            {
                SetDword(userHive, @"Software\Policies\Microsoft\Windows\System", "DisableCMD", allowCmd ? 0 : 2);
            });

            TryApplySection(() =>
            {
                SetDword(userHive, @"Software\Microsoft\Windows\CurrentVersion\Policies\Explorer", "NoControlPanel", allowSettings ? 0 : 1);
                SetDword(userHive, @"Software\Microsoft\Windows\CurrentVersion\Policies\Explorer", "NoWinKeys", 1);

                var blockedNow = BlockedAdminTools.Where(tool =>
                {
                    if (allowTaskMgr && tool == "taskmgr.exe") return false;
                    if (allowSettings && tool == "control.exe") return false;
                    if (allowCmd && (tool == "cmd.exe" || tool == "powershell.exe" || tool == "pwsh.exe")) return false;
                    return true;
                }).ToArray();

                SetDword(userHive, @"Software\Microsoft\Windows\CurrentVersion\Policies\Explorer", "DisallowRun", blockedNow.Length > 0 ? 1 : 0);
                userHive.DeleteSubKeyTree(@"Software\Microsoft\Windows\CurrentVersion\Policies\Explorer\DisallowRun", throwOnMissingSubKey: false);
                using var disallowKey = userHive.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Policies\Explorer\DisallowRun");
                for (int i = 0; i < blockedNow.Length; i++)
                {
                    disallowKey.SetValue((i + 1).ToString(), blockedNow[i], RegistryValueKind.String);
                }
            });

            // USB removable storage read/write/execute policy
            TryApplySection(() =>
            {
                const string usbStorageGuid = @"{53f5630d-b6bf-11d0-94f2-00a0c91e9efb}";
                int usbDeny = allowUsb ? 0 : 1;
                SetDword(userHive, $@"Software\Policies\Microsoft\Windows\RemovableStorageDevices\{usbStorageGuid}", "Deny_Execute", 1);
                SetDword(userHive, $@"Software\Policies\Microsoft\Windows\RemovableStorageDevices\{usbStorageGuid}", "Deny_Read", usbDeny);
                SetDword(userHive, $@"Software\Policies\Microsoft\Windows\RemovableStorageDevices\{usbStorageGuid}", "Deny_Write", 1);
            });

            // Disable Sticky Keys (5x Shift) shortcut
            TryApplySection(() =>
            {
                using var sticky = userHive.CreateSubKey(@"Control Panel\Accessibility\StickyKeys");
                sticky.SetValue("Flags", "506", RegistryValueKind.String);
            });

            // Hide Switch User on Ctrl+Alt+Del screen (requires Administrator / LocalSystem; skipped gracefully in User-Mode)
            TryApplySection(() =>
            {
                using var hklmSys = Registry.LocalMachine.CreateSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System");
                hklmSys.SetValue("HideFastUserSwitching", 1, RegistryValueKind.DWord);
            });

            _logger.LogInformation("Applied Windows policies for {User}. Allowed={Allowed}",
                targetLabel, string.Join(",", allowedResources));
        }
        catch (UnauthorizedAccessException)
        {
            _logger.LogWarning("Insufficient privileges to open registry hive for {User}. Active process enforcement remains active.", targetLabel);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed applying student Windows policies.");
        }
        finally
        {
            openedHive?.Dispose();
        }
    }

    public void EnforceBlockedProcesses(IReadOnlySet<string>? allowedResources = null)
    {
        var blocked = ProcessRestrictionEvaluator.GetBlockedProcessNames(allowedResources);
        KillProcessesByNames(blocked);
    }

    public void TerminateExpiredTools(IEnumerable<string> expiredResources)
    {
        var procNames = new List<string>();
        foreach (string res in expiredResources)
        {
            procNames.AddRange(ProcessRestrictionEvaluator.GetProcessNamesForPermission(res));
        }

        KillProcessesByNames(procNames);
    }

    private static void KillProcessesByNames(IEnumerable<string> procNames)
    {
        foreach (string name in procNames.Distinct(StringComparer.OrdinalIgnoreCase))
        {
            foreach (var proc in Process.GetProcessesByName(name))
            {
                try
                {
                    if (proc.Id != Environment.ProcessId)
                    {
                        proc.Kill(entireProcessTree: true);
                    }
                }
                catch
                {
                    // Ignore protected/exiting processes
                }
                finally
                {
                    proc.Dispose();
                }
            }
        }
    }

    private void TryApplySection(Action applyAction)
    {
        try
        {
            applyAction();
        }
        catch (UnauthorizedAccessException)
        {
            // Standard user accounts cannot write HKLM or locked policy subkeys; continuous process enforcement still blocks them.
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Skipping non-critical registry policy section.");
        }
    }

    private static void SetDword(RegistryKey root, string subKeyPath, string name, int value)
    {
        using var key = root.CreateSubKey(subKeyPath);
        key.SetValue(name, value, RegistryValueKind.DWord);
    }
}
