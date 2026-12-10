using System.Text.Json;
using LabGuard.Shared.Updating;
using Xunit;

namespace LabGuard.Tests;

public class GitHubUpdateEvaluatorTests
{
    [Fact]
    public void IsUpdateAvailable_DetectsNewerSemVerTagsAccurately()
    {
        Assert.True(GitHubUpdateEvaluator.IsUpdateAvailable("1.0.0", "v1.0.1"));
        Assert.True(GitHubUpdateEvaluator.IsUpdateAvailable("1.0.0", "v2.0.0"));
        Assert.False(GitHubUpdateEvaluator.IsUpdateAvailable("1.0.1", "v1.0.1"));
        Assert.False(GitHubUpdateEvaluator.IsUpdateAvailable("1.2.0", "v1.1.9"));
        Assert.False(GitHubUpdateEvaluator.IsUpdateAvailable("1.0.0", null));
        Assert.False(GitHubUpdateEvaluator.IsUpdateAvailable("1.0.0", "not-a-version"));
    }

    [Fact]
    public void SelectZipAssetUrl_PrefersLabGuardPcZipOrFallsBackToFirstZip()
    {
        using var doc = JsonDocument.Parse("""
        {
          "tag_name": "v1.0.2",
          "assets": [
            { "name": "notes.txt", "browser_download_url": "https://example.com/notes.txt" },
            { "name": "LabGuard-PC.zip", "browser_download_url": "https://github.com/org/repo/releases/download/v1.0.2/LabGuard-PC.zip" }
          ]
        }
        """);

        string? url = GitHubUpdateEvaluator.SelectZipAssetUrl(doc.RootElement);
        Assert.Equal("https://github.com/org/repo/releases/download/v1.0.2/LabGuard-PC.zip", url);
    }

    [Fact]
    public void ExtractsTagFromReleaseRedirectAndBuildsDirectAssetUrl()
    {
        string? tag = GitHubUpdateEvaluator.ExtractTagFromReleaseUrl(
            "https://github.com/NCSM-9037/labguard/releases/tag/v1.0.3");
        Assert.Equal("v1.0.3", tag);
        Assert.Null(GitHubUpdateEvaluator.ExtractTagFromReleaseUrl("https://github.com/NCSM-9037/labguard/releases"));

        string downloadUrl = GitHubUpdateEvaluator.BuildDirectAssetDownloadUrl("NCSM-9037/labguard", tag!);
        Assert.Equal(
            "https://github.com/NCSM-9037/labguard/releases/download/v1.0.3/LabGuard-PC.zip",
            downloadUrl);
    }

    [Fact]
    public void UpdateRunnerScriptCoversDesktopWithShieldAndHidesServiceWindow()
    {
        string script = GitHubUpdateEvaluator.BuildUpdateRunnerScript(
            @"C:\Temp\staging",
            @"C:\Users\Student\AppData\Local\LabGuard",
            @"C:\Temp\labguard_update.lock");

        Assert.Contains("WindowStyle Hidden", script);
        Assert.DoesNotContain("WindowStyle Minimized", script);
        Assert.Contains("$shieldForm", script);
        Assert.Contains("MainWindowHandle -ne 0", script);
    }
}
