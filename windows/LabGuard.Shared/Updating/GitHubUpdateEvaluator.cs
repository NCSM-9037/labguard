using System.Text.Json;

namespace LabGuard.Shared.Updating;

/// <summary>
/// Pure helper for parsing GitHub Release tags and selecting the Windows installer zip asset.
/// </summary>
public static class GitHubUpdateEvaluator
{
    public static bool TryParseSemVer(string? tagOrVersion, out Version parsed)
    {
        parsed = new Version(0, 0, 0);
        if (string.IsNullOrWhiteSpace(tagOrVersion)) return false;

        string clean = tagOrVersion.Trim().TrimStart('v', 'V');
        int dashIdx = clean.IndexOf('-');
        if (dashIdx > 0) clean = clean[..dashIdx];

        if (!Version.TryParse(clean, out var v)) return false;
        int major = Math.Max(0, v.Major);
        int minor = Math.Max(0, v.Minor);
        int build = v.Build >= 0 ? v.Build : 0;
        parsed = new Version(major, minor, build);
        return true;
    }

    public static bool IsUpdateAvailable(string currentVersion, string? latestTag)
    {
        if (!TryParseSemVer(currentVersion, out var curr)) return false;
        if (!TryParseSemVer(latestTag, out var latest)) return false;
        return latest > curr;
    }

    public static string? SelectZipAssetUrl(JsonElement releaseRoot, string preferredAssetName = "LabGuard-PC.zip")
    {
        if (!releaseRoot.TryGetProperty("assets", out var assetsEl) ||
            assetsEl.ValueKind != JsonValueKind.Array)
        {
            return null;
        }

        string? fallbackZipUrl = null;
        foreach (var asset in assetsEl.EnumerateArray())
        {
            string? name = asset.TryGetProperty("name", out var nEl) ? nEl.GetString() : null;
            string? url = asset.TryGetProperty("browser_download_url", out var uEl) ? uEl.GetString() : null;
            if (string.IsNullOrWhiteSpace(name) || string.IsNullOrWhiteSpace(url)) continue;

            if (string.Equals(name, preferredAssetName, StringComparison.OrdinalIgnoreCase))
            {
                return url;
            }
            if (fallbackZipUrl is null && name.EndsWith(".zip", StringComparison.OrdinalIgnoreCase))
            {
                fallbackZipUrl = url;
            }
        }

        return fallbackZipUrl;
    }

    public static string? ExtractTagFromReleaseUrl(string? url)
    {
        if (string.IsNullOrWhiteSpace(url)) return null;

        int idx = url.IndexOf("/releases/tag/", StringComparison.OrdinalIgnoreCase);
        if (idx < 0) return null;

        string tail = url[(idx + "/releases/tag/".Length)..].Trim();
        int qIdx = tail.IndexOfAny(['?', '#', '/']);
        if (qIdx >= 0) tail = tail[..qIdx];
        return string.IsNullOrWhiteSpace(tail) ? null : Uri.UnescapeDataString(tail);
    }

    public static string BuildDirectAssetDownloadUrl(
        string repo,
        string tagName,
        string assetName = "LabGuard-PC.zip")
    {
        string cleanRepo = repo.Trim().Trim('/');
        string cleanTag = Uri.EscapeDataString(tagName.Trim());
        string cleanAsset = Uri.EscapeDataString(assetName.Trim());
        return $"https://github.com/{cleanRepo}/releases/download/{cleanTag}/{cleanAsset}";
    }
}
