using PulseRelay.Infrastructure;
using PulseRelay.Worker;

var builder = Host.CreateApplicationBuilder(args);

builder.Services.AddPulseRelayInfrastructure(builder.Configuration, includeHostedServices: false);
builder.Services.AddHostedService<RabbitMqConsumerWorker>();

var host = builder.Build();
await host.Services.InitializeAndSeedAsync();
await host.RunAsync();
