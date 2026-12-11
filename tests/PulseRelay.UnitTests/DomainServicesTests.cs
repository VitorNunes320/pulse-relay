using PulseRelay.Domain.Entities;
using PulseRelay.Domain.Enums;
using PulseRelay.Domain.Services;
using PulseRelay.Infrastructure.Security;

namespace PulseRelay.UnitTests;

public sealed class DomainServicesTests
{
    [Fact]
    public void TemplateRenderer_ReplacesVariablesAndPreservesUnknown()
    {
        var template = "Hello {{customerName}}, order #{{orderId}} status: {{unknown}}";
        var vars = new Dictionary<string, string>
        {
            ["customerName"] = "Maria",
            ["orderId"] = "4092"
        };

        var rendered = TemplateRenderer.Render(template, vars);

        Assert.Equal("Hello Maria, order #4092 status: {{unknown}}", rendered);
    }

    [Fact]
    public void TemplateRenderer_ExtractsDistinctVariables()
    {
        var template = "Hi {{name}}, your code is {{code}}. Repeat: {{name}}.";
        var vars = TemplateRenderer.ExtractVariables(template);

        Assert.Equal(2, vars.Count);
        Assert.Contains("name", vars);
        Assert.Contains("code", vars);
    }

    [Fact]
    public void WebhookSigner_ValidatesAuthenticSignatureAndRejectsTampering()
    {
        const string secret = "whsec_test_123456";
        const string timestamp = "1735000000";
        const string payload = "{\"event\":\"payment.confirmed\",\"amount\":150}";

        var sig = WebhookSigner.ComputeSignature(secret, timestamp, payload);

        Assert.StartsWith("sha256=", sig);
        Assert.True(WebhookSigner.VerifySignature(secret, timestamp, payload, sig));
        Assert.False(WebhookSigner.VerifySignature(secret, timestamp, payload + " ", sig));
        Assert.False(WebhookSigner.VerifySignature("wrong-secret", timestamp, payload, sig));
    }

    [Fact]
    public void NotificationMessage_TransitionsToDeadLetterAfterMaxAttempts_AndSupportsReplay()
    {
        var msg = new NotificationMessage(
            Guid.NewGuid(), null, "idem-1", NotificationChannel.Webhook,
            "https://example.com/hook", "test", "{}", "{}");

        Assert.Equal(NotificationStatus.Queued, msg.Status);

        msg.RecordFailure("timeout", 504, 100);
        Assert.Equal(NotificationStatus.Retrying, msg.Status);
        Assert.NotNull(msg.NextRetryAtUtc);

        msg.RecordFailure("timeout", 504, 110);
        Assert.Equal(NotificationStatus.Retrying, msg.Status);

        msg.RecordFailure("timeout", 504, 120);
        Assert.Equal(NotificationStatus.DeadLettered, msg.Status);
        Assert.Null(msg.NextRetryAtUtc);
        Assert.Equal(3, msg.Attempts.Count);

        msg.RequeueForManualReplay();
        Assert.Equal(NotificationStatus.Queued, msg.Status);
        Assert.Equal(0, msg.AttemptCount);

        msg.RecordSuccess(200, 35, "OK");
        Assert.Equal(NotificationStatus.Delivered, msg.Status);
        Assert.NotNull(msg.DeliveredAtUtc);
    }

    [Fact]
    public void PasswordHasher_HashesWithUniqueSaltAndVerifies()
    {
        var hasher = new Pbkdf2PasswordHasher();
        var hash1 = hasher.Hash("StrongPass@2026");
        var hash2 = hasher.Hash("StrongPass@2026");

        Assert.NotEqual(hash1, hash2);
        Assert.True(hasher.Verify("StrongPass@2026", hash1));
        Assert.False(hasher.Verify("WrongPass", hash1));
    }
}
