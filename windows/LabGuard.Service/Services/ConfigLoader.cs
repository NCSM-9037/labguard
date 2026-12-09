using System.Text.Json;
using LabGuard.Shared;
using LabGuard.Shared.Models;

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
        string localProdPath = Path.Combine(AppContext.BaseDirectory, "config.json");
        string localDevPath = Path.Combine(AppContext.BaseDirectory, "config.dev.json");
        string targetPath = File.Exists(LabGuardConstants.ProgramDataConfigPath)
            ? LabGuardConstants.ProgramDataConfigPath
            : File.Exists(localProdPath)
            ? localProdPath
            : localDevPath;

        if (!File.Exists(targetPath))
        {
            return new LabGuardConfig();
        }

        string json = File.ReadAllText(targetPath);
        return JsonSerializer.Deserialize<LabGuardConfig>(json, JsonOptions) ?? new LabGuardConfig();
    }
}
