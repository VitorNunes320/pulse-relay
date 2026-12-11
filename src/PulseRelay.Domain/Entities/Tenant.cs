namespace PulseRelay.Domain.Entities;

public interface ITenantScoped
{
    Guid TenantId { get; }
}

public sealed class Tenant
{
    public Guid Id { get; private set; } = Guid.NewGuid();
    public string Name { get; private set; } = string.Empty;
    public string Slug { get; private set; } = string.Empty;
    public string WebhookSigningSecret { get; private set; } = string.Empty;
    public int RateLimitPerMinute { get; private set; } = 120;
    public DateTime CreatedAtUtc { get; private set; } = DateTime.UtcNow;

    private Tenant() { }

    public Tenant(string name, string slug, string webhookSigningSecret, int rateLimitPerMinute = 120)
    {
        if (string.IsNullOrWhiteSpace(name))
            throw new ArgumentException("Tenant name is required.", nameof(name));
        if (string.IsNullOrWhiteSpace(slug))
            throw new ArgumentException("Tenant slug is required.", nameof(slug));

        Name = name.Trim();
        Slug = slug.Trim().ToLowerInvariant();
        WebhookSigningSecret = webhookSigningSecret;
        RateLimitPerMinute = Math.Clamp(rateLimitPerMinute, 10, 10000);
    }

    public void RotateWebhookSecret(string newSecret)
    {
        if (string.IsNullOrWhiteSpace(newSecret))
            throw new ArgumentException("Secret cannot be empty.", nameof(newSecret));
        WebhookSigningSecret = newSecret;
    }
}
