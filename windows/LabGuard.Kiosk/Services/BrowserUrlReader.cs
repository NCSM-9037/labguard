using System.Windows.Automation;
using LabGuard.Shared.Monitoring;

namespace LabGuard.Kiosk.Services;

/// <summary>
/// Reads the active tab's domain from Chrome, Edge, or Firefox via Windows UI Automation
/// without requiring browser extensions.
/// </summary>
public static class BrowserUrlReader
{
    private static readonly HashSet<string> BrowserProcesses = new(StringComparer.OrdinalIgnoreCase)
    {
        "chrome",
        "msedge",
        "firefox",
    };

    public static bool IsSupportedBrowser(string processName)
        => BrowserProcesses.Contains(processName);

    public static string? TryReadActiveDomain(IntPtr hwnd, string processName)
    {
        if (hwnd == IntPtr.Zero || !IsSupportedBrowser(processName))
        {
            return null;
        }

        try
        {
            var root = AutomationElement.FromHandle(hwnd);
            if (root is null) return null;

            var editCond = new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit);
            var edits = root.FindAll(TreeScope.Descendants, editCond);

            foreach (AutomationElement edit in edits)
            {
                string name = edit.Current.Name ?? string.Empty;
                bool looksLikeAddressBar =
                    name.Contains("Address", StringComparison.OrdinalIgnoreCase) ||
                    name.Contains("Search or enter", StringComparison.OrdinalIgnoreCase) ||
                    name.Contains("URL", StringComparison.OrdinalIgnoreCase);

                if (!looksLikeAddressBar) continue;

                if (edit.TryGetCurrentPattern(ValuePattern.Pattern, out object? patternObj) &&
                    patternObj is ValuePattern vp)
                {
                    string? domain = DomainNormalizer.ExtractDomain(vp.Current.Value);
                    if (!string.IsNullOrEmpty(domain))
                    {
                        return domain;
                    }
                }
            }
        }
        catch
        {
            // Browser window closed or busy during automation read
        }

        return null;
    }
}
