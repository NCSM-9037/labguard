using System.Security.Cryptography;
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
            @"C:\Temp\labguard_update.lock",
            @"C:\Temp\resume-update.flag");

        Assert.Contains("WindowStyle Hidden", script);
        Assert.DoesNotContain("WindowStyle Minimized", script);
        Assert.Contains("$shieldForm", script);
        Assert.Contains("MainWindowHandle -ne 0", script);
        Assert.Contains(".upd.tmp", script);
        Assert.Contains("Move-Item", script);
        Assert.Contains("$resumeFlag", script);
        Assert.DoesNotContain("$i < 40", script);
    }

    [Fact]
    public void CanUseFastAppUpdate_VerifiesAllBaseHashesAndRejectsMismatchOrTraversal()
    {
        string tempDir = Path.Combine(Path.GetTempPath(), "labguard-fast-upd-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(Path.Combine(tempDir, "Assets", "Models"));
        try
        {
            string dllPath = Path.Combine(tempDir, "coreclr.dll");
            string modelPath = Path.Combine(tempDir, "Assets", "Models", "Guard.glb");
            File.WriteAllBytes(dllPath, [1, 2, 3, 4]);
            File.WriteAllBytes(modelPath, [9, 8, 7, 6]);

            string dllHash = Convert.ToHexString(SHA256.HashData([1, 2, 3, 4])).ToLowerInvariant();
            string modelHash = Convert.ToHexString(SHA256.HashData([9, 8, 7, 6])).ToLowerInvariant();

            string validManifest = JsonSerializer.Serialize(new
            {
                base_files = new[]
                {
                    new { path = "coreclr.dll", sha256 = dllHash },
                    new { path = "Assets/Models/Guard.glb", sha256 = modelHash }
                }
            });
            Assert.True(GitHubUpdateEvaluator.CanUseFastAppUpdate(tempDir, validManifest));

            string changedModelManifest = JsonSerializer.Serialize(new
            {
                base_files = new[]
                {
                    new { path = "coreclr.dll", sha256 = dllHash },
                    new { path = "Assets/Models/Guard.glb", sha256 = "0000" }
                }
            });
            Assert.False(GitHubUpdateEvaluator.CanUseFastAppUpdate(tempDir, changedModelManifest));

            string traversalManifest = JsonSerializer.Serialize(new
            {
                base_files = new[]
                {
                    new { path = "../outside.dll", sha256 = dllHash }
                }
            });
            Assert.False(GitHubUpdateEvaluator.CanUseFastAppUpdate(tempDir, traversalManifest));
            Assert.False(GitHubUpdateEvaluator.CanUseFastAppUpdate(tempDir, "{\"base_files\":[]}"));
        }
        finally
        {
            Directory.Delete(tempDir, recursive: true);
        }
    }
}
