using LabGuard.Shared.Security;
using Xunit;

namespace LabGuard.Tests;

public sealed class RuntimePathResolverTests
{
    [Fact]
    public void PrefersLocalUserModeConfigOverStaleProgramDataConfig()
    {
        string baseDir = @"C:\Users\Student\AppData\Local\LabGuard";
        string programDataCfg = @"C:\ProgramData\LabGuard\config.json";
        string localCfg = Path.Combine(baseDir, "config.json");

        string? resolved = RuntimePathResolver.ResolveConfigPath(
            baseDir,
            programDataCfg,
            fileExists: p => p == localCfg || p == programDataCfg);

        Assert.Equal(localCfg, resolved);
    }

    [Fact]
    public void FallsBackToProgramDataConfigForAdminServiceInstall()
    {
        string baseDir = @"C:\Program Files\LabGuard";
        string programDataCfg = @"C:\ProgramData\LabGuard\config.json";

        string? resolved = RuntimePathResolver.ResolveConfigPath(
            baseDir,
            programDataCfg,
            fileExists: p => p == programDataCfg);

        Assert.Equal(programDataCfg, resolved);
    }

    [Fact]
    public void KeepsSqliteDataInUserModeDirectoryWhenLocalConfigExists()
    {
        string baseDir = @"C:\Users\Student\AppData\Local\LabGuard";
        string programDataDir = @"C:\ProgramData\LabGuard";
        string localCfg = Path.Combine(baseDir, "config.json");

        string resolvedDir = RuntimePathResolver.ResolveDataDirectory(
            baseDir,
            programDataDir,
            fileExists: p => p == localCfg,
            dirExists: d => d == programDataDir);

        Assert.Equal(baseDir, resolvedDir);
    }

    [Fact]
    public void DoesNotTriggerFalseForceLogoutWhenServerForceIdIsNull()
    {
        Assert.False(RuntimePathResolver.ShouldForceLogoutFromSessionState("sess-123", null));
        Assert.False(RuntimePathResolver.ShouldForceLogoutFromSessionState("sess-123", "sess-other"));
        Assert.False(RuntimePathResolver.ShouldForceLogoutFromSessionState(null, "sess-123"));
        Assert.True(RuntimePathResolver.ShouldForceLogoutFromSessionState("sess-123", "sess-123"));
    }

    [Fact]
    public void EnforcesFallbackKioskLockFromProductionConfigWhenServiceIsColdStarting()
    {
        string baseDir = @"C:\Users\Student\AppData\Local\LabGuard";
        string programDataCfg = @"C:\ProgramData\LabGuard\config.json";
        string localCfg = Path.Combine(baseDir, "config.json");
        string devCfg = Path.Combine(baseDir, "config.dev.json");

        Assert.True(RuntimePathResolver.ResolveEnforceKioskLockFallback(
            baseDir,
            programDataCfg,
            fileExists: p => p == localCfg,
            readAllText: _ => """{"EnforceKioskLock": true}"""));

        // Production config.json cannot disable kiosk lock even if tampered with in User-Mode
        Assert.True(RuntimePathResolver.ResolveEnforceKioskLockFallback(
            baseDir,
            programDataCfg,
            fileExists: p => p == localCfg,
            readAllText: _ => """{"EnforceKioskLock": false}"""));

        // Only config.dev.json can opt out for local dev testing
        Assert.False(RuntimePathResolver.ResolveEnforceKioskLockFallback(
            baseDir,
            programDataCfg,
            fileExists: p => p == devCfg,
            readAllText: _ => """{"EnforceKioskLock": false}"""));

        // Corrupt/unreadable production config.json still defaults to locked for safety
        Assert.True(RuntimePathResolver.ResolveEnforceKioskLockFallback(
            baseDir,
            programDataCfg,
            fileExists: p => p == localCfg,
            readAllText: _ => "{not-json"));
    }
}
