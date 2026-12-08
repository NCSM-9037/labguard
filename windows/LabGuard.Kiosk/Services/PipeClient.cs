using System.IO;
using System.IO.Pipes;
using System.Text;
using System.Text.Json;
using LabGuard.Shared;
using LabGuard.Shared.Models;

namespace LabGuard.Kiosk.Services;

public sealed class PipeClient
{
    public async Task<PipeResponse> SendAsync(PipeRequest request, CancellationToken ct = default)
    {
        try
        {
            using var client = new NamedPipeClientStream(
                ".",
                LabGuardConstants.PipeName,
                PipeDirection.InOut,
                PipeOptions.Asynchronous);

            await client.ConnectAsync(3000, ct);

            using var reader = new StreamReader(client, Encoding.UTF8, leaveOpen: true);
            await using var writer = new StreamWriter(client, Encoding.UTF8, leaveOpen: true)
            {
                AutoFlush = true
            };

            await writer.WriteLineAsync(JsonSerializer.Serialize(request));
            string? line = await reader.ReadLineAsync(ct);

            if (string.IsNullOrWhiteSpace(line))
            {
                return new PipeResponse
                {
                    Success = false,
                    Error = "Empty response from LabGuard Service.",
                    ErrorCode = "EMPTY_RESPONSE"
                };
            }

            return JsonSerializer.Deserialize<PipeResponse>(line) ?? new PipeResponse
            {
                Success = false,
                Error = "Invalid response from LabGuard Service.",
                ErrorCode = "INVALID_RESPONSE"
            };
        }
        catch (TimeoutException)
        {
            return new PipeResponse
            {
                Success = false,
                Error = "LabGuard Monitoring Service is not running.",
                ErrorCode = "SERVICE_UNAVAILABLE"
            };
        }
        catch (Exception ex)
        {
            return new PipeResponse
            {
                Success = false,
                Error = $"Service connection error: {ex.Message}",
                ErrorCode = "IPC_ERROR"
            };
        }
    }
}
