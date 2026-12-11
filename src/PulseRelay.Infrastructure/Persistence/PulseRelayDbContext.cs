using Microsoft.EntityFrameworkCore;
using PulseRelay.Application.Ports;
using PulseRelay.Domain.Entities;
using PulseRelay.Domain.Enums;

namespace PulseRelay.Infrastructure.Persistence;

public sealed class PulseRelayDbContext(
    DbContextOptions<PulseRelayDbContext> options,
    ITenantContext tenantContext) : DbContext(options), IAppDbContext
{
    public DbSet<Tenant> TenantSet => Set<Tenant>();
    public DbSet<AppUser> UserSet => Set<AppUser>();
    public DbSet<RefreshToken> RefreshTokenSet => Set<RefreshToken>();
    public DbSet<ApiKey> ApiKeySet => Set<ApiKey>();
    public DbSet<NotificationTemplate> TemplateSet => Set<NotificationTemplate>();
    public DbSet<NotificationMessage> NotificationSet => Set<NotificationMessage>();
    public DbSet<DeliveryAttempt> DeliveryAttemptSet => Set<DeliveryAttempt>();
    public DbSet<OutboxMessage> OutboxSet => Set<OutboxMessage>();

    public IQueryable<Tenant> Tenants => TenantSet;
    public IQueryable<AppUser> Users => UserSet;
    public IQueryable<RefreshToken> RefreshTokens => RefreshTokenSet;
    public IQueryable<ApiKey> ApiKeys => ApiKeySet;
    public IQueryable<NotificationTemplate> Templates => TemplateSet;
    public IQueryable<NotificationMessage> Notifications => NotificationSet;
    public IQueryable<DeliveryAttempt> DeliveryAttempts => DeliveryAttemptSet;
    public IQueryable<OutboxMessage> OutboxMessages => OutboxSet;

    void IAppDbContext.Add<TEntity>(TEntity entity) => base.Add(entity);

    public Task<NotificationMessage?> FindNotificationByIdIgnoreFiltersAsync(Guid notificationId, CancellationToken ct)
        => NotificationSet.IgnoreQueryFilters()
            .Include(n => n.Attempts)
            .FirstOrDefaultAsync(n => n.Id == notificationId, ct);

    public Task<Tenant?> FindTenantByIdAsync(Guid tenantId, CancellationToken ct)
        => TenantSet.FirstOrDefaultAsync(t => t.Id == tenantId, ct);

    public Task<AppUser?> FindUserByEmailIgnoreFiltersAsync(string normalizedEmail, CancellationToken ct)
        => UserSet.IgnoreQueryFilters().FirstOrDefaultAsync(u => u.Email == normalizedEmail, ct);

    public Task<ApiKey?> FindActiveApiKeyByHashIgnoreFiltersAsync(string keyHash, CancellationToken ct)
        => ApiKeySet.IgnoreQueryFilters().FirstOrDefaultAsync(k => k.KeyHash == keyHash && !k.IsRevoked, ct);

    public Task<List<OutboxMessage>> GetPendingOutboxAsync(int batchSize, CancellationToken ct)
        => OutboxSet
            .Where(o => o.ProcessedAtUtc == null)
            .OrderBy(o => o.CreatedAtUtc)
            .Take(batchSize)
            .ToListAsync(ct);

    public Task<List<NotificationMessage>> GetDueRetriesIgnoreFiltersAsync(DateTime utcNow, int batchSize, CancellationToken ct)
        => NotificationSet.IgnoreQueryFilters()
            .Where(n => n.Status == NotificationStatus.Retrying && n.NextRetryAtUtc != null && n.NextRetryAtUtc <= utcNow)
            .OrderBy(n => n.NextRetryAtUtc)
            .Take(batchSize)
            .ToListAsync(ct);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Tenant>(b =>
        {
            b.HasKey(x => x.Id);
            b.HasIndex(x => x.Slug).IsUnique();
            b.Property(x => x.Name).HasMaxLength(160).IsRequired();
            b.Property(x => x.Slug).HasMaxLength(160).IsRequired();
            b.Property(x => x.WebhookSigningSecret).HasMaxLength(160).IsRequired();
        });

        modelBuilder.Entity<AppUser>(b =>
        {
            b.HasKey(x => x.Id);
            b.HasIndex(x => x.Email).IsUnique();
            b.Property(x => x.Name).HasMaxLength(160).IsRequired();
            b.Property(x => x.Email).HasMaxLength(200).IsRequired();
            b.HasQueryFilter(x => !tenantContext.HasTenant || x.TenantId == tenantContext.TenantId);
        });

        modelBuilder.Entity<RefreshToken>(b =>
        {
            b.HasKey(x => x.Id);
            b.HasIndex(x => x.TokenHash).IsUnique();
        });

        modelBuilder.Entity<ApiKey>(b =>
        {
            b.HasKey(x => x.Id);
            b.HasIndex(x => x.KeyHash).IsUnique();
            b.Property(x => x.Name).HasMaxLength(120).IsRequired();
            b.Property(x => x.Prefix).HasMaxLength(24).IsRequired();
            b.HasQueryFilter(x => !tenantContext.HasTenant || x.TenantId == tenantContext.TenantId);
        });

        modelBuilder.Entity<NotificationTemplate>(b =>
        {
            b.HasKey(x => x.Id);
            b.HasIndex(x => new { x.TenantId, x.Code }).IsUnique();
            b.Property(x => x.Code).HasMaxLength(100).IsRequired();
            b.Property(x => x.Name).HasMaxLength(160).IsRequired();
            b.Property(x => x.Subject).HasMaxLength(240);
            b.HasQueryFilter(x => !tenantContext.HasTenant || x.TenantId == tenantContext.TenantId);
        });

        modelBuilder.Entity<NotificationMessage>(b =>
        {
            b.HasKey(x => x.Id);
            b.HasIndex(x => new { x.TenantId, x.IdempotencyKey }).IsUnique();
            b.HasIndex(x => new { x.TenantId, x.Status, x.CreatedAtUtc });
            b.Property(x => x.IdempotencyKey).HasMaxLength(128).IsRequired();
            b.Property(x => x.Recipient).HasMaxLength(320).IsRequired();
            b.Property(x => x.Subject).HasMaxLength(240);
            b.HasMany(x => x.Attempts).WithOne().HasForeignKey(a => a.NotificationMessageId).OnDelete(DeleteBehavior.Cascade);
            b.HasQueryFilter(x => !tenantContext.HasTenant || x.TenantId == tenantContext.TenantId);
        });

        modelBuilder.Entity<DeliveryAttempt>(b =>
        {
            b.HasKey(x => x.Id);
            b.HasQueryFilter(x => !tenantContext.HasTenant || x.TenantId == tenantContext.TenantId);
        });

        modelBuilder.Entity<OutboxMessage>(b =>
        {
            b.HasKey(x => x.Id);
            b.HasIndex(x => x.ProcessedAtUtc);
        });
    }
}
