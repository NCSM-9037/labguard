namespace LabGuard.Shared;

public static class LabGuardConstants
{
    public const string AppVersion = "1.0.5";
    public const string PipeName = "LabGuardIpcPipe";
    public const string ProgramDataConfigPath = @"C:\ProgramData\LabGuard\config.json";
    public const string UpdateLockFileName = "labguard_update.lock";
    public const int HeartbeatIntervalSeconds = 30;
    public const int MinPasswordLength = 4;
}
