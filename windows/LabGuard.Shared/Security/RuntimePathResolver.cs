namespace LabGuard.Shared.Security;

/// <summary>
/// Pure path and session-state helpers shared by LabGuard.Service and unit tests.
/// </summary>
public static class RuntimePathResolver
{
    public static string? ResolveConfigPath(
        string appBaseDir,
        string programDataConfigPath,
        Func<string, bool>? fileExists = null)
    {
        fileExists ??= File.Exists;

        string localProdPath = Path.Combine(appBaseDir, "config.json");
        if (fileExists(localProdPath))
        {
            return localProdPath;
        }

        if (fileExists(programDataConfigPath))
        {
            return programDataConfigPath;
        }

        string localDevPath = Path.Combine(appBaseDir, "config.dev.json");
        if (fileExists(localDevPath))
        {
            return localDevPath;
        }

        return null;
    }

    public static string ResolveDataDirectory(
        string appBaseDir,
        string programDataDir,
        Func<string, bool>? fileExists = null,
        Func<string, bool>? dirExists = null)
    {
        fileExists ??= File.Exists;
        dirExists ??= Directory.Exists;

        // User-mode installs place config.json next to the binaries; keep sqlite state beside it
        // instead of letting a stale ProgramData directory hijack User-Mode state.
        string localProdPath = Path.Combine(appBaseDir, "config.json");
        if (fileExists(localProdPath))
        {
            return appBaseDir;
        }

        if (dirExists(programDataDir))
        {
            return programDataDir;
        }

        return appBaseDir;
    }

    public static bool ShouldForceLogoutFromSessionState(
        string? requestedSessionId,
        string? serverForceLogoutSessionId)
    {
        if (string.IsNullOrEmpty(requestedSessionId) || string.IsNullOrEmpty(serverForceLogoutSessionId))
        {
            return false;
        }

        return string.Equals(requestedSessionId, serverForceLogoutSessionId, StringComparison.Ordinal);
    }
}
