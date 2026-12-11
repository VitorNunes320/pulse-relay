using PulseRelay.Domain.Entities;
using PulseRelay.Domain.Enums;

namespace PulseRelay.Domain.Services;

/// <summary>
/// Example templates and deliveries for a fresh tenant, so the dashboard has something
/// to show (including one dead-lettered webhook to replay) before the first real send.
/// </summary>
public static class SampleWorkspace
{
    public static IReadOnlyList<object> Build(Guid tenantId)
    {
        var orderShipped = new NotificationTemplate(
            tenantId,
            "order-shipped",
            "Order shipped",
            NotificationChannel.Email,
            "Order #{{orderId}} has shipped",
            "Hi {{customerName}}, your order #{{orderId}} is on the way via {{carrier}}.");

        var paymentWebhook = new NotificationTemplate(
            tenantId,
            "payment-confirmed-webhook",
            "Payment confirmed",
            NotificationChannel.Webhook,
            "payment.confirmed",
            "{\"event\":\"payment.confirmed\",\"orderId\":\"{{orderId}}\",\"amount\":\"{{amount}}\"}");

        var invoiceAlert = new NotificationTemplate(
            tenantId,
            "invoice-ready-inapp",
            "Invoice ready",
            NotificationChannel.InApp,
            "Invoice ready for review",
            "Invoice {{invoiceCode}} is ready for review.");

        var shippedEmail = new NotificationMessage(
            tenantId, orderShipped.Id, "sample-order-1001", NotificationChannel.Email,
            "ana.silva@example.com", "Order #1001 has shipped",
            "Hi Ana, your order #1001 is on the way via Express.", "{\"orderId\":\"1001\"}");
        shippedEmail.RecordSuccess(250, 42, "SMTP 250 OK");

        var paidWebhook = new NotificationMessage(
            tenantId, paymentWebhook.Id, "sample-webhook-2001", NotificationChannel.Webhook,
            "https://simulate.pulserelay.local/hooks/orders", "payment.confirmed",
            "{\"event\":\"payment.confirmed\",\"orderId\":\"2001\",\"amount\":\"249.90\"}", "{\"orderId\":\"2001\"}");
        paidWebhook.RecordFailure("504 Gateway Timeout", 504, 3010);
        paidWebhook.RecordSuccess(200, 68, "200 OK");

        var failedWebhook = new NotificationMessage(
            tenantId, paymentWebhook.Id, "sample-webhook-3001", NotificationChannel.Webhook,
            "https://simulate.pulserelay.local/hooks/fail", "payment.confirmed",
            "{\"event\":\"payment.confirmed\",\"orderId\":\"3001\",\"amount\":\"99.00\"}", "{\"orderId\":\"3001\"}");
        failedWebhook.RecordFailure("503 Service Unavailable", 503, 120);
        failedWebhook.RecordFailure("503 Service Unavailable", 503, 145);
        failedWebhook.RecordFailure("503 Service Unavailable", 503, 130);

        var inApp = new NotificationMessage(
            tenantId, invoiceAlert.Id, "sample-inapp-4001", NotificationChannel.InApp,
            "user-7f3a", "Invoice ready for review",
            "Invoice INV-2026-118 is ready for review.", "{\"invoiceCode\":\"INV-2026-118\"}");
        inApp.RecordSuccess(null, 4, "stored");

        return [orderShipped, paymentWebhook, invoiceAlert, shippedEmail, paidWebhook, failedWebhook, inApp];
    }
}
