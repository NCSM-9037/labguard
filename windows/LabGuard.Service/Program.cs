using LabGuard.Service.Services;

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
