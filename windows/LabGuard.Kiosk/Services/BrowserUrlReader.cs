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

            // Walk UIA control tree while skipping ControlType.Document (rendered web DOM)
            // so heavy pages like YouTube never stall ActivitySampler for seconds.
            var edit = FindAddressBarEditFast(root, maxVisited: 350);
            if (edit is not null &&
                edit.TryGetCurrentPattern(ValuePattern.Pattern, out object? patternObj) &&
                patternObj is ValuePattern vp)
            {
                string? domain = DomainNormalizer.ExtractDomain(vp.Current.Value);
                if (!string.IsNullOrEmpty(domain))
                {
                    return domain;
                }
            }
        }
        catch
        {
            // Browser window closed or busy during automation read
        }

        return null;
    }

    private static AutomationElement? FindAddressBarEditFast(AutomationElement root, int maxVisited)
    {
        var walker = TreeWalker.ControlViewWalker;
        var queue = new Queue<AutomationElement>();
        queue.Enqueue(root);
        int visited = 0;

        while (queue.Count > 0 && visited < maxVisited)
        {
            var current = queue.Dequeue();
            visited++;

            ControlType ct;
            string name;
            try
            {
                ct = current.Current.ControlType;
                name = current.Current.Name ?? string.Empty;
            }
            catch
            {
                continue;
            }

            if (ct == ControlType.Document)
            {
                continue;
            }

            if (ct == ControlType.Edit)
            {
                bool looksLikeAddressBar =
                    name.Contains("Address", StringComparison.OrdinalIgnoreCase) ||
                    name.Contains("Search or enter", StringComparison.OrdinalIgnoreCase) ||
                    name.Contains("URL", StringComparison.OrdinalIgnoreCase);

                if (looksLikeAddressBar)
                {
                    return current;
                }
            }

            try
            {
                var child = walker.GetFirstChild(current);
                while (child is not null && visited + queue.Count < maxVisited)
                {
                    queue.Enqueue(child);
                    child = walker.GetNextSibling(child);
                }
            }
            catch
            {
                // Ignore transient UIA tree mutation
            }
        }

        return null;
    }
}
