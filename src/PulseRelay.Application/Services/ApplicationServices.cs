using System.Security.Cryptography;
using System.Text.Json;
using PulseRelay.Application.Contracts;
using PulseRelay.Application.Ports;
using PulseRelay.Domain.Entities;
using PulseRelay.Domain.Enums;
using PulseRelay.Domain.Services;

namespace PulseRelay.Application.Services;

public sealed class AuthService(IAppDbContext db, IPasswordHasher hasher, ITokenService tokens)
{
    public async Task<AuthResponse> RegisterAsync(RegisterTenantRequest request, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(request.TenantName))
            throw new ArgumentException("Tenant name is required.");
        if (string.IsNullOrWhiteSpace(request.UserName))
            throw new ArgumentException("User name is required.");
        if (string.IsNullOrWhiteSpace(request.Email) || !request.Email.Contains('@'))
            throw new ArgumentException("A valid email address is required.");
        if (string.IsNullOrWhiteSpace(request.Password) || request.Password.Length < 8)
            throw new ArgumentException("Password must be at least 8 characters long.");

        var email = request.Email.Trim().ToLowerInvariant();
        var existing = await db.FindUserByEmailIgnoreFiltersAsync(email, ct);
        if (existing is not null)
            throw new InvalidOperationException("Email is already registered.");

        var baseSlug = request.TenantName.Trim().ToLowerInvariant().Replace(' ', '-');
        var slug = $"{baseSlug}-{Guid.NewGuid().ToString("N")[..6]}";
        var secret = $"whsec_{Convert.ToHexString(RandomNumberGenerator.GetBytes(24)).ToLowerInvariant()}";
        var tenant = new Tenant(request.TenantName, slug, secret);
        var user = new AppUser(tenant.Id, request.UserName, email, hasher.Hash(request.Password), UserRole.Admin);

        var (rawRefresh, refreshHash) = tokens.GenerateRefreshToken();
        var refreshEntity = new RefreshToken(user.Id, refreshHash, DateTime.UtcNow.AddDays(14));

        db.Add(tenant);
        db.Add(user);
        db.Add(refreshEntity);
        if (request.IncludeSampleData)
        {
            foreach (var entity in SampleWorkspace.Build(tenant.Id))
                db.Add(entity);
        }
        await db.SaveChangesAsync(ct);

        var accessToken = tokens.GenerateAccessToken(user, tenant);
        return new AuthResponse(accessToken, rawRefresh, tenant.Id, tenant.Name, user.Name, user.Email, user.Role.ToString());
    }

    public async Task<AuthResponse> LoginAsync(LoginRequest request, CancellationToken ct)
    {
        var email = request.Email.Trim().ToLowerInvariant();
        var user = await db.FindUserByEmailIgnoreFiltersAsync(email, ct);
        if (user is null || !hasher.Verify(request.Password, user.PasswordHash))
            throw new UnauthorizedAccessException("Invalid email or password.");

        var tenant = await db.FindTenantByIdAsync(user.TenantId, ct)
            ?? throw new InvalidOperationException("Tenant not found.");

        var (rawRefresh, refreshHash) = tokens.GenerateRefreshToken();
        db.Add(new RefreshToken(user.Id, refreshHash, DateTime.UtcNow.AddDays(14)));
        await db.SaveChangesAsync(ct);

        var accessToken = tokens.GenerateAccessToken(user, tenant);
        return new AuthResponse(accessToken, rawRefresh, tenant.Id, tenant.Name, user.Name, user.Email, user.Role.ToString());
    }
}

