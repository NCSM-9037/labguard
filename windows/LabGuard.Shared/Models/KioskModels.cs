using System.Text.Json;
using System.Text.Json.Serialization;

namespace LabGuard.Shared.Models;

public sealed class LabGuardConfig
{
    public string ServerBaseUrl { get; set; } = "http://localhost:3000";
    public string MachineToken { get; set; } = string.Empty;
    public string PcName { get; set; } = Environment.MachineName;

    /// <summary>
    /// Keep false during development so you don't lock out your own desktop.
    /// Set true in production lab deployment (Stage 6).
    /// </summary>
    public bool EnforceKioskLock { get; set; } = false;

    /// <summary>
    /// Locked-down Standard Windows account name used by students in the lab.
    /// Policies are scoped to this account's SID only, never Administrators.
    /// </summary>
    public string StudentWindowsUsername { get; set; } = "LabStudent";

    /// <summary>
    /// Automatic idle logout timeout in minutes when EnforceKioskLock is true.
    /// </summary>
    public int IdleLogoutMinutes { get; set; } = 15;

    /// <summary>
    /// Optional GitHub repository ("owner/repo") for mandatory auto-updates via GitHub Releases.
    /// Leave empty to disable auto-updates in local dev.
    /// </summary>
    public string GitHubRepo { get; set; } = string.Empty;

    /// <summary>
    /// How often (in minutes) to check GitHub Releases for a newer version.
    /// </summary>
    public int UpdateCheckIntervalMinutes { get; set; } = 5;
}

public sealed class StudentDto
{
    [JsonPropertyName("id")]
    public string Id { get; set; } = string.Empty;

    [JsonPropertyName("roll_no")]
    public string RollNo { get; set; } = string.Empty;

    [JsonPropertyName("full_name")]
    public string FullName { get; set; } = string.Empty;

    [JsonPropertyName("has_password")]
    public bool HasPassword { get; set; }
}

public sealed class BatchDto
{
    [JsonPropertyName("id")]
    public string Id { get; set; } = string.Empty;

    [JsonPropertyName("name")]
    public string Name { get; set; } = string.Empty;

    [JsonPropertyName("students")]
    public List<StudentDto> Students { get; set; } = [];
}

public sealed class ComputerDto
{
    [JsonPropertyName("id")]
    public string Id { get; set; } = string.Empty;

    [JsonPropertyName("pc_name")]
    public string PcName { get; set; } = string.Empty;

    [JsonPropertyName("status")]
    public string Status { get; set; } = "locked";
}

public sealed class BootstrapResponse
{
    [JsonPropertyName("computer")]
    public ComputerDto Computer { get; set; } = new();

    [JsonPropertyName("batches")]
    public List<BatchDto> Batches { get; set; } = [];
}

public sealed class AuthenticatedStudentDto
{
    [JsonPropertyName("id")]
    public string Id { get; set; } = string.Empty;

    [JsonPropertyName("roll_no")]
    public string RollNo { get; set; } = string.Empty;

    [JsonPropertyName("full_name")]
    public string FullName { get; set; } = string.Empty;

    [JsonPropertyName("batch_id")]
    public string BatchId { get; set; } = string.Empty;
}

public sealed class AuthSessionResponse
{
    [JsonPropertyName("session_id")]
    public string SessionId { get; set; } = string.Empty;

    [JsonPropertyName("login_time")]
    public string LoginTime { get; set; } = string.Empty;

    [JsonPropertyName("student")]
    public AuthenticatedStudentDto Student { get; set; } = new();
}

public sealed class ActivePermissionGrantDto
{
    [JsonPropertyName("id")]
    public string Id { get; set; } = string.Empty;

    [JsonPropertyName("resource_type")]
    public string ResourceType { get; set; } = string.Empty;

    [JsonPropertyName("expires_at")]
    public string ExpiresAt { get; set; } = string.Empty;
}

public sealed class PermissionRequestItemDto
{
    [JsonPropertyName("id")]
    public string Id { get; set; } = string.Empty;

    [JsonPropertyName("resource_type")]
    public string ResourceType { get; set; } = string.Empty;

    [JsonPropertyName("reason")]
    public string Reason { get; set; } = string.Empty;

    [JsonPropertyName("status")]
    public string Status { get; set; } = string.Empty;

