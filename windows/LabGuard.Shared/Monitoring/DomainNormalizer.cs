namespace LabGuard.Shared.Monitoring;

/// <summary>
/// Normalizes browser address bar strings or URLs into clean hostnames (no query/path).
/// </summary>
public static class DomainNormalizer
{
    private static readonly Dictionary<string, string> FriendlyAppNames = new(StringComparer.OrdinalIgnoreCase)
    {
        ["chrome"] = "Google Chrome",
        ["msedge"] = "Microsoft Edge",
        ["firefox"] = "Mozilla Firefox",
        ["code"] = "Visual Studio Code",
        ["devenv"] = "Visual Studio",
        ["winword"] = "Microsoft Word",
        ["excel"] = "Microsoft Excel",
        ["powerpnt"] = "Microsoft PowerPoint",
        ["notepad"] = "Notepad",
        ["notepad++"] = "Notepad++",
        ["explorer"] = "File Explorer",
        ["pycharm64"] = "PyCharm",
        ["idea64"] = "IntelliJ IDEA",
        ["vlc"] = "VLC Media Player",
        ["mspaint"] = "Paint",
    };

    public static string ToFriendlyAppName(string processName)
    {
        if (string.IsNullOrWhiteSpace(processName)) return "Unknown";
        return FriendlyAppNames.TryGetValue(processName.Trim(), out string? friendly)
            ? friendly
            : processName.Trim();
    }

    public static string? ExtractDomain(string? rawAddress)
    {
        if (string.IsNullOrWhiteSpace(rawAddress)) return null;
        string trimmed = rawAddress.Trim();
        if (trimmed.Contains(' ')) return null;

        // Ignore internal browser pages
        if (trimmed.StartsWith("chrome://", StringComparison.OrdinalIgnoreCase) ||
            trimmed.StartsWith("edge://", StringComparison.OrdinalIgnoreCase) ||
            trimmed.StartsWith("about:", StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }

        if (!trimmed.StartsWith("http://", StringComparison.OrdinalIgnoreCase) &&
            !trimmed.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
        {
            if (!trimmed.Contains('.')) return null;
            trimmed = "https://" + trimmed;
        }

        if (!Uri.TryCreate(trimmed, UriKind.Absolute, out Uri? uri))
        {
            return null;
        }

        string host = uri.Host.ToLowerInvariant();
        if (string.IsNullOrWhiteSpace(host) || !host.Contains('.')) return null;
        return host.StartsWith("www.", StringComparison.Ordinal) ? host[4..] : host;
    }
}
