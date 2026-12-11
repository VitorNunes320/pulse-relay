using PulseRelay.Domain.Enums;

namespace PulseRelay.Domain.Entities;

public sealed class NotificationTemplate : ITenantScoped
{
    public Guid Id { get; private set; } = Guid.NewGuid();
    public Guid TenantId { get; private set; }
    public string Code { get; private set; } = string.Empty;
    public string Name { get; private set; } = string.Empty;
    public NotificationChannel Channel { get; private set; }
    public string Subject { get; private set; } = string.Empty;
    public string Body { get; private set; } = string.Empty;
    public bool IsActive { get; private set; } = true;
    public DateTime CreatedAtUtc { get; private set; } = DateTime.UtcNow;
    public DateTime UpdatedAtUtc { get; private set; } = DateTime.UtcNow;

    private NotificationTemplate() { }

    public NotificationTemplate(
        Guid tenantId,
        string code,
        string name,
        NotificationChannel channel,
        string subject,
        string body)
    {
        if (string.IsNullOrWhiteSpace(code))
            throw new ArgumentException("Template code is required.", nameof(code));
        if (string.IsNullOrWhiteSpace(name))
            throw new ArgumentException("Template name is required.", nameof(name));
        if (string.IsNullOrWhiteSpace(body))
            throw new ArgumentException("Template body is required.", nameof(body));

        TenantId = tenantId;
        Code = code.Trim().ToLowerInvariant();
        Name = name.Trim();
        Channel = channel;
        Subject = subject?.Trim() ?? string.Empty;
        Body = body;
    }

    public void Update(string name, NotificationChannel channel, string subject, string body, bool isActive)
    {
        Name = name.Trim();
        Channel = channel;
        Subject = subject?.Trim() ?? string.Empty;
        Body = body;
        IsActive = isActive;
        UpdatedAtUtc = DateTime.UtcNow;
    }
}

public sealed class NotificationMessage : ITenantScoped
{
    public const int MaxAttempts = 3;

    public Guid Id { get; private set; } = Guid.NewGuid();
    public Guid TenantId { get; private set; }
    public Guid? TemplateId { get; private set; }
    public string IdempotencyKey { get; private set; } = string.Empty;
    public NotificationChannel Channel { get; private set; }
    public string Recipient { get; private set; } = string.Empty;
    public string Subject { get; private set; } = string.Empty;
    public string RenderedBody { get; private set; } = string.Empty;
    public string VariablesJson { get; private set; } = "{}";
    public NotificationStatus Status { get; private set; } = NotificationStatus.Pending;
    public int AttemptCount { get; private set; }
    public string? LastError { get; private set; }
    public DateTime CreatedAtUtc { get; private set; } = DateTime.UtcNow;
    public DateTime? DeliveredAtUtc { get; private set; }
    public DateTime? NextRetryAtUtc { get; private set; }

    public List<DeliveryAttempt> Attempts { get; private set; } = [];

    private NotificationMessage() { }

    public NotificationMessage(
        Guid tenantId,
        Guid? templateId,
        string idempotencyKey,
        NotificationChannel channel,
        string recipient,
        string subject,
        string renderedBody,
        string variablesJson)
    {
        if (string.IsNullOrWhiteSpace(recipient))
            throw new ArgumentException("Recipient is required.", nameof(recipient));
        if (string.IsNullOrWhiteSpace(idempotencyKey))
            throw new ArgumentException("Idempotency key is required.", nameof(idempotencyKey));

        TenantId = tenantId;
        TemplateId = templateId;
        IdempotencyKey = idempotencyKey.Trim();
        Channel = channel;
        Recipient = recipient.Trim();
        Subject = subject?.Trim() ?? string.Empty;
        RenderedBody = renderedBody;
        VariablesJson = string.IsNullOrWhiteSpace(variablesJson) ? "{}" : variablesJson;
        Status = NotificationStatus.Queued;
    }

    public DeliveryAttempt RecordSuccess(int? httpStatusCode, long durationMs, string? providerResponse = null)
    {
        AttemptCount++;
        Status = NotificationStatus.Delivered;
        DeliveredAtUtc = DateTime.UtcNow;
        LastError = null;
        NextRetryAtUtc = null;

        var attempt = new DeliveryAttempt(Id, TenantId, AttemptCount, true, httpStatusCode, durationMs, providerResponse, null);
        Attempts.Add(attempt);
        return attempt;
    }

    public DeliveryAttempt RecordFailure(string error, int? httpStatusCode, long durationMs)
    {
        AttemptCount++;
        LastError = error;

        if (AttemptCount >= MaxAttempts)
        {
            Status = NotificationStatus.DeadLettered;
            NextRetryAtUtc = null;
        }
        else
        {
            Status = NotificationStatus.Retrying;
            var backoffSeconds = (int)Math.Pow(2, AttemptCount) * 5;
            NextRetryAtUtc = DateTime.UtcNow.AddSeconds(backoffSeconds);
        }

        var attempt = new DeliveryAttempt(Id, TenantId, AttemptCount, false, httpStatusCode, durationMs, null, error);
        Attempts.Add(attempt);
        return attempt;
    }

    public void MarkRetryDispatched()
    {
        Status = NotificationStatus.Queued;
        NextRetryAtUtc = null;
    }

    public void RequeueForManualReplay()
    {
        Status = NotificationStatus.Queued;
        AttemptCount = 0;
        LastError = null;
        NextRetryAtUtc = null;
    }
}

public sealed class DeliveryAttempt : ITenantScoped
{
    public Guid Id { get; private set; } = Guid.NewGuid();
    public Guid NotificationMessageId { get; private set; }
    public Guid TenantId { get; private set; }
    public int AttemptNumber { get; private set; }
    public bool Succeeded { get; private set; }
    public int? HttpStatusCode { get; private set; }
    public long DurationMs { get; private set; }
    public string? ProviderResponse { get; private set; }
    public string? ErrorMessage { get; private set; }
    public DateTime AttemptedAtUtc { get; private set; } = DateTime.UtcNow;

    private DeliveryAttempt() { }

    public DeliveryAttempt(
        Guid notificationMessageId,
        Guid tenantId,
        int attemptNumber,
        bool succeeded,
        int? httpStatusCode,
        long durationMs,
        string? providerResponse,
        string? errorMessage)
    {
        NotificationMessageId = notificationMessageId;
        TenantId = tenantId;
        AttemptNumber = attemptNumber;
        Succeeded = succeeded;
        HttpStatusCode = httpStatusCode;
        DurationMs = durationMs;
        ProviderResponse = providerResponse;
        ErrorMessage = errorMessage;
    }
}

public sealed class OutboxMessage
{
    public Guid Id { get; private set; } = Guid.NewGuid();
    public Guid TenantId { get; private set; }
    public string EventType { get; private set; } = string.Empty;
    public string PayloadJson { get; private set; } = string.Empty;
    public DateTime CreatedAtUtc { get; private set; } = DateTime.UtcNow;
    public DateTime? ProcessedAtUtc { get; private set; }
    public string? Error { get; private set; }

    private OutboxMessage() { }

    public OutboxMessage(Guid tenantId, string eventType, string payloadJson)
    {
        TenantId = tenantId;
        EventType = eventType;
        PayloadJson = payloadJson;
    }

    public void MarkProcessed()
    {
        ProcessedAtUtc = DateTime.UtcNow;
        Error = null;
    }

    public void MarkFailed(string error) => Error = error;
}
