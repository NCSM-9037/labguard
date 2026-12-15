using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using LabGuard.Shared.Models;

namespace LabGuard.Service.Services;

public sealed class CloudApiClient
{
    private readonly HttpClient _http;
    private readonly LabGuardConfig _config;

    public CloudApiClient(HttpClient http, LabGuardConfig config)
    {
        _http = http;
        _config = config;
        _http.BaseAddress = new Uri(_config.ServerBaseUrl.TrimEnd('/') + "/");
        _http.Timeout = TimeSpan.FromSeconds(15);

        if (!string.IsNullOrWhiteSpace(_config.MachineToken))
        {
            _http.DefaultRequestHeaders.Authorization =
                new AuthenticationHeaderValue("Bearer", _config.MachineToken);
        }
    }

    public Task<PipeResponse> GetBootstrapAsync(CancellationToken ct)
        => SendAsync(HttpMethod.Get, "api/kiosk/bootstrap", null, ct);

    public Task<PipeResponse> SetPasswordAsync(string studentId, string password, CancellationToken ct)
        => SendAsync(HttpMethod.Post, "api/kiosk/set-password", new { student_id = studentId, password }, ct);

    public Task<PipeResponse> LoginAsync(string studentId, string password, CancellationToken ct)
        => SendAsync(HttpMethod.Post, "api/kiosk/login", new { student_id = studentId, password }, ct);

    public Task<PipeResponse> LogoutAsync(string sessionId, string reason, CancellationToken ct)
        => SendAsync(HttpMethod.Post, "api/kiosk/logout", new { session_id = sessionId, reason }, ct);

    public Task<PipeResponse> HeartbeatAsync(string? sessionId, CancellationToken ct)
        => SendAsync(
            HttpMethod.Post,
            "api/kiosk/heartbeat",
            string.IsNullOrEmpty(sessionId) ? new { } : new { session_id = sessionId },
            ct);

    public Task<PipeResponse> RecoverSessionAsync(string sessionId, CancellationToken ct)
        => SendAsync(HttpMethod.Post, "api/kiosk/session-recover", new { session_id = sessionId }, ct);

    public Task<PipeResponse> GetWebsitesBlocklistAsync(CancellationToken ct)
        => SendAsync(HttpMethod.Get, "api/kiosk/websites", null, ct);

    public Task<PipeResponse> GetSchedulesAsync(CancellationToken ct)
        => SendAsync(HttpMethod.Get, "api/kiosk/schedules", null, ct);

    public Task<PipeResponse> GetScreenSignalAsync(string viewId, CancellationToken ct)
        => SendAsync(HttpMethod.Get, $"api/kiosk/screen/{Uri.EscapeDataString(viewId)}", null, ct);

    public async Task<PipeResponse> PostScreenSignalJsonAsync(string viewId, string json, CancellationToken ct)
    {
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, $"api/kiosk/screen/{Uri.EscapeDataString(viewId)}");
            req.Content = new StringContent(json, Encoding.UTF8, "application/json");
            using var resp = await _http.SendAsync(req, ct);
            string raw = await resp.Content.ReadAsStringAsync(ct);
            if (resp.IsSuccessStatusCode)
            {
                using var doc = JsonDocument.Parse(raw);
                return new PipeResponse { Success = true, Data = doc.RootElement.Clone() };
            }
            return new PipeResponse { Success = false, Error = $"Server returned {(int)resp.StatusCode}.", ErrorCode = "HTTP_ERROR" };
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            return new PipeResponse { Success = false, Error = "Unable to reach lab server.", ErrorCode = "OFFLINE" };
        }
    }

    public Task<PipeResponse> RequestPermissionAsync(
        string sessionId,
        string resourceType,
        string reason,
        CancellationToken ct)
        => SendAsync(
            HttpMethod.Post,
            "api/kiosk/permissions/request",
            new { session_id = sessionId, resource_type = resourceType, reason },
            ct);

    public Task<PipeResponse> GetPermissionStatusAsync(string sessionId, CancellationToken ct)
        => SendAsync(
            HttpMethod.Get,
            $"api/kiosk/permissions/status?session_id={Uri.EscapeDataString(sessionId)}",
            null,
            ct);

    public Task<PipeResponse> SendTelemetryJsonAsync(string telemetryJson, CancellationToken ct)
        => SendRawJsonAsync("api/kiosk/telemetry", telemetryJson, ct);

    public Task<PipeResponse> SendAiInspectJsonAsync(string aiInspectJson, CancellationToken ct)
        => SendRawJsonAsync("api/kiosk/ai-inspect", aiInspectJson, ct);

    private async Task<PipeResponse> SendRawJsonAsync(string relativeUrl, string payloadJson, CancellationToken ct)
    {
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, relativeUrl);
            req.Content = new StringContent(payloadJson, Encoding.UTF8, "application/json");
            using var resp = await _http.SendAsync(req, ct);
            string raw = await resp.Content.ReadAsStringAsync(ct);

            if (resp.IsSuccessStatusCode)
            {
                using var doc = JsonDocument.Parse(raw);
                return new PipeResponse { Success = true, Data = doc.RootElement.Clone() };
            }

            return new PipeResponse
            {
                Success = false,
                Error = $"Server returned {(int)resp.StatusCode}.",
                ErrorCode = "HTTP_ERROR",
            };
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            return new PipeResponse
            {
                Success = false,
                Error = "Unable to reach lab server.",
                ErrorCode = "OFFLINE",
            };
        }
    }

    private async Task<PipeResponse> SendAsync(
        HttpMethod method,
        string relativeUrl,
        object? payload,
        CancellationToken ct)
    {
        try
        {
            using var req = new HttpRequestMessage(method, relativeUrl);
            if (payload is not null)
            {
                string body = JsonSerializer.Serialize(payload);
                req.Content = new StringContent(body, Encoding.UTF8, "application/json");
            }

            using var resp = await _http.SendAsync(req, ct);
            string raw = await resp.Content.ReadAsStringAsync(ct);

            if (resp.IsSuccessStatusCode)
            {
                using var doc = JsonDocument.Parse(raw);
                return new PipeResponse
                {
                    Success = true,
                    Data = doc.RootElement.Clone(),
                };
            }

            ApiErrorResponse? apiErr = null;
            try
            {
                apiErr = JsonSerializer.Deserialize<ApiErrorResponse>(raw);
            }
            catch
            {
                // Non-JSON error body
            }

            return new PipeResponse
            {
                Success = false,
                Error = apiErr?.Error ?? $"Server returned {(int)resp.StatusCode}.",
                ErrorCode = apiErr?.Code ?? "HTTP_ERROR",
            };
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            return new PipeResponse
            {
                Success = false,
                Error = "Unable to reach lab server. Check network connection.",
                ErrorCode = "OFFLINE",
            };
        }
    }
}
