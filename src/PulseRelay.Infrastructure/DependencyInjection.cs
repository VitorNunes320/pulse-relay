using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using PulseRelay.Application.Ports;
using PulseRelay.Application.Services;
using PulseRelay.Domain.Entities;
using PulseRelay.Domain.Enums;
using PulseRelay.Infrastructure.Background;
using PulseRelay.Infrastructure.Messaging;
using PulseRelay.Infrastructure.Persistence;
using PulseRelay.Infrastructure.Security;
using PulseRelay.Infrastructure.Senders;

namespace PulseRelay.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddPulseRelayInfrastructure(
        this IServiceCollection services,
        IConfiguration configuration,
        bool includeHostedServices = true)
    {
        services.Configure<JwtOptions>(configuration.GetSection(JwtOptions.SectionName));
        services.Configure<MessagingOptions>(configuration.GetSection(MessagingOptions.SectionName));
        services.Configure<SmtpOptions>(configuration.GetSection(SmtpOptions.SectionName));

        services.AddScoped<ITenantContext, TenantContext>();
        services.AddSingleton<IPasswordHasher, Pbkdf2PasswordHasher>();
        services.AddSingleton<ITokenService, JwtTokenService>();

        var connectionString = configuration.GetConnectionString("DefaultConnection");
        if (string.IsNullOrWhiteSpace(connectionString))
            throw new InvalidOperationException(
                "ConnectionStrings:DefaultConnection is required. Configure a PostgreSQL connection string via environment variables or dotnet user-secrets.");

        services.AddDbContext<PulseRelayDbContext>(options =>
            options.UseNpgsql(connectionString));

        services.AddScoped<IAppDbContext>(sp => sp.GetRequiredService<PulseRelayDbContext>());

        services.AddHttpClient("WebhookSender", client =>
        {
            client.Timeout = TimeSpan.FromSeconds(10);
        }).ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler
        {
            AllowAutoRedirect = false
        });

        services.AddScoped<INotificationSender, EmailNotificationSender>();
        services.AddScoped<INotificationSender, WebhookNotificationSender>();
        services.AddScoped<INotificationSender, InAppNotificationSender>();

        services.AddScoped<AuthService>();
        services.AddScoped<NotificationService>();
        services.AddScoped<DeliveryProcessor>();

        var messagingProvider = configuration["Messaging:Provider"] ?? "InProcess";
        if (messagingProvider.Equals("RabbitMQ", StringComparison.OrdinalIgnoreCase))
        {
            services.AddSingleton<IMessageBus, RabbitMqMessageBus>();
        }
        else
        {
            services.AddSingleton<InProcessQueue>();
            services.AddSingleton<IMessageBus, InProcessMessageBus>();
            if (includeHostedServices)
                services.AddHostedService<InProcessQueueConsumerService>();
        }

        if (includeHostedServices)
            services.AddHostedService<OutboxDispatcherService>();

        return services;
    }

    public static async Task InitializeAndSeedAsync(this IServiceProvider services)
    {
        using var scope = services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<PulseRelayDbContext>();
        await db.Database.EnsureCreatedAsync();

        var config = scope.ServiceProvider.GetRequiredService<IConfiguration>();
        var seedEmail = config["Seed:DemoEmail"];
        var seedPassword = config["Seed:DemoPassword"];
        if (string.IsNullOrWhiteSpace(seedEmail) || string.IsNullOrWhiteSpace(seedPassword))
            return;

        if (await db.TenantSet.AnyAsync())
            return;

        var hasher = scope.ServiceProvider.GetRequiredService<IPasswordHasher>();
        var tokens = scope.ServiceProvider.GetRequiredService<ITokenService>();

        var signingSecret = $"whsec_{Convert.ToHexString(System.Security.Cryptography.RandomNumberGenerator.GetBytes(24)).ToLowerInvariant()}";
        var tenant = new Tenant("Acme Logistics", "acme-logistics", signingSecret);
        var admin = new AppUser(tenant.Id, "Workspace Admin", seedEmail, hasher.Hash(seedPassword), UserRole.Admin);
        var (_, prefix, keyHash) = tokens.GenerateApiKey();
        var apiKey = new ApiKey(tenant.Id, "Production Backend Service", prefix, keyHash);

        var t1 = new NotificationTemplate(
            tenant.Id,
            "order-shipped",
            "Order Shipped Email",
            NotificationChannel.Email,
            "Order #{{orderId}} has shipped",
            "Hi {{customerName}}, your order #{{orderId}} is on the way via {{carrier}}.");

        var t2 = new NotificationTemplate(
            tenant.Id,
            "payment-confirmed-webhook",
            "Payment Confirmed Webhook",
            NotificationChannel.Webhook,
            "payment.confirmed",
            "{\"event\":\"payment.confirmed\",\"orderId\":\"{{orderId}}\",\"amount\":\"{{amount}}\"}");

        var t3 = new NotificationTemplate(
            tenant.Id,
            "system-alert-inapp",
            "System Alert In-App",
            NotificationChannel.InApp,
            "Action Required",
            "Invoice {{invoiceCode}} is ready for review.");

        var sample1 = new NotificationMessage(
            tenant.Id, t1.Id, "seed-order-1001", NotificationChannel.Email,
            "ana.silva@example.com", "Order #1001 has shipped",
            "Hi Ana, your order #1001 is on the way via Express.", "{\"orderId\":\"1001\"}");
        sample1.RecordSuccess(250, 42, "SMTP 250 OK");

        var sample2 = new NotificationMessage(
            tenant.Id, t2.Id, "seed-webhook-2001", NotificationChannel.Webhook,
            "https://simulate.pulserelay.local/hooks/orders", "payment.confirmed",
            "{\"event\":\"payment.confirmed\",\"orderId\":\"2001\",\"amount\":\"249.90\"}", "{\"orderId\":\"2001\"}");
        sample2.RecordSuccess(200, 68, "200 OK");

        var sample3 = new NotificationMessage(
            tenant.Id, t2.Id, "seed-webhook-dlq-3001", NotificationChannel.Webhook,
            "https://simulate.pulserelay.local/hooks/fail", "payment.confirmed",
            "{\"event\":\"payment.confirmed\",\"orderId\":\"3001\",\"amount\":\"99.00\"}", "{\"orderId\":\"3001\"}");
        sample3.RecordFailure("503 Service Unavailable", 503, 120);
        sample3.RecordFailure("503 Service Unavailable", 503, 145);
        sample3.RecordFailure("503 Service Unavailable", 503, 130);

        db.AddRange(tenant, admin, apiKey, t1, t2, t3, sample1, sample2, sample3);
        await db.SaveChangesAsync();
    }
}
