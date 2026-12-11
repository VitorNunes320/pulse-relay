using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Options;
using PulseRelay.Application.Contracts;
using PulseRelay.Application.Services;
using PulseRelay.Infrastructure.Messaging;
using RabbitMQ.Client;
using RabbitMQ.Client.Events;

namespace PulseRelay.Worker;

public sealed class RabbitMqConsumerWorker(
    IOptions<MessagingOptions> options,
    IServiceScopeFactory scopeFactory,
    ILogger<RabbitMqConsumerWorker> logger) : BackgroundService
{
    private readonly MessagingOptions _options = options.Value;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!_options.Provider.Equals("RabbitMQ", StringComparison.OrdinalIgnoreCase))
        {
            logger.LogInformation("Messaging provider is '{Provider}'. RabbitMQ consumer worker is idle.", _options.Provider);
            return;
        }

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                var factory = new ConnectionFactory
                {
                    HostName = _options.HostName,
                    Port = _options.Port,
                    UserName = _options.UserName,
                    Password = _options.Password
                };

                await using var connection = await factory.CreateConnectionAsync(stoppingToken);
                await using var channel = await connection.CreateChannelAsync(cancellationToken: stoppingToken);

                await RabbitMqMessageBus.EnsureTopologyAsync(channel, _options, stoppingToken);
                await channel.BasicQosAsync(0, 10, false, stoppingToken);

                var consumer = new AsyncEventingBasicConsumer(channel);
                consumer.ReceivedAsync += async (_, ea) =>
                {
                    try
                    {
                        var json = Encoding.UTF8.GetString(ea.Body.ToArray());
                        var evt = JsonSerializer.Deserialize<NotificationQueuedEvent>(json);
                        if (evt is not null)
                        {
                            using var scope = scopeFactory.CreateScope();
                            var processor = scope.ServiceProvider.GetRequiredService<DeliveryProcessor>();
                            await processor.ProcessAsync(evt.NotificationId, stoppingToken);
                        }

                        await channel.BasicAckAsync(ea.DeliveryTag, false, stoppingToken);
                    }
                    catch (Exception ex)
                    {
                        logger.LogError(ex, "Error processing RabbitMQ delivery tag {DeliveryTag}", ea.DeliveryTag);
                        await channel.BasicNackAsync(ea.DeliveryTag, false, requeue: false, stoppingToken);
                    }
                };

                await channel.BasicConsumeAsync(_options.QueueName, autoAck: false, consumer: consumer, cancellationToken: stoppingToken);
                logger.LogInformation("RabbitMQ worker listening on queue {Queue}", _options.QueueName);

                await Task.Delay(Timeout.Infinite, stoppingToken);
            }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogWarning(ex, "RabbitMQ connection failed, retrying in 5 seconds...");
                await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);
            }
        }
    }
}
