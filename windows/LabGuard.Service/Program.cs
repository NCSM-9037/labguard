using System.Diagnostics;
using LabGuard.Service.Services;

// Ensure only a single LabGuard.Service instance listens on the named pipe per PC
using var localMutex = new Mutex(true, @"Local\LabGuardServiceSingleInstance", out bool createdLocal);
if (!createdLocal)
{
    return;
}

using var currentProc = Process.GetCurrentProcess();
var existingServiceProcs = Process.GetProcessesByName(currentProc.ProcessName);
bool conflictRunning = false;
foreach (var proc in existingServiceProcs)
{
    try
    {
        if (proc.Id != currentProc.Id &&
            (proc.SessionId == 0 || proc.Id < currentProc.Id))
        {
            conflictRunning = true;
            break;
        }
    }
    catch
    {
        // Ignore exited/inaccessible process
    }
    finally
    {
        proc.Dispose();
    }
}
if (conflictRunning && Environment.UserInteractive)
{
    return;
}

HostApplicationBuilder builder = Host.CreateApplicationBuilder(args);

builder.Services.AddWindowsService(options =>
{
    options.ServiceName = "LabGuard Monitoring Service";
});

var config = ConfigLoader.Load();
builder.Services.AddSingleton(config);
builder.Services.AddSingleton<HttpClient>();
builder.Services.AddSingleton<CloudApiClient>();
builder.Services.AddSingleton<WindowsPolicyManager>();
builder.Services.AddSingleton<WebsiteBlockerManager>();
builder.Services.AddSingleton<OfflineTelemetryQueue>();
builder.Services.AddSingleton<GitHubAutoUpdater>();
builder.Services.AddHostedService<PipeServerWorker>();

IHost host = builder.Build();
await host.RunAsync();
