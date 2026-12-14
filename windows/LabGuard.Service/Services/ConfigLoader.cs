using System.Text.Json;
using LabGuard.Shared;
using LabGuard.Shared.Models;
using LabGuard.Shared.Security;

namespace LabGuard.Service.Services;

public static class ConfigLoader
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
        WriteIndented = true,
    };

    public static LabGuardConfig Load()
    {
        string? targetPath = RuntimePathResolver.ResolveConfigPath(
            AppContext.BaseDirectory,
            LabGuardConstants.ProgramDataConfigPath);

        if (string.IsNullOrEmpty(targetPath) || !File.Exists(targetPath))
        {
            return new LabGuardConfig();
        }

        string json = File.ReadAllText(targetPath);
        var cfg = JsonSerializer.Deserialize<LabGuardConfig>(json, JsonOptions) ?? new LabGuardConfig();
        if (!targetPath.EndsWith("config.dev.json", StringComparison.OrdinalIgnoreCase))
        {
            cfg.EnforceKioskLock = true;
        }
        return cfg;
    }
}
