using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using PulseRelay.Application.Contracts;
using PulseRelay.Domain.Enums;

namespace PulseRelay.IntegrationTests;

public sealed class PulseRelayWebFactory : WebApplicationFactory<Program>
{
    private readonly string _dbPath = Path.Combine(Path.GetTempPath(), $"pulserelay-test-{Guid.NewGuid():N}.db");

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseSetting("Database:Provider", "Sqlite");
        builder.UseSetting("ConnectionStrings:DefaultConnection", $"Data Source={_dbPath}");
        builder.UseSetting("Messaging:Provider", "InProcess");
        builder.UseSetting("Smtp:Enabled", "false");
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        if (File.Exists(_dbPath))
        {
            try { File.Delete(_dbPath); } catch { }
        }
    }
}

public sealed class PulseRelayApiTests(PulseRelayWebFactory factory) : IClassFixture<PulseRelayWebFactory>
{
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
            new RegisterTenantRequest("Tenant Alpha", "Alice", $"alice-{Guid.NewGuid():N}@test.dev", "Pass@1234"));
        regA.EnsureSuccessStatusCode();
        var authA = await regA.Content.ReadFromJsonAsync<AuthResponse>();

        var regB = await client.PostAsJsonAsync("/api/v1/auth/register",
            new RegisterTenantRequest("Tenant Beta", "Bob", $"bob-{Guid.NewGuid():N}@test.dev", "Pass@1234"));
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
    public async Task ApiKeyIngestion_DeduplicatesByIdempotencyKey_AndDeliversViaOutbox()
    {
        var client = factory.CreateClient();

        var reg = await client.PostAsJsonAsync("/api/v1/auth/register",
            new RegisterTenantRequest("Acme Payments", "Carla", $"carla-{Guid.NewGuid():N}@test.dev", "Pass@1234"));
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
