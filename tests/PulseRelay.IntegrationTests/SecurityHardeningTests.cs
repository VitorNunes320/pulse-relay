using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.IdentityModel.Tokens;
using PulseRelay.Application.Contracts;
using PulseRelay.Domain.Enums;

namespace PulseRelay.IntegrationTests;

public sealed class SecurityHardeningTests(PulseRelayWebFactory factory) : IClassFixture<PulseRelayWebFactory>
{
    private static string NewTestCredential() => $"Test-{Guid.NewGuid():N}";

    private async Task<(AuthResponse Auth, HttpClient Client)> RegisterTenantAsync(string namePrefix)
    {
        var client = factory.CreateClient();
        var reg = await client.PostAsJsonAsync("/api/v1/auth/register",
            new RegisterTenantRequest(
                $"{namePrefix} {Guid.NewGuid():N}"[..24],
                $"{namePrefix} Admin",
                $"{namePrefix.ToLowerInvariant()}-{Guid.NewGuid():N}@test.dev",
                NewTestCredential()));
        reg.EnsureSuccessStatusCode();
        var auth = (await reg.Content.ReadFromJsonAsync<AuthResponse>())!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken);
        return (auth, client);
    }

    [Fact]
    public async Task SecurityHeaders_ArePresentOnResponses()
    {
        var client = factory.CreateClient();
        var res = await client.GetAsync("/health");

        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.Equal("nosniff", res.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.Equal("DENY", res.Headers.GetValues("X-Frame-Options").Single());
        Assert.Equal("no-referrer", res.Headers.GetValues("Referrer-Policy").Single());
        Assert.True(res.Headers.Contains("Permissions-Policy"));
    }

    [Fact]
    public async Task Register_RejectsShortPassword()
    {
        var client = factory.CreateClient();
        var res = await client.PostAsJsonAsync("/api/v1/auth/register",
            new RegisterTenantRequest("Short Pass Co", "User", $"short-{Guid.NewGuid():N}@test.dev", "12345"));

        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [Theory]
    [InlineData("http://127.0.0.1:5050/health")]
    [InlineData("http://169.254.169.254/latest/meta-data/")]
    [InlineData("http://10.0.0.1/internal")]
    [InlineData("http://localhost:8080/hook")]
    [InlineData("file:///etc/passwd")]
    public async Task WebhookIngestion_BlocksSsrfTargets(string blockedUrl)
    {
        var (_, client) = await RegisterTenantAsync("SsrfGuard");

        var res = await client.PostAsJsonAsync("/api/v1/notifications",
            new EnqueueNotificationRequest(
                null,
                NotificationChannel.Webhook,
                blockedUrl,
                "ssrf.test",
                "{\"test\":true}",
                null,
                $"ssrf-{Guid.NewGuid():N}"));

        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [Fact]
    public async Task ApiKeyScopeIsolation_AllowsIngestion_BlocksManagementEndpoints()
    {
        var (_, adminClient) = await RegisterTenantAsync("ScopeIso");

        var keyRes = await adminClient.PostAsJsonAsync("/api/v1/api-keys", new CreateApiKeyRequest("Ingestion Only"));
        keyRes.EnsureSuccessStatusCode();
        var createdKey = (await keyRes.Content.ReadFromJsonAsync<CreateApiKeyResponse>())!;

        var apiKeyClient = factory.CreateClient();
        apiKeyClient.DefaultRequestHeaders.Add("X-Api-Key", createdKey.RawKey);

        // Allowed: enqueue notifications
        var enqueueRes = await apiKeyClient.PostAsJsonAsync("/api/v1/notifications",
            new EnqueueNotificationRequest(
                null, NotificationChannel.InApp, "user-1", "Hi", "Body", null, $"scope-{Guid.NewGuid():N}"));
        Assert.Equal(HttpStatusCode.Accepted, enqueueRes.StatusCode);

        // Forbidden: management & secret endpoints
        Assert.Equal(HttpStatusCode.Forbidden, (await apiKeyClient.GetAsync("/api/v1/api-keys")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await apiKeyClient.GetAsync("/api/v1/api-keys/tenant-settings")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,
            (await apiKeyClient.PostAsJsonAsync("/api/v1/api-keys", new CreateApiKeyRequest("Escalated"))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,
            (await apiKeyClient.PostAsJsonAsync("/api/v1/templates",
                new UpsertTemplateRequest("hacked", "Hacked", NotificationChannel.Email, "S", "B"))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,
            (await apiKeyClient.PostAsync($"/api/v1/notifications/{Guid.NewGuid()}/replay", null)).StatusCode);

        // Revoking the key immediately blocks ingestion
        var revokeRes = await adminClient.DeleteAsync($"/api/v1/api-keys/{createdKey.Id}");
        Assert.Equal(HttpStatusCode.NoContent, revokeRes.StatusCode);

        var afterRevoke = await apiKeyClient.PostAsJsonAsync("/api/v1/notifications",
            new EnqueueNotificationRequest(
                null, NotificationChannel.InApp, "user-2", "Hi", "Body", null, $"revoked-{Guid.NewGuid():N}"));
        Assert.Equal(HttpStatusCode.Unauthorized, afterRevoke.StatusCode);
    }

    [Fact]
    public async Task CrossTenantIsolation_PreventsModifyingOtherTenantResources()
    {
        var (_, clientA) = await RegisterTenantAsync("IsoA");
        var (_, clientB) = await RegisterTenantAsync("IsoB");

        var tplRes = await clientA.PostAsJsonAsync("/api/v1/templates",
            new UpsertTemplateRequest("tenant-a-only", "Private", NotificationChannel.Email, "Subj", "Body"));
        tplRes.EnsureSuccessStatusCode();
        var tplA = (await tplRes.Content.ReadFromJsonAsync<TemplateDto>())!;

        var keyRes = await clientA.PostAsJsonAsync("/api/v1/api-keys", new CreateApiKeyRequest("Tenant A Key"));
        keyRes.EnsureSuccessStatusCode();
        var keyA = (await keyRes.Content.ReadFromJsonAsync<CreateApiKeyResponse>())!;

        var notifRes = await clientA.PostAsJsonAsync("/api/v1/notifications",
            new EnqueueNotificationRequest(
                null, NotificationChannel.InApp, "user-a", "A", "Secret", null, $"iso-{Guid.NewGuid():N}"));
        notifRes.EnsureSuccessStatusCode();
        var notifA = (await notifRes.Content.ReadFromJsonAsync<EnqueueNotificationResponse>())!;

        // Tenant B cannot update A's template, revoke A's API key, or replay A's notification
        var updateTpl = await clientB.PutAsJsonAsync($"/api/v1/templates/{tplA.Id}",
            new UpsertTemplateRequest("tenant-a-only", "Hijacked", NotificationChannel.Email, "X", "Y"));
        Assert.Equal(HttpStatusCode.NotFound, updateTpl.StatusCode);

        var revokeKey = await clientB.DeleteAsync($"/api/v1/api-keys/{keyA.Id}");
        Assert.Equal(HttpStatusCode.NotFound, revokeKey.StatusCode);

        var replayNotif = await clientB.PostAsync($"/api/v1/notifications/{notifA.NotificationId}/replay", null);
        Assert.Equal(HttpStatusCode.NotFound, replayNotif.StatusCode);
    }

    [Fact]
    public async Task RefreshToken_RotatesAndRejectsReuse()
    {
        var (auth, _) = await RegisterTenantAsync("RefreshRot");
        var anonClient = factory.CreateClient();

        var refresh1 = await anonClient.PostAsJsonAsync("/api/v1/auth/refresh",
            new RefreshTokenRequest(auth.RefreshToken));
        Assert.Equal(HttpStatusCode.OK, refresh1.StatusCode);
        var rotated = (await refresh1.Content.ReadFromJsonAsync<AuthResponse>())!;
        Assert.NotEqual(auth.RefreshToken, rotated.RefreshToken);

        // Reusing the old refresh token must fail
        var replayOld = await anonClient.PostAsJsonAsync("/api/v1/auth/refresh",
            new RefreshTokenRequest(auth.RefreshToken));
        Assert.Equal(HttpStatusCode.Unauthorized, replayOld.StatusCode);
    }

    [Fact]
    public async Task JwtValidation_RejectsTamperedAlgNoneWrongKeyAlgConfusionAndExpiredTokens()
    {
        var (auth, _) = await RegisterTenantAsync("JwtDefense");
        var parts = auth.AccessToken.Split('.');
        Assert.Equal(3, parts.Length);

        // 1. Tampered payload (altered tenant_id with original signature)
        var payloadJson = Encoding.UTF8.GetString(Base64UrlEncoder.DecodeBytes(parts[1]));
        var tamperedPayloadJson = payloadJson.Replace(auth.TenantId.ToString(), Guid.NewGuid().ToString());
        var tamperedToken = $"{parts[0]}.{Base64UrlEncoder.Encode(tamperedPayloadJson)}.{parts[2]}";

        // 2. alg: "none" unsigned token
        var noneHeader = Base64UrlEncoder.Encode(JsonSerializer.Serialize(new { alg = "none", typ = "JWT" }));
        var algNoneToken = $"{noneHeader}.{parts[1]}.";

        // 3. Valid structure signed with an attacker-controlled key
        var attackerKey = new SymmetricSecurityKey(RandomNumberGenerator.GetBytes(48));
        var wrongKeyToken = new JwtSecurityTokenHandler().WriteToken(new JwtSecurityToken(
            issuer: "PulseRelay",
            audience: "PulseRelay.Client",
            claims: [new Claim("tenant_id", auth.TenantId.ToString()), new Claim(ClaimTypes.Role, "Admin")],
            expires: DateTime.UtcNow.AddMinutes(30),
            signingCredentials: new SigningCredentials(attackerKey, SecurityAlgorithms.HmacSha256)));

        // 4. Algorithm confusion (HS384 instead of pinned HS256)
        var hs384Token = new JwtSecurityTokenHandler().WriteToken(new JwtSecurityToken(
            issuer: "PulseRelay",
            audience: "PulseRelay.Client",
            claims: [new Claim("tenant_id", auth.TenantId.ToString()), new Claim(ClaimTypes.Role, "Admin")],
            expires: DateTime.UtcNow.AddMinutes(30),
            signingCredentials: new SigningCredentials(attackerKey, SecurityAlgorithms.HmacSha384)));

        // 5. Expired token with wrong issuer
        var expiredWrongIssuerToken = new JwtSecurityTokenHandler().WriteToken(new JwtSecurityToken(
            issuer: "EvilIssuer",
            audience: "PulseRelay.Client",
            claims: [new Claim("tenant_id", auth.TenantId.ToString())],
            notBefore: DateTime.UtcNow.AddHours(-2),
            expires: DateTime.UtcNow.AddHours(-1),
            signingCredentials: new SigningCredentials(attackerKey, SecurityAlgorithms.HmacSha256)));

        foreach (var badToken in new[] { tamperedToken, algNoneToken, wrongKeyToken, hs384Token, expiredWrongIssuerToken })
        {
            var client = factory.CreateClient();
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", badToken);
            var res = await client.GetAsync("/api/v1/templates");
            Assert.Equal(HttpStatusCode.Unauthorized, res.StatusCode);
        }
    }
}
