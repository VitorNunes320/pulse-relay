using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Npgsql;
using PulseRelay.Application.Contracts;
using PulseRelay.Domain.Enums;

namespace PulseRelay.IntegrationTests;

public sealed class PulseRelayWebFactory : WebApplicationFactory<Program>
{
    private readonly string _adminConnection;
    private readonly string _testDbName = $"pulserelay_test_{Guid.NewGuid():N}";
    private readonly string _testConnection;

    public PulseRelayWebFactory()
    {
        var config = new ConfigurationBuilder()
            .AddUserSecrets<PulseRelayWebFactory>(optional: true)
            .AddEnvironmentVariables()
            .Build();

        _adminConnection = Environment.GetEnvironmentVariable("PULSERELAY_TEST_CONNECTION")
            ?? config["TestDatabase:AdminConnection"]
            ?? throw new InvalidOperationException(
                "Configure PULSERELAY_TEST_CONNECTION or TestDatabase:AdminConnection user-secret pointing to PostgreSQL.");

        var builder = new NpgsqlConnectionStringBuilder(_adminConnection)
        {
            Database = _testDbName
        };
        _testConnection = builder.ConnectionString;

        using var conn = new NpgsqlConnection(_adminConnection);
        conn.Open();
        using var cmd = new NpgsqlCommand($"CREATE DATABASE \"{_testDbName}\";", conn);
        cmd.ExecuteNonQuery();
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseSetting("ConnectionStrings:DefaultConnection", _testConnection);
        builder.UseSetting("Messaging:Provider", "InProcess");
        builder.UseSetting("Smtp:Enabled", "false");
        builder.UseSetting("RateLimiting:AuthPermitLimit", "200");
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        if (!disposing) return;

        try
        {
            NpgsqlConnection.ClearAllPools();
            using var conn = new NpgsqlConnection(_adminConnection);
            conn.Open();
            using var terminate = new NpgsqlCommand(
                $"SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '{_testDbName}' AND pid <> pg_backend_pid();",
                conn);
            terminate.ExecuteNonQuery();
            using var drop = new NpgsqlCommand($"DROP DATABASE IF EXISTS \"{_testDbName}\";", conn);
            drop.ExecuteNonQuery();
        }
        catch
        {
            // Best-effort cleanup of ephemeral test database
        }
    }
}

public sealed class PulseRelayApiTests(PulseRelayWebFactory factory) : IClassFixture<PulseRelayWebFactory>
{
    private static string NewTestCredential() => $"Test-{Guid.NewGuid():N}";

    [Fact]
    public async Task HealthEndpoint_ReturnsOk()
    {
        var client = factory.CreateClient();
        var res = await client.GetAsync("/health");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
    }

    [Fact]
    public async Task MultiTenantIsolation_TemplatesAreScopedPerTenant()
    {
        var client = factory.CreateClient();

        var regA = await client.PostAsJsonAsync("/api/v1/auth/register",
            new RegisterTenantRequest("Tenant Alpha", "Alice", $"alice-{Guid.NewGuid():N}@test.dev", NewTestCredential()));
        regA.EnsureSuccessStatusCode();
        var authA = await regA.Content.ReadFromJsonAsync<AuthResponse>();

        var regB = await client.PostAsJsonAsync("/api/v1/auth/register",
            new RegisterTenantRequest("Tenant Beta", "Bob", $"bob-{Guid.NewGuid():N}@test.dev", NewTestCredential()));
        regB.EnsureSuccessStatusCode();
        var authB = await regB.Content.ReadFromJsonAsync<AuthResponse>();

        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", authA!.AccessToken);
        var createRes = await client.PostAsJsonAsync("/api/v1/templates",
            new UpsertTemplateRequest("welcome-alpha", "Welcome", NotificationChannel.Email, "Hi {{name}}", "Body {{name}}"));
        Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);

        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", authB!.AccessToken);
        var listB = await client.GetFromJsonAsync<List<TemplateDto>>("/api/v1/templates");
        Assert.NotNull(listB);
        Assert.DoesNotContain(listB, t => t.Code == "welcome-alpha");
    }

    [Fact]
    public async Task Register_WithSampleData_CreatesTemplatesAndOneDeadLetteredDelivery()
    {
        var client = factory.CreateClient();

        var reg = await client.PostAsJsonAsync("/api/v1/auth/register",
            new RegisterTenantRequest("Sample Co", "Sam", $"sam-{Guid.NewGuid():N}@test.dev", NewTestCredential(), IncludeSampleData: true));
        reg.EnsureSuccessStatusCode();
        var auth = await reg.Content.ReadFromJsonAsync<AuthResponse>();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth!.AccessToken);

        var templates = await client.GetFromJsonAsync<List<TemplateDto>>("/api/v1/templates");
        Assert.Equal(3, templates!.Count);

        var metrics = await client.GetFromJsonAsync<DashboardMetricsDto>("/api/v1/notifications/metrics");
        Assert.Equal(4, metrics!.TotalNotifications);
        Assert.Equal(1, metrics.DeadLetteredCount);
    }

    [Fact]
    public async Task ApiKeyIngestion_DeduplicatesByIdempotencyKey_AndDeliversViaOutbox()
    {
        var client = factory.CreateClient();

        var reg = await client.PostAsJsonAsync("/api/v1/auth/register",
            new RegisterTenantRequest("Acme Payments", "Carla", $"carla-{Guid.NewGuid():N}@test.dev", NewTestCredential()));
        reg.EnsureSuccessStatusCode();
        var auth = await reg.Content.ReadFromJsonAsync<AuthResponse>();

        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth!.AccessToken);
        var keyRes = await client.PostAsJsonAsync("/api/v1/api-keys", new CreateApiKeyRequest("Checkout API"));
        keyRes.EnsureSuccessStatusCode();
        var keyData = await keyRes.Content.ReadFromJsonAsync<CreateApiKeyResponse>();

        var apiKeyClient = factory.CreateClient();
        apiKeyClient.DefaultRequestHeaders.Add("X-Api-Key", keyData!.RawKey);

        var idempotencyKey = $"order-{Guid.NewGuid():N}";
        var req = new EnqueueNotificationRequest(
            null,
            NotificationChannel.InApp,
            "user-99",
            "Order confirmed",
            "Order #99 paid successfully",
            null,
            idempotencyKey);

        var first = await apiKeyClient.PostAsJsonAsync("/api/v1/notifications", req);
        Assert.Equal(HttpStatusCode.Accepted, first.StatusCode);
        var firstBody = await first.Content.ReadFromJsonAsync<EnqueueNotificationResponse>();
        Assert.False(firstBody!.Deduplicated);

        var second = await apiKeyClient.PostAsJsonAsync("/api/v1/notifications", req);
        Assert.Equal(HttpStatusCode.OK, second.StatusCode);
        var secondBody = await second.Content.ReadFromJsonAsync<EnqueueNotificationResponse>();
        Assert.True(secondBody!.Deduplicated);
        Assert.Equal(firstBody.NotificationId, secondBody.NotificationId);

        // Wait briefly for Outbox + InProcess worker to deliver
        NotificationDto? delivered = null;
        for (var i = 0; i < 15; i++)
        {
            var list = await client.GetFromJsonAsync<List<NotificationDto>>("/api/v1/notifications");
            delivered = list?.FirstOrDefault(n => n.Id == firstBody.NotificationId && n.Status == "Delivered");
            if (delivered is not null) break;
            await Task.Delay(300);
        }

        Assert.NotNull(delivered);
        Assert.Equal(1, delivered!.AttemptCount);
    }
}
