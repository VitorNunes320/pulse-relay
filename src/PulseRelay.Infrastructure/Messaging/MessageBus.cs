using System.Text;
using System.Threading.Channels;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using PulseRelay.Application.Ports;
using RabbitMQ.Client;

namespace PulseRelay.Infrastructure.Messaging;

public sealed class MessagingOptions
{
    public const string SectionName = "Messaging";
    public string Provider { get; set; } = "InProcess"; // "RabbitMQ" or "InProcess"
    public string HostName { get; set; } = "localhost";
    public int Port { get; set; } = 5672;
    public string UserName { get; set; } = "guest";
    public string Password { get; set; } = "guest";
    public string ExchangeName { get; set; } = "pulserelay.events";
    public string QueueName { get; set; } = "pulserelay.notifications";
    public string DeadLetterExchange { get; set; } = "pulserelay.dlx";
    public string DeadLetterQueue { get; set; } = "pulserelay.notifications.dlq";
}

public sealed record BusEnvelope(string RoutingKey, string PayloadJson);

public sealed class InProcessQueue
{
    private readonly Channel<BusEnvelope> _channel = Channel.CreateUnbounded<BusEnvelope>();
    public ChannelWriter<BusEnvelope> Writer => _channel.Writer;
    public ChannelReader<BusEnvelope> Reader => _channel.Reader;
}

public sealed class InProcessMessageBus(InProcessQueue queue) : IMessageBus
{
    public async Task PublishAsync(string routingKey, string payloadJson, CancellationToken ct = default)
    {
        await queue.Writer.WriteAsync(new BusEnvelope(routingKey, payloadJson), ct);
    }
}

public sealed class RabbitMqMessageBus(
    IOptions<MessagingOptions> options,
    ILogger<RabbitMqMessageBus> logger) : IMessageBus
{
    private readonly MessagingOptions _options = options.Value;

    public async Task PublishAsync(string routingKey, string payloadJson, CancellationToken ct = default)
    {
        var factory = new ConnectionFactory
        {
            HostName = _options.HostName,
            Port = _options.Port,
            UserName = _options.UserName,
            Password = _options.Password
        };

        await using var connection = await factory.CreateConnectionAsync(ct);
        await using var channel = await connection.CreateChannelAsync(cancellationToken: ct);

        await EnsureTopologyAsync(channel, _options, ct);

        var body = Encoding.UTF8.GetBytes(payloadJson);
        var props = new BasicProperties
        {
            Persistent = true,
            ContentType = "application/json"
        };

        await channel.BasicPublishAsync(
            exchange: _options.ExchangeName,
            routingKey: routingKey,
            mandatory: false,
            basicProperties: props,
            body: body,
            cancellationToken: ct);

        logger.LogInformation("Published message to RabbitMQ exchange {Exchange} with routing key {RoutingKey}",
            _options.ExchangeName, routingKey);
    }

    public static async Task EnsureTopologyAsync(IChannel channel, MessagingOptions options, CancellationToken ct)
    {
        await channel.ExchangeDeclareAsync(options.DeadLetterExchange, ExchangeType.Direct, durable: true, cancellationToken: ct);
        await channel.QueueDeclareAsync(options.DeadLetterQueue, durable: true, exclusive: false, autoDelete: false, cancellationToken: ct);
        await channel.QueueBindAsync(options.DeadLetterQueue, options.DeadLetterExchange, options.DeadLetterQueue, cancellationToken: ct);

        await channel.ExchangeDeclareAsync(options.ExchangeName, ExchangeType.Topic, durable: true, cancellationToken: ct);
        var queueArgs = new Dictionary<string, object?>
        {
            ["x-dead-letter-exchange"] = options.DeadLetterExchange,
            ["x-dead-letter-routing-key"] = options.DeadLetterQueue
        };
        await channel.QueueDeclareAsync(options.QueueName, durable: true, exclusive: false, autoDelete: false, arguments: queueArgs, cancellationToken: ct);
        await channel.QueueBindAsync(options.QueueName, options.ExchangeName, "notification.*", cancellationToken: ct);
    }
}
