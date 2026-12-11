using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using PulseRelay.Application.Contracts;
using PulseRelay.Application.Ports;
using PulseRelay.Application.Services;
using PulseRelay.Domain.Enums;

namespace PulseRelay.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/v1/notifications")]
public sealed class NotificationsController(
    NotificationService notificationService,
    IAppDbContext db) : ControllerBase
{
    [HttpPost]
    [EnableRateLimiting("tenant-ingestion")]
    public async Task<ActionResult<EnqueueNotificationResponse>> Enqueue(
        EnqueueNotificationRequest request,
        [FromHeader(Name = "Idempotency-Key")] string? idempotencyKey,
        CancellationToken ct)
    {
        var response = await notificationService.EnqueueAsync(request, idempotencyKey, ct);
        return response.Deduplicated ? Ok(response) : Accepted(response);
    }

    [HttpGet]
    public async Task<ActionResult<List<NotificationDto>>> List(
        [FromQuery] NotificationStatus? status,
        [FromQuery] NotificationChannel? channel,
        [FromQuery] string? search,
        [FromQuery] int limit = 50,
        CancellationToken ct = default)
    {
        var query = db.Notifications.Include(n => n.Attempts).AsQueryable();

        if (status.HasValue)
            query = query.Where(n => n.Status == status.Value);
        if (channel.HasValue)
            query = query.Where(n => n.Channel == channel.Value);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLowerInvariant();
            query = query.Where(n =>
                n.Recipient.ToLower().Contains(term) ||
                n.Subject.ToLower().Contains(term) ||
                n.IdempotencyKey.ToLower().Contains(term));
        }

        var items = await query
            .OrderByDescending(n => n.CreatedAtUtc)
            .Take(Math.Clamp(limit, 1, 200))
            .ToListAsync(ct);

        return Ok(items.Select(n => new NotificationDto(
            n.Id,
            n.IdempotencyKey,
            n.Channel.ToString(),
            n.Recipient,
            n.Subject,
            n.RenderedBody,
            n.Status.ToString(),
            n.AttemptCount,
            n.LastError,
            n.CreatedAtUtc,
            n.DeliveredAtUtc,
            n.NextRetryAtUtc,
            n.Attempts.OrderBy(a => a.AttemptNumber).Select(a => new DeliveryAttemptDto(
                a.Id, a.AttemptNumber, a.Succeeded, a.HttpStatusCode, a.DurationMs,
                a.ProviderResponse, a.ErrorMessage, a.AttemptedAtUtc)).ToList()
        )).ToList());
    }

    [HttpPost("{id:guid}/replay")]
    public async Task<IActionResult> Replay(Guid id, CancellationToken ct)
    {
        var ok = await notificationService.ReplayAsync(id, ct);
        return ok ? Accepted(new { notificationId = id, status = "Queued" }) : NotFound();
    }

    [HttpGet("metrics")]
    public async Task<ActionResult<DashboardMetricsDto>> Metrics(CancellationToken ct)
    {
        var all = await db.Notifications.ToListAsync(ct);
        var attempts = await db.DeliveryAttempts.ToListAsync(ct);

        var total = all.Count;
        var delivered = all.Count(n => n.Status == NotificationStatus.Delivered);
        var queuedOrRetrying = all.Count(n => n.Status is NotificationStatus.Queued or NotificationStatus.Pending or NotificationStatus.Retrying);
        var dlq = all.Count(n => n.Status == NotificationStatus.DeadLettered);
        var rate = total == 0 ? 100.0 : Math.Round((double)delivered / total * 100.0, 1);
        var avgMs = attempts.Count == 0 ? 0.0 : Math.Round(attempts.Average(a => a.DurationMs), 1);

        var byChannel = all.GroupBy(n => n.Channel.ToString()).ToDictionary(g => g.Key, g => g.Count());
        var byStatus = all.GroupBy(n => n.Status.ToString()).ToDictionary(g => g.Key, g => g.Count());

        return Ok(new DashboardMetricsDto(total, delivered, queuedOrRetrying, dlq, rate, avgMs, byChannel, byStatus));
    }
}