    [JsonPropertyName("duration_minutes")]
    public int DurationMinutes { get; set; }

    [JsonPropertyName("admin_note")]
    public string? AdminNote { get; set; }

    [JsonPropertyName("requested_at")]
    public string RequestedAt { get; set; } = string.Empty;

    [JsonPropertyName("expires_at")]
    public string? ExpiresAt { get; set; }
}

public sealed class HeartbeatResponse
{
    [JsonPropertyName("ok")]
    public bool Ok { get; set; }

    [JsonPropertyName("force_logout")]
    public bool ForceLogout { get; set; }

    [JsonPropertyName("active_permissions")]
    public List<ActivePermissionGrantDto> ActivePermissions { get; set; } = [];
}

public sealed class ApiErrorResponse
{
    [JsonPropertyName("error")]
    public string Error { get; set; } = "Unknown error";

    [JsonPropertyName("code")]
    public string Code { get; set; } = "UNKNOWN";
}

public sealed class AppDeltaDto
{
    [JsonPropertyName("app_name")]
    public string AppName { get; set; } = string.Empty;

    [JsonPropertyName("seconds")]
    public int Seconds { get; set; }
}

public sealed class WebsiteDeltaDto
{
    [JsonPropertyName("domain")]
    public string Domain { get; set; } = string.Empty;

    [JsonPropertyName("title")]
    public string? Title { get; set; }

    [JsonPropertyName("seconds")]
    public int Seconds { get; set; }
}

public sealed class BlockedWebsiteRuleDto
{
    [JsonPropertyName("domain")]
    public string Domain { get; set; } = string.Empty;

    [JsonPropertyName("include_subdomains")]
    public bool IncludeSubdomains { get; set; } = true;
}

public sealed class BlocklistSyncResponseDto
{
    [JsonPropertyName("rules_hash")]
    public string RulesHash { get; set; } = string.Empty;

    [JsonPropertyName("rules")]
    public List<BlockedWebsiteRuleDto> Rules { get; set; } = [];
}

public sealed class ScheduleRuleDto
{
    [JsonPropertyName("id")]
    public string Id { get; set; } = string.Empty;

    [JsonPropertyName("title")]
    public string Title { get; set; } = string.Empty;

    [JsonPropertyName("days_of_week")]
    public List<int> DaysOfWeek { get; set; } = [];

    [JsonPropertyName("start_time")]
    public string StartTime { get; set; } = string.Empty;

    [JsonPropertyName("end_time")]
    public string EndTime { get; set; } = string.Empty;
}

public sealed class SchedulesSyncResponseDto
{
    [JsonPropertyName("schedules_hash")]
    public string SchedulesHash { get; set; } = string.Empty;

    [JsonPropertyName("schedules")]
    public List<ScheduleRuleDto> Schedules { get; set; } = [];
}

public sealed class TelemetryPayloadDto
{
    [JsonPropertyName("session_id")]
    public string SessionId { get; set; } = string.Empty;

    [JsonPropertyName("active_app")]
    public string? ActiveApp { get; set; }

    [JsonPropertyName("active_window_title")]
    public string? ActiveWindowTitle { get; set; }

    [JsonPropertyName("active_domain")]
    public string? ActiveDomain { get; set; }

    [JsonPropertyName("running_apps")]
    public List<string> RunningApps { get; set; } = [];

    [JsonPropertyName("app_deltas")]
    public List<AppDeltaDto> AppDeltas { get; set; } = [];

    [JsonPropertyName("website_deltas")]
    public List<WebsiteDeltaDto> WebsiteDeltas { get; set; } = [];

    [JsonPropertyName("last_activity_at")]
    public string LastActivityAt { get; set; } = string.Empty;
}

public sealed class PipeRequest
{
    public string Action { get; set; } = string.Empty;
    public string? StudentId { get; set; }
    public string? Password { get; set; }
    public string? SessionId { get; set; }
    public string? Reason { get; set; }
    public string? ResourceType { get; set; }
    public string? TelemetryJson { get; set; }
    public string? ViewId { get; set; }
    public string? PayloadJson { get; set; }
}

public sealed class PipeResponse
{
    public bool Success { get; set; }
    public string? Error { get; set; }
    public string? ErrorCode { get; set; }
    public JsonElement? Data { get; set; }
}
