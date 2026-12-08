using LabGuard.Shared.Monitoring;
using Xunit;

namespace LabGuard.Tests;

public sealed class DomainNormalizerTests
{
    [Theory]
    [InlineData("https://www.github.com/antigravity/repo?tab=readme", "github.com")]
    [InlineData("docs.microsoft.com/en-us/dotnet", "docs.microsoft.com")]
    [InlineData("http://localhost:3000/dashboard", null)]
    [InlineData("chrome://settings", null)]
    [InlineData("edge://newtab", null)]
    [InlineData("about:blank", null)]
    [InlineData("search query with spaces", null)]
    public void NormalizesBrowserAddressesCorrectly(string input, string? expected)
    {
        Assert.Equal(expected, DomainNormalizer.ExtractDomain(input));
    }

    [Fact]
    public void MapsKnownProcessNamesToFriendlyAppNames()
    {
        Assert.Equal("Visual Studio Code", DomainNormalizer.ToFriendlyAppName("Code"));
        Assert.Equal("Google Chrome", DomainNormalizer.ToFriendlyAppName("chrome"));
        Assert.Equal("Mozilla Firefox", DomainNormalizer.ToFriendlyAppName("firefox"));
        Assert.Equal("custom_app", DomainNormalizer.ToFriendlyAppName("custom_app"));
    }
}
