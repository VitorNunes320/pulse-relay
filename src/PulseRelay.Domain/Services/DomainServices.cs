using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace PulseRelay.Domain.Services;

public static partial class TemplateRenderer
{
    [GeneratedRegex(@"\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}", RegexOptions.Compiled)]
    private static partial Regex PlaceholderRegex();

    public static string Render(string template, IReadOnlyDictionary<string, string>? variables)
    {
        if (string.IsNullOrEmpty(template) || variables is null || variables.Count == 0)
            return template;

        return PlaceholderRegex().Replace(template, match =>
        {
            var key = match.Groups[1].Value;
            return variables.TryGetValue(key, out var value) ? value : match.Value;
        });
    }

    public static IReadOnlyList<string> ExtractVariables(string template)
    {
        if (string.IsNullOrEmpty(template))
            return [];

        return PlaceholderRegex()
            .Matches(template)
            .Select(m => m.Groups[1].Value)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
    }
}

public static class WebhookSigner
{
    public static string ComputeSignature(string secret, string timestamp, string payload)
    {
        var keyBytes = Encoding.UTF8.GetBytes(secret);
        var dataBytes = Encoding.UTF8.GetBytes($"{timestamp}.{payload}");
        var hash = HMACSHA256.HashData(keyBytes, dataBytes);
        return $"sha256={Convert.ToHexString(hash).ToLowerInvariant()}";
    }

    public static bool VerifySignature(string secret, string timestamp, string payload, string signatureHeader)
    {
        if (string.IsNullOrWhiteSpace(signatureHeader))
            return false;

        var expected = ComputeSignature(secret, timestamp, payload);
        return CryptographicOperations.FixedTimeEquals(
            Encoding.UTF8.GetBytes(expected),
            Encoding.UTF8.GetBytes(signatureHeader.Trim()));
    }
}
