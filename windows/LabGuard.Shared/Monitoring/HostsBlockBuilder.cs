using System.Text;
using LabGuard.Shared.Models;

namespace LabGuard.Shared.Monitoring;

/// <summary>
/// Pure helper for building safe hosts-file blocks and Chrome/Edge/Firefox URL filter patterns.
/// </summary>
public static class HostsBlockBuilder
{
    public const string StartMarker = "# LABGUARD-BLOCK-START";
    public const string EndMarker = "# LABGUARD-BLOCK-END";

    public static string ToChromiumFilter(BlockedWebsiteRuleDto rule)
    {
        string dom = rule.Domain.Trim().ToLowerInvariant();
        // Leading dot in Chromium URLBlocklist matches only the exact hostname without subdomains
        return rule.IncludeSubdomains ? dom : $".{dom}";
    }

    public static IEnumerable<string> ToFirefoxFilters(BlockedWebsiteRuleDto rule)
    {
        string dom = rule.Domain.Trim().ToLowerInvariant();
        yield return $"*://{dom}/*";
        if (rule.IncludeSubdomains)
        {
            yield return $"*://*.{dom}/*";
        }
    }

    public static string UpdateHostsContent(string existingContent, IReadOnlyList<BlockedWebsiteRuleDto> rules)
    {
        var lines = existingContent
            .Replace("\r\n", "\n")
            .Split('\n')
            .ToList();

        int startIdx = lines.FindIndex(l => l.Trim() == StartMarker);
        int endIdx = startIdx >= 0 ? lines.FindIndex(startIdx, l => l.Trim() == EndMarker) : -1;

        if (startIdx >= 0 && endIdx >= startIdx)
        {
            lines.RemoveRange(startIdx, endIdx - startIdx + 1);
        }

        while (lines.Count > 0 && string.IsNullOrWhiteSpace(lines[^1]))
        {
            lines.RemoveAt(lines.Count - 1);
        }

        if (rules.Count > 0)
        {
            if (lines.Count > 0) lines.Add(string.Empty);
            lines.Add(StartMarker);

            var hosts = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var r in rules)
            {
                string d = r.Domain.Trim().ToLowerInvariant();
                if (string.IsNullOrEmpty(d)) continue;
                hosts.Add(d);
                if (r.IncludeSubdomains && !d.StartsWith("www.", StringComparison.Ordinal))
                {
                    hosts.Add("www." + d);
                }
            }

            foreach (string host in hosts.OrderBy(h => h))
            {
                lines.Add($"0.0.0.0 {host}");
            }

            lines.Add(EndMarker);
        }

        return string.Join(Environment.NewLine, lines) + Environment.NewLine;
    }
}
