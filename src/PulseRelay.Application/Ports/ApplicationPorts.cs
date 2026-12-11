using PulseRelay.Domain.Entities;
using PulseRelay.Domain.Enums;

namespace PulseRelay.Application.Ports;

public interface ITenantContext
{
    Guid TenantId { get; }
    bool HasTenant { get; }
    void SetTenant(Guid tenantId);
}

public interface IAppDbContext
{
    IQueryable<Tenant> Tenants { get; }
    IQueryable<AppUser> Users { get; }
    IQueryable<RefreshToken> RefreshTokens { get; }
    IQueryable<ApiKey> ApiKeys { get; }
    IQueryable<NotificationTemplate> Templates { get; }
    IQueryable<NotificationMessage> Notifications { get; }
    IQueryable<DeliveryAttempt> DeliveryAttempts { get; }
    IQueryable<OutboxMessage> OutboxMessages { get; }

    void Add<TEntity>(TEntity entity) where TEntity : class;
    Task<NotificationMessage?> FindNotificationByIdIgnoreFiltersAsync(Guid notificationId, CancellationToken ct);
    Task<Tenant?> FindTenantByIdAsync(Guid tenantId, CancellationToken ct);
    Task<AppUser?> FindUserByEmailIgnoreFiltersAsync(string normalizedEmail, CancellationToken ct);
    Task<ApiKey?> FindActiveApiKeyByHashIgnoreFiltersAsync(string keyHash, CancellationToken ct);
    Task<List<OutboxMessage>> GetPendingOutboxAsync(int batchSize, CancellationToken ct);
    Task<List<NotificationMessage>> GetDueRetriesIgnoreFiltersAsync(DateTime utcNow, int batchSize, CancellationToken ct);
    Task<int> SaveChangesAsync(CancellationToken ct = default);
}

public interface IPasswordHasher
{
    string Hash(string password);
    bool Verify(string password, string passwordHash);
}

public interface ITokenService
{
    string GenerateAccessToken(AppUser user, Tenant tenant);
    (string RawToken, string TokenHash) GenerateRefreshToken();
    (string RawKey, string Prefix, string KeyHash) GenerateApiKey();
    string HashSecret(string rawValue);
}

public interface IMessageBus
{
    Task PublishAsync(string routingKey, string payloadJson, CancellationToken ct = default);
}

public sealed record DeliveryResult(bool Succeeded, int? HttpStatusCode, long DurationMs, string? ProviderResponse, string? ErrorMessage);

public interface INotificationSender
{
    NotificationChannel Channel { get; }
    Task<DeliveryResult> SendAsync(NotificationMessage message, Tenant tenant, CancellationToken ct = default);
}