public sealed class NotificationService(IAppDbContext db, ITenantContext tenantContext)
{
    public async Task<EnqueueNotificationResponse> EnqueueAsync(
        EnqueueNotificationRequest request,
        string? headerIdempotencyKey,
        CancellationToken ct)
    {
        if (!tenantContext.HasTenant)
            throw new UnauthorizedAccessException("Tenant context is missing.");

        var idempotencyKey = !string.IsNullOrWhiteSpace(headerIdempotencyKey)
            ? headerIdempotencyKey.Trim()
            : !string.IsNullOrWhiteSpace(request.IdempotencyKey)
                ? request.IdempotencyKey.Trim()
                : Guid.NewGuid().ToString("N");

        var existing = db.Notifications
            .Where(n => n.IdempotencyKey == idempotencyKey)
            .Select(n => new { n.Id, n.Status, n.IdempotencyKey })
            .FirstOrDefault();

        if (existing is not null)
        {
            return new EnqueueNotificationResponse(existing.Id, existing.Status.ToString(), existing.IdempotencyKey, true);
        }

        Guid? templateId = null;
        NotificationChannel channel;
        string subject;
        string body;

        if (!string.IsNullOrWhiteSpace(request.TemplateCode))
        {
            var code = request.TemplateCode.Trim().ToLowerInvariant();
            var template = db.Templates.FirstOrDefault(t => t.Code == code && t.IsActive)
                ?? throw new KeyNotFoundException($"Active template '{code}' not found.");

            templateId = template.Id;
            channel = template.Channel;
            subject = TemplateRenderer.Render(template.Subject, request.Variables);
            body = TemplateRenderer.Render(template.Body, request.Variables);
        }
        else
        {
            if (request.Channel is null || string.IsNullOrWhiteSpace(request.Body))
                throw new ArgumentException("Either templateCode or channel + body must be provided.");

            channel = request.Channel.Value;
            subject = TemplateRenderer.Render(request.Subject ?? string.Empty, request.Variables);
            body = TemplateRenderer.Render(request.Body, request.Variables);
        }

        if (channel == NotificationChannel.Webhook
            && !WebhookUrlValidator.TryValidateStatic(request.Recipient, out _, out var urlError))
        {
            throw new ArgumentException(urlError ?? "Invalid webhook recipient URL.");
        }

        var variablesJson = JsonSerializer.Serialize(request.Variables ?? new Dictionary<string, string>());
        var message = new NotificationMessage(
            tenantContext.TenantId,
            templateId,
            idempotencyKey,
            channel,
            request.Recipient,
            subject,
            body,
            variablesJson);

        var outboxPayload = JsonSerializer.Serialize(new NotificationQueuedEvent(message.Id, message.TenantId));
        var outbox = new OutboxMessage(tenantContext.TenantId, "notification.queued", outboxPayload);

        db.Add(message);
        db.Add(outbox);
        await db.SaveChangesAsync(ct);

        return new EnqueueNotificationResponse(message.Id, message.Status.ToString(), message.IdempotencyKey, false);
    }

    public async Task<bool> ReplayAsync(Guid notificationId, CancellationToken ct)
    {
        var notification = db.Notifications.FirstOrDefault(n => n.Id == notificationId);
        if (notification is null)
            return false;

        notification.RequeueForManualReplay();
        var payload = JsonSerializer.Serialize(new NotificationQueuedEvent(notification.Id, notification.TenantId));
        db.Add(new OutboxMessage(notification.TenantId, "notification.queued", payload));
        await db.SaveChangesAsync(ct);
        return true;
    }
}

public sealed class DeliveryProcessor(IAppDbContext db, IEnumerable<INotificationSender> senders)
{
    public async Task ProcessAsync(Guid notificationId, CancellationToken ct)
    {
        var message = await db.FindNotificationByIdIgnoreFiltersAsync(notificationId, ct);
        if (message is null || message.Status == NotificationStatus.Delivered)
            return;

        var tenant = await db.FindTenantByIdAsync(message.TenantId, ct);
        if (tenant is null)
            return;

        var sender = senders.FirstOrDefault(s => s.Channel == message.Channel)
            ?? throw new InvalidOperationException($"No sender registered for channel {message.Channel}.");

        var result = await sender.SendAsync(message, tenant, ct);
        if (result.Succeeded)
        {
            var attempt = message.RecordSuccess(result.HttpStatusCode, result.DurationMs, result.ProviderResponse);
            db.Add(attempt);
        }
        else
        {
            var attempt = message.RecordFailure(result.ErrorMessage ?? "Delivery failed.", result.HttpStatusCode, result.DurationMs);
            db.Add(attempt);
        }

        await db.SaveChangesAsync(ct);
    }
}
