using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using PulseRelay.Application.Contracts;
using PulseRelay.Application.Ports;
using PulseRelay.Application.Services;
using PulseRelay.Infrastructure.Messaging;

namespace PulseRelay.Infrastructure.Background;

public sealed class OutboxDispatcherService(
    IServiceScopeFactory scopeFactory,
    ILogger<OutboxDispatcherService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                using var scope = scopeFactory.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<IAppDbContext>();
                var bus = scope.ServiceProvider.GetRequiredService<IMessageBus>();

                var pending = await db.GetPendingOutboxAsync(25, stoppingToken);
                foreach (var item in pending)
                {
                    try
                    {
                        await bus.PublishAsync(item.EventType, item.PayloadJson, stoppingToken);
                        item.MarkProcessed();
                    }
                    catch (Exception ex)
                    {
                        item.MarkFailed(ex.Message);
                        logger.LogWarning(ex, "Failed to dispatch outbox message {OutboxId}", item.Id);
                    }
                }

                if (pending.Count > 0)
                    await db.SaveChangesAsync(stoppingToken);

                var dueRetries = await db.GetDueRetriesIgnoreFiltersAsync(DateTime.UtcNow, 25, stoppingToken);
                foreach (var retry in dueRetries)
                {
                    retry.MarkRetryDispatched();
                    var payload = JsonSerializer.Serialize(new NotificationQueuedEvent(retry.Id, retry.TenantId));
                    await bus.PublishAsync("notification.retry", payload, stoppingToken);
                }

                if (dueRetries.Count > 0)
                    await db.SaveChangesAsync(stoppingToken);
            }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogError(ex, "Error in OutboxDispatcherService loop");
            }

            await Task.Delay(TimeSpan.FromSeconds(1), stoppingToken);
        }
    }
}

public sealed class InProcessQueueConsumerService(
    InProcessQueue queue,
    IServiceScopeFactory scopeFactory,
    ILogger<InProcessQueueConsumerService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await foreach (var envelope in queue.Reader.ReadAllAsync(stoppingToken))
        {
            try
            {
                var evt = JsonSerializer.Deserialize<NotificationQueuedEvent>(envelope.PayloadJson);
                if (evt is null) continue;

                using var scope = scopeFactory.CreateScope();
                var processor = scope.ServiceProvider.GetRequiredService<DeliveryProcessor>();
                await processor.ProcessAsync(evt.NotificationId, stoppingToken);
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Failed processing in-process message {RoutingKey}", envelope.RoutingKey);
            }
        }
    }
}
