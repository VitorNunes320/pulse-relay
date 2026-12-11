namespace PulseRelay.Domain.Enums;

public enum NotificationChannel
{
    Email = 1,
    Webhook = 2,
    InApp = 3
}

public enum NotificationStatus
{
    Pending = 1,
    Queued = 2,
    Delivered = 3,
    Retrying = 4,
    DeadLettered = 5
}

public enum UserRole
{
    Admin = 1,
    Operator = 2,
    Viewer = 3
}
