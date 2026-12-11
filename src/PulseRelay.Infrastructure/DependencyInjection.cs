using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using PulseRelay.Application.Ports;
using PulseRelay.Application.Services;
using PulseRelay.Domain.Entities;
using PulseRelay.Domain.Enums;
using PulseRelay.Domain.Services;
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

        db.AddRange(tenant, admin, apiKey);
        db.AddRange(SampleWorkspace.Build(tenant.Id));
        await db.SaveChangesAsync();
    }
}
