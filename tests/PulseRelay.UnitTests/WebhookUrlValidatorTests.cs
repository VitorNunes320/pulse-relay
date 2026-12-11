using PulseRelay.Domain.Services;

namespace PulseRelay.UnitTests;

public sealed class WebhookUrlValidatorTests
{
    [Theory]
    [InlineData("https://hooks.example.com/pulserelay")]
    [InlineData("http://api.partner-service.io/webhooks")]
    [InlineData("https://simulate.pulserelay.local/hooks/orders")]
    [InlineData("https://simulate.pulserelay.local/hooks/fail")]
    public void TryValidateStatic_AllowsPublicAndSimulationUrls(string url)
    {
        var ok = WebhookUrlValidator.TryValidateStatic(url, out var uri, out var error);

        Assert.True(ok, error);
        Assert.NotNull(uri);
        Assert.Null(error);
    }

    [Theory]
    [InlineData("http://127.0.0.1:5050/health")]
    [InlineData("http://localhost:5050/api/v1/notifications")]
    [InlineData("http://sub.localhost/hook")]
    [InlineData("http://169.254.169.254/latest/meta-data/")]
    [InlineData("http://10.0.0.12/internal")]
    [InlineData("http://172.16.0.5/hook")]
    [InlineData("http://192.168.1.10/hook")]
    [InlineData("http://100.64.0.1/cgnat")]
    [InlineData("http://[::1]:8080/admin")]
    [InlineData("http://[fc00::1]/private")]
    [InlineData("http://[::ffff:127.0.0.1]/mapped")]
    [InlineData("http://0.0.0.0/zero")]
    [InlineData("http://billing.internal/hook")]
    [InlineData("http://printer.local/hook")]
    [InlineData("https://user:pass@hooks.example.com/event")]
    [InlineData("file:///etc/passwd")]
    [InlineData("ftp://example.com/file")]
    [InlineData("not-a-url")]
    public void TryValidateStatic_BlocksSsrfAndInvalidUrls(string url)
    {
        var ok = WebhookUrlValidator.TryValidateStatic(url, out var uri, out var error);

        Assert.False(ok);
        Assert.Null(uri);
        Assert.False(string.IsNullOrWhiteSpace(error));
    }
}
