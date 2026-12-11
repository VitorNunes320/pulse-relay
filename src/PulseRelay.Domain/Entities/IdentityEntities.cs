using PulseRelay.Domain.Enums;

namespace PulseRelay.Domain.Entities;

public sealed class AppUser : ITenantScoped
{
    public Guid Id { get; private set; } = Guid.NewGuid();
    public Guid TenantId { get; private set; }
    public string Name { get; private set; } = string.Empty;
    public string Email { get; private set; } = string.Empty;
    public string PasswordHash { get; private set; } = string.Empty;
    public UserRole Role { get; private set; } = UserRole.Admin;
    public DateTime CreatedAtUtc { get; private set; } = DateTime.UtcNow;

    private AppUser() { }

    public AppUser(Guid tenantId, string name, string email, string passwordHash, UserRole role)
    {
        TenantId = tenantId;
        Name = name.Trim();
        Email = email.Trim().ToLowerInvariant();
        PasswordHash = passwordHash;
        Role = role;
    }
}

public sealed class RefreshToken
{
    public Guid Id { get; private set; } = Guid.NewGuid();
    public Guid UserId { get; private set; }
    public string TokenHash { get; private set; } = string.Empty;
    public DateTime ExpiresAtUtc { get; private set; }
    public DateTime? RevokedAtUtc { get; private set; }
    public DateTime CreatedAtUtc { get; private set; } = DateTime.UtcNow;

    public bool IsActive => RevokedAtUtc is null && DateTime.UtcNow < ExpiresAtUtc;

    private RefreshToken() { }

    public RefreshToken(Guid userId, string tokenHash, DateTime expiresAtUtc)
    {
        UserId = userId;
        TokenHash = tokenHash;
        ExpiresAtUtc = expiresAtUtc;
    }

    public void Revoke() => RevokedAtUtc = DateTime.UtcNow;
}

public sealed class ApiKey : ITenantScoped
{
    public Guid Id { get; private set; } = Guid.NewGuid();
    public Guid TenantId { get; private set; }
    public string Name { get; private set; } = string.Empty;
    public string Prefix { get; private set; } = string.Empty;
    public string KeyHash { get; private set; } = string.Empty;
    public bool IsRevoked { get; private set; }
    public DateTime CreatedAtUtc { get; private set; } = DateTime.UtcNow;
    public DateTime? LastUsedAtUtc { get; private set; }

    private ApiKey() { }

    public ApiKey(Guid tenantId, string name, string prefix, string keyHash)
    {
        if (string.IsNullOrWhiteSpace(name))
            throw new ArgumentException("API key name is required.", nameof(name));

        TenantId = tenantId;
        Name = name.Trim();
        Prefix = prefix;
        KeyHash = keyHash;
    }

    public void MarkUsed() => LastUsedAtUtc = DateTime.UtcNow;
    public void Revoke() => IsRevoked = true;
}
