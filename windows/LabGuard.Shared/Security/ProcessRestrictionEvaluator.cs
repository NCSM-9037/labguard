namespace LabGuard.Shared.Security;

/// <summary>
/// Pure helper mapping LabGuard temporary permission grants to Windows process names
/// that must be blocked when EnforceKioskLock is enabled.
/// </summary>
public static class ProcessRestrictionEvaluator
{
    private static readonly string[] AlwaysBlockedProcesses =
    [
        "regedit",
        "mmc",
        "msconfig",
        "brave",
        "opera",
        "vivaldi",
        "tor",
        "waterfox",
    ];

    public static IReadOnlyList<string> GetBlockedProcessNames(IReadOnlySet<string>? allowedResources)
    {
        bool allowTaskMgr = allowedResources?.Contains("task_manager") == true;
        bool allowSettings = allowedResources?.Contains("settings") == true;
        bool allowCmd = allowedResources?.Contains("command_prompt") == true;

        var blocked = new List<string>(AlwaysBlockedProcesses);

        if (!allowTaskMgr)
        {
            blocked.Add("Taskmgr");
        }

        if (!allowSettings)
        {
            blocked.Add("SystemSettings");
            blocked.Add("control");
        }

        if (!allowCmd)
        {
            blocked.Add("cmd");
            blocked.Add("powershell");
            blocked.Add("pwsh");
            blocked.Add("WindowsTerminal");
        }

        return blocked;
    }

    public static IReadOnlyList<string> GetProcessNamesForPermission(string resourceType)
    {
        return resourceType.Trim().ToLowerInvariant() switch
        {
            "task_manager" => ["Taskmgr"],
            "settings" => ["SystemSettings", "control"],
            "command_prompt" => ["cmd", "powershell", "pwsh", "WindowsTerminal"],
            _ => [],
        };
    }
}
