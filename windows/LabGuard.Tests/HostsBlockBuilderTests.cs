using LabGuard.Shared.Models;
using LabGuard.Shared.Monitoring;
using Xunit;

namespace LabGuard.Tests;

public sealed class HostsBlockBuilderTests
{
    [Fact]
    public void FormatsChromiumAndFirefoxPatternsForDomainAndSubdomainModes()
    {
        var withSubs = new BlockedWebsiteRuleDto { Domain = "youtube.com", IncludeSubdomains = true };
        var exactOnly = new BlockedWebsiteRuleDto { Domain = "shorts.youtube.com", IncludeSubdomains = false };

        Assert.Equal("youtube.com", HostsBlockBuilder.ToChromiumFilter(withSubs));
        Assert.Equal(".shorts.youtube.com", HostsBlockBuilder.ToChromiumFilter(exactOnly));

        Assert.Equal(["*://youtube.com/*", "*://*.youtube.com/*"], HostsBlockBuilder.ToFirefoxFilters(withSubs));
        Assert.Equal(["*://shorts.youtube.com/*"], HostsBlockBuilder.ToFirefoxFilters(exactOnly));
    }

    [Fact]
    public void PreservesExistingHostsContentAndCleansUpOnEmptyRules()
    {
        string original = "127.0.0.1 localhost\r\n192.168.1.10 local-printer\r\n";
        var rules = new List<BlockedWebsiteRuleDto>
        {
            new() { Domain = "instagram.com", IncludeSubdomains = true },
            new() { Domain = "gaming.example.com", IncludeSubdomains = false },
        };

        string updated = HostsBlockBuilder.UpdateHostsContent(original, rules);
        Assert.Contains("127.0.0.1 localhost", updated);
        Assert.Contains("192.168.1.10 local-printer", updated);
        Assert.Contains("0.0.0.0 instagram.com", updated);
        Assert.Contains("0.0.0.0 www.instagram.com", updated);
        Assert.Contains("0.0.0.0 gaming.example.com", updated);
        Assert.DoesNotContain("www.gaming.example.com", updated);

        string cleared = HostsBlockBuilder.UpdateHostsContent(updated, []);
        Assert.DoesNotContain(HostsBlockBuilder.StartMarker, cleared);
        Assert.Contains("192.168.1.10 local-printer", cleared);
    }
}
