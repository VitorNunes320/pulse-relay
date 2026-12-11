using System.Diagnostics;
using System.Net;
using System.Net.Mail;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using PulseRelay.Application.Ports;
using PulseRelay.Domain.Entities;
using PulseRelay.Domain.Enums;
using PulseRelay.Domain.Services;

namespace PulseRelay.Infrastructure.Senders;

public sealed class SmtpOptions
{
    public const string SectionName = "Smtp";
    public bool Enabled { get; set; }
    public string Host { get; set; } = "localhost";
    public int Port { get; set; } = 1025;
    public string FromAddress { get; set; } = "no-reply@pulserelay.local";
}

public sealed class EmailNotificationSender(
    IOptions<SmtpOptions> smtpOptions,
    ILogger<EmailNotificationSender> logger) : INotificationSender
{
    private readonly SmtpOptions _smtp = smtpOptions.Value;
    public NotificationChannel Channel => NotificationChannel.Email;

    public async Task<DeliveryResult> SendAsync(NotificationMessage message, Tenant tenant, CancellationToken ct = default)
    {
        var sw = Stopwatch.StartNew();

        if (!message.Recipient.Contains('@'))
        {
            sw.Stop();
            return new DeliveryResult(false, 422, sw.ElapsedMilliseconds, null, "Invalid recipient email address.");
        }

        if (message.Recipient.Contains("fail", StringComparison.OrdinalIgnoreCase))
        {
            sw.Stop();
            return new DeliveryResult(false, 550, sw.ElapsedMilliseconds, null, "Simulated SMTP bounce for test address.");
        }

        if (!_smtp.Enabled)
        {
            await Task.Delay(25, ct);
            sw.Stop();
            logger.LogInformation("[Simulated Email] To={Recipient} Subject={Subject}", message.Recipient, message.Subject);
            return new DeliveryResult(true, 200, sw.ElapsedMilliseconds, "Simulated SMTP accepted (250 OK)", null);
        }

        try
        {
            using var client = new SmtpClient(_smtp.Host, _smtp.Port);
            using var mail = new MailMessage(_smtp.FromAddress, message.Recipient, message.Subject, message.RenderedBody);
            await client.SendMailAsync(mail, ct);
            sw.Stop();
            return new DeliveryResult(true, 250, sw.ElapsedMilliseconds, $"SMTP delivered via {_smtp.Host}:{_smtp.Port}", null);
        }
        catch (Exception ex)
        {
            sw.Stop();
            return new DeliveryResult(false, 500, sw.ElapsedMilliseconds, null, ex.Message);
        }
    }
}

public sealed class WebhookNotificationSender(
    IHttpClientFactory httpClientFactory,
    ILogger<WebhookNotificationSender> logger) : INotificationSender
{
    public NotificationChannel Channel => NotificationChannel.Webhook;

    public async Task<DeliveryResult> SendAsync(NotificationMessage message, Tenant tenant, CancellationToken ct = default)
    {
        var sw = Stopwatch.StartNew();

        if (!WebhookUrlValidator.TryValidateStatic(message.Recipient, out var uri, out var urlError) || uri is null)
        {
            sw.Stop();
            return new DeliveryResult(false, 400, sw.ElapsedMilliseconds, null, urlError ?? "Invalid webhook URL.");
        }

        var timestamp = DateTimeOffset.UtcNow.ToUnixTimeSeconds().ToString();
        var payload = JsonSerializer.Serialize(new
        {
            id = message.Id,
            tenantId = message.TenantId,
            subject = message.Subject,
            body = message.RenderedBody,
            createdAtUtc = message.CreatedAtUtc
        });
        var signature = WebhookSigner.ComputeSignature(tenant.WebhookSigningSecret, timestamp, payload);

        if (uri.DnsSafeHost.Equals(WebhookUrlValidator.SimulationHost, StringComparison.OrdinalIgnoreCase))
        {
            await Task.Delay(30, ct);
            sw.Stop();
            if (uri.AbsolutePath.Contains("fail", StringComparison.OrdinalIgnoreCase))
                return new DeliveryResult(false, 503, sw.ElapsedMilliseconds, null, "Simulated webhook endpoint returned 503 Service Unavailable.");

            logger.LogInformation("[Simulated Webhook] POST {Url} Signature={Signature}", uri, signature);
            return new DeliveryResult(true, 200, sw.ElapsedMilliseconds, $"Simulated 200 OK (sig={signature[..18]}...)", null);
        }

        try
        {
            var resolvedAddresses = await Dns.GetHostAddressesAsync(uri.DnsSafeHost, ct);
            if (resolvedAddresses.Length == 0 || resolvedAddresses.Any(WebhookUrlValidator.IsBlockedIpAddress))
            {
                sw.Stop();
                return new DeliveryResult(false, 400, sw.ElapsedMilliseconds, null,
                    "Blocked webhook target: DNS resolved to a private, loopback, or restricted IP address.");
            }
        }
        catch (Exception ex)
        {
            sw.Stop();
            return new DeliveryResult(false, 400, sw.ElapsedMilliseconds, null, $"Webhook host resolution failed: {ex.Message}");
        }

        try
        {
            var client = httpClientFactory.CreateClient("WebhookSender");
            using var req = new HttpRequestMessage(HttpMethod.Post, uri)
            {
                Content = new StringContent(payload, Encoding.UTF8, "application/json")
            };
            req.Headers.Add("X-PulseRelay-Timestamp", timestamp);
            req.Headers.Add("X-PulseRelay-Signature", signature);
            req.Headers.Add("X-PulseRelay-Idempotency-Key", message.IdempotencyKey);

            using var response = await client.SendAsync(req, ct);
            var responseBody = await response.Content.ReadAsStringAsync(ct);
            sw.Stop();

            if (response.IsSuccessStatusCode)
            {
                return new DeliveryResult(true, (int)response.StatusCode, sw.ElapsedMilliseconds,
                    responseBody.Length > 200 ? responseBody[..200] : responseBody, null);
            }

            return new DeliveryResult(false, (int)response.StatusCode, sw.ElapsedMilliseconds, null,
                $"Webhook responded {(int)response.StatusCode}: {response.ReasonPhrase}");
        }
        catch (Exception ex)
        {
            sw.Stop();
            return new DeliveryResult(false, null, sw.ElapsedMilliseconds, null, ex.Message);
        }
    }
}

public sealed class InAppNotificationSender : INotificationSender
{
    public NotificationChannel Channel => NotificationChannel.InApp;

    public Task<DeliveryResult> SendAsync(NotificationMessage message, Tenant tenant, CancellationToken ct = default)
    {
        return Task.FromResult(new DeliveryResult(true, 200, 4, "Stored in-app notification feed", null));
    }
}
