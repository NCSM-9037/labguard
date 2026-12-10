using LabGuard.Shared.Security;
using Xunit;

namespace LabGuard.Tests;

public sealed class ProcessRestrictionEvaluatorTests
{
    [Fact]
    public void BlocksTaskManagerSettingsAndCommandPromptByDefault()
    {
        var blocked = ProcessRestrictionEvaluator.GetBlockedProcessNames(null);

        Assert.Contains("Taskmgr", blocked);
        Assert.Contains("SystemSettings", blocked);
        Assert.Contains("control", blocked);
        Assert.Contains("cmd", blocked);
        Assert.Contains("powershell", blocked);
        Assert.Contains("regedit", blocked);
        Assert.Contains("msconfig", blocked);
    }

    [Fact]
    public void UnblocksOnlyGrantedResourcesWhenAdminApprovesPermission()
    {
        var allowedTaskMgr = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "task_manager" };
        var blocked1 = ProcessRestrictionEvaluator.GetBlockedProcessNames(allowedTaskMgr);
        Assert.DoesNotContain("Taskmgr", blocked1);
        Assert.Contains("SystemSettings", blocked1);
        Assert.Contains("cmd", blocked1);

        var allowedSettingsAndCmd = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "settings", "command_prompt" };
        var blocked2 = ProcessRestrictionEvaluator.GetBlockedProcessNames(allowedSettingsAndCmd);
        Assert.Contains("Taskmgr", blocked2);
        Assert.DoesNotContain("SystemSettings", blocked2);
        Assert.DoesNotContain("control", blocked2);
        Assert.DoesNotContain("cmd", blocked2);
        Assert.DoesNotContain("powershell", blocked2);
        Assert.Contains("regedit", blocked2);
    }

    [Fact]
    public void MapsPermissionTypesToExpectedProcessNames()
    {
        Assert.Equal(["Taskmgr"], ProcessRestrictionEvaluator.GetProcessNamesForPermission("task_manager"));
        Assert.Equal(["SystemSettings", "control"], ProcessRestrictionEvaluator.GetProcessNamesForPermission("settings"));
        Assert.Contains("cmd", ProcessRestrictionEvaluator.GetProcessNamesForPermission("command_prompt"));
        Assert.Empty(ProcessRestrictionEvaluator.GetProcessNamesForPermission("usb_storage"));
    }
}
