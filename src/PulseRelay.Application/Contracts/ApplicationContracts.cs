using PulseRelay.Domain.Enums;

namespace PulseRelay.Application.Contracts;

public sealed record RegisterTenantRequest(string TenantName, string UserName, string Email, string Password, bool IncludeSampleData = false);
public sealed record LoginRequest(string Email, string Password);
public sealed record RefreshTokenRequest(string RefreshToken);

public sealed record AuthResponse(
    string AccessToken,
    string RefreshToken,
    Guid TenantId,
    string TenantName,
    string UserName,
    string Email,
    string Role);

public sealed record CreateApiKeyRequest(string Name);
public sealed record CreateApiKeyResponse(Guid Id, string Name, string Prefix, string RawKey, DateTime CreatedAtUtc);
public sealed record ApiKeyDto(Guid Id, string Name, string Prefix, bool IsRevoked, DateTime CreatedAtUtc, DateTime? LastUsedAtUtc);

public sealed record UpsertTemplateRequest(
    string Code,
    string Name,
    NotificationChannel Channel,
    string Subject,
    string Body,
    bool IsActive = true);

public sealed record TemplateDto(
    Guid Id,
    string Code,
    string Name,
    string Channel,
    string Subject,
    string Body,
    IReadOnlyList<string> Variables,
    bool IsActive,
    DateTime UpdatedAtUtc);

public sealed record PreviewTemplateRequest(string Subject, string Body, Dictionary<string, string>? Variables);
public sealed record PreviewTemplateResponse(string RenderedSubject, string RenderedBody, IReadOnlyList<string> DetectedVariables);

public sealed record EnqueueNotificationRequest(
    string? TemplateCode,
    NotificationChannel? Channel,
    string Recipient,
    string? Subject,
    string? Body,
    Dictionary<string, string>? Variables,
    string? IdempotencyKey);

public sealed record EnqueueNotificationResponse(
    Guid NotificationId,
    string Status,
    string IdempotencyKey,
    bool Deduplicated);

public sealed record DeliveryAttemptDto(
    Guid Id,
    int AttemptNumber,
    bool Succeeded,
    int? HttpStatusCode,
    long DurationMs,
    string? ProviderResponse,
    string? ErrorMessage,
    DateTime AttemptedAtUtc);

public sealed record NotificationDto(
    Guid Id,
    string IdempotencyKey,
    string Channel,
    string Recipient,
    string Subject,
    string RenderedBody,
    string Status,
    int AttemptCount,
    string? LastError,
    DateTime CreatedAtUtc,
    DateTime? DeliveredAtUtc,
    DateTime? NextRetryAtUtc,
    IReadOnlyList<DeliveryAttemptDto> Attempts);

public sealed record DashboardMetricsDto(
    int TotalNotifications,
    int DeliveredCount,
    int QueuedOrRetryingCount,
    int DeadLetteredCount,
    double DeliveryRatePercent,
    double AverageDurationMs,
    Dictionary<string, int> ByChannel,
    Dictionary<string, int> ByStatus);

public sealed record NotificationQueuedEvent(Guid NotificationId, Guid TenantId);
