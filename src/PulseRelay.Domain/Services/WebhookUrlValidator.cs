using System.Net;
using System.Net.Sockets;

namespace PulseRelay.Domain.Services;

public static class WebhookUrlValidator
{
    public const string SimulationHost = "simulate.pulserelay.local";

    public static bool TryValidateStatic(string? url, out Uri? uri, out string? error)
    {
        uri = null;
        error = null;

        if (string.IsNullOrWhiteSpace(url)
            || !Uri.TryCreate(url.Trim(), UriKind.Absolute, out var parsed)
            || (parsed.Scheme != Uri.UriSchemeHttp && parsed.Scheme != Uri.UriSchemeHttps))
        {
            error = "Webhook recipient must be a valid HTTP or HTTPS URL.";
            return false;
        }

        if (!string.IsNullOrEmpty(parsed.UserInfo))
        {
            error = "Webhook URLs must not contain embedded credentials.";
            return false;
        }

        var host = parsed.DnsSafeHost.TrimEnd('.').ToLowerInvariant();
        if (host == SimulationHost)
        {
            uri = parsed;
            return true;
        }

        if (string.IsNullOrWhiteSpace(host)
            || host == "localhost"
            || host.EndsWith(".localhost", StringComparison.Ordinal)
            || host.EndsWith(".local", StringComparison.Ordinal)
            || host.EndsWith(".internal", StringComparison.Ordinal))
        {
            error = "Webhook target host is not allowed (local or internal domains are blocked).";
            return false;
        }

        if (IPAddress.TryParse(host, out var ip) && IsBlockedIpAddress(ip))
        {
            error = "Webhook target IP is not allowed (private, loopback, or link-local addresses are blocked).";
            return false;
        }

        uri = parsed;
        return true;
    }

    public static bool IsBlockedIpAddress(IPAddress address)
    {
        if (address.IsIPv4MappedToIPv6)
            address = address.MapToIPv4();

        if (IPAddress.IsLoopback(address)
            || address.Equals(IPAddress.Any)
            || address.Equals(IPAddress.IPv6Any)
            || address.Equals(IPAddress.None)
            || address.Equals(IPAddress.IPv6None)
            || address.Equals(IPAddress.Broadcast))
        {
            return true;
        }

        if (address.AddressFamily == AddressFamily.InterNetwork)
        {
            var bytes = address.GetAddressBytes();
            return bytes[0] switch
            {
                0 => true,                                            // 0.0.0.0/8 (this network)
                10 => true,                                           // 10.0.0.0/8 (RFC 1918)
                127 => true,                                          // 127.0.0.0/8 (loopback)
                100 when bytes[1] >= 64 && bytes[1] <= 127 => true,   // 100.64.0.0/10 (CGNAT)
                169 when bytes[1] == 254 => true,                     // 169.254.0.0/16 (link-local / cloud metadata)
                172 when bytes[1] >= 16 && bytes[1] <= 31 => true,    // 172.16.0.0/12 (RFC 1918)
                192 when bytes[1] == 168 => true,                     // 192.168.0.0/16 (RFC 1918)
                >= 224 => true,                                       // multicast & reserved
                _ => false
            };
        }

        if (address.AddressFamily == AddressFamily.InterNetworkV6)
        {
            if (address.IsIPv6LinkLocal || address.IsIPv6Multicast || address.IsIPv6SiteLocal)
                return true;

            var bytes = address.GetAddressBytes();
            // Unique Local Address (fc00::/7)
            if ((bytes[0] & 0xFE) == 0xFC)
                return true;
        }

        return false;
    }
}
