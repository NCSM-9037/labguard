using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Threading;
using LabGuard.Kiosk.Services;
using LabGuard.Shared.Models;

namespace LabGuard.Kiosk;

public partial class PermissionRequestWindow : Window
{
    private readonly PipeClient _pipe;
    private readonly string _sessionId;
    private readonly DispatcherTimer _pollTimer;

    public PermissionRequestWindow(PipeClient pipe, string sessionId, string? defaultResourceType = null)
    {
        InitializeComponent();
        _pipe = pipe;
        _sessionId = sessionId;

        if (!string.IsNullOrEmpty(defaultResourceType))
        {
            foreach (ComboBoxItem item in ResourceBox.Items)
            {
                if (string.Equals(item.Tag?.ToString(), defaultResourceType, StringComparison.OrdinalIgnoreCase))
                {
                    ResourceBox.SelectedItem = item;
                    break;
                }
            }
        }

        _pollTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(3) };
        _pollTimer.Tick += async (_, _) => await RefreshStatusAsync();
        Loaded += async (_, _) =>
        {
            await RefreshStatusAsync();
            _pollTimer.Start();
        };
        Closed += (_, _) => _pollTimer.Stop();
    }

    private async void SubmitBtn_Click(object sender, RoutedEventArgs e)
    {
        string reason = ReasonBox.Text.Trim();
        if (reason.Length < 3)
        {
            FeedbackText.Text = "Please enter a brief reason (at least 3 characters).";
            return;
        }

        string resourceType = (ResourceBox.SelectedItem as ComboBoxItem)?.Tag?.ToString() ?? "task_manager";
        SubmitBtn.IsEnabled = false;
        FeedbackText.Text = "Sending request...";

        var resp = await _pipe.SendAsync(new PipeRequest
        {
            Action = "request_permission",
            SessionId = _sessionId,
            ResourceType = resourceType,
            Reason = reason,
        });

        SubmitBtn.IsEnabled = true;
        if (!resp.Success)
        {
            FeedbackText.Text = resp.Error ?? "Could not submit request.";
            return;
        }

        ReasonBox.Text = string.Empty;
        FeedbackText.Text = "Request sent! Waiting for Administrator approval...";
        await RefreshStatusAsync();
    }

    private async Task RefreshStatusAsync()
    {
        var resp = await _pipe.SendAsync(new PipeRequest
        {
            Action = "get_permissions",
            SessionId = _sessionId,
        });

        if (!resp.Success || resp.Data is null) return;
        if (!resp.Data.Value.TryGetProperty("requests", out var reqsEl) ||
            reqsEl.ValueKind != JsonValueKind.Array)
        {
            return;
        }

        StatusList.Items.Clear();
        foreach (var item in reqsEl.EnumerateArray())
        {
            string res = item.TryGetProperty("resource_type", out var r) ? r.GetString() ?? "" : "";
            string status = item.TryGetProperty("status", out var s) ? s.GetString() ?? "" : "";
            string? exp = item.TryGetProperty("expires_at", out var ex) && ex.ValueKind == JsonValueKind.String
                ? ex.GetString()
                : null;

            string line = $"[{status.ToUpperInvariant()}] {res}";
            if (status == "approved" && DateTimeOffset.TryParse(exp, out var expDt))
            {
                var left = expDt - DateTimeOffset.UtcNow;
                int mins = Math.Max(0, (int)Math.Ceiling(left.TotalMinutes));
                line += $" ({mins}m left)";
            }

            StatusList.Items.Add(line);
        }
    }
}
