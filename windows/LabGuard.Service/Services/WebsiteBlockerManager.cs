using System.Diagnostics;
using LabGuard.Shared.Models;
using LabGuard.Shared.Monitoring;
using Microsoft.Win32;

namespace LabGuard.Service.Services;

/// <summary>
/// Enforces website blocking across Chrome, Edge, Firefox (HKLM managed policies)
/// and the Windows hosts file, plus disables Incognito and DNS-over-HTTPS bypasses.
/// </summary>
public sealed class WebsiteBlockerManager
{
    private const string HostsPath = @"C:\Windows\System32\drivers\etc\hosts";
    private readonly ILogger<WebsiteBlockerManager> _logger;

    public WebsiteBlockerManager(ILogger<WebsiteBlockerManager> logger)
    {
        _logger = logger;
    }

    public void ApplyBlocklist(IReadOnlyList<BlockedWebsiteRuleDto> rules)
    {
        try
        {
            ApplyChromiumPolicy(@"SOFTWARE\Policies\Google\Chrome", rules);
            ApplyChromiumPolicy(@"SOFTWARE\Policies\Microsoft\Edge", rules);
            ApplyFirefoxPolicy(@"SOFTWARE\Policies\Mozilla\Firefox", rules);
            ApplyHostsFile(rules);
            FlushDns();
            _logger.LogInformation("Applied {Count} website blocking rules across browsers and hosts.", rules.Count);
        }
        catch (UnauthorizedAccessException)
        {
            _logger.LogWarning("Insufficient privileges to write HKLM browser policies or hosts (run service as LocalSystem in production).");
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed applying website blocking rules.");
        }
    }

    private static void ApplyChromiumPolicy(string baseKeyPath, IReadOnlyList<BlockedWebsiteRuleDto> rules)
    {
        using var baseKey = Registry.LocalMachine.CreateSubKey(baseKeyPath);
        baseKey.SetValue("IncognitoModeAvailability", 1, RegistryValueKind.DWord);
        baseKey.SetValue("BrowserGuestModeEnabled", 0, RegistryValueKind.DWord);
        baseKey.SetValue("DnsOverHttpsMode", "off", RegistryValueKind.String);

        baseKey.DeleteSubKeyTree("URLBlocklist", throwOnMissingSubKey: false);
        if (rules.Count == 0) return;

        using var blockKey = baseKey.CreateSubKey("URLBlocklist");
        for (int i = 0; i < rules.Count; i++)
        {
            blockKey.SetValue((i + 1).ToString(), HostsBlockBuilder.ToChromiumFilter(rules[i]), RegistryValueKind.String);
        }
    }

    private static void ApplyFirefoxPolicy(string baseKeyPath, IReadOnlyList<BlockedWebsiteRuleDto> rules)
    {
        using var baseKey = Registry.LocalMachine.CreateSubKey(baseKeyPath);
        baseKey.SetValue("DisablePrivateBrowsing", 1, RegistryValueKind.DWord);

        using (var dohKey = baseKey.CreateSubKey("DNSOverHTTPS"))
        {
            dohKey.SetValue("Enabled", 0, RegistryValueKind.DWord);
        }

        baseKey.DeleteSubKeyTree("WebsiteFilter", throwOnMissingSubKey: false);
        if (rules.Count == 0) return;

        using var blockKey = baseKey.CreateSubKey(@"WebsiteFilter\Block");
        int idx = 1;
        foreach (var rule in rules)
        {
            foreach (string pattern in HostsBlockBuilder.ToFirefoxFilters(rule))
            {
                blockKey.SetValue(idx.ToString(), pattern, RegistryValueKind.String);
                idx++;
            }
        }
    }

    private static void ApplyHostsFile(IReadOnlyList<BlockedWebsiteRuleDto> rules)
    {
        if (!File.Exists(HostsPath)) return;
        string existing = File.ReadAllText(HostsPath);
        string updated = HostsBlockBuilder.UpdateHostsContent(existing, rules);
        if (!string.Equals(existing, updated, StringComparison.Ordinal))
        {
            File.WriteAllText(HostsPath, updated);
        }
    }

    private static void FlushDns()
    {
        try
        {
            using var proc = Process.Start(new ProcessStartInfo("ipconfig", "/flushdns")
            {
                CreateNoWindow = true,
                UseShellExecute = false,
            });
            proc?.WaitForExit(3000);
        }
        catch
        {
            // Best effort
        }
    }
}
