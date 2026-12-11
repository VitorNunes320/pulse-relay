using System.Security.Claims;
using PulseRelay.Application.Ports;

namespace PulseRelay.Api.Middleware;

public sealed class TenantResolutionMiddleware(RequestDelegate next)
{
    public async Task InvokeAsync(
        HttpContext context,
        ITenantContext tenantContext,
        IAppDbContext db,
        ITokenService tokens)
    {
        var tenantClaim = context.User.FindFirst("tenant_id")?.Value;
        if (Guid.TryParse(tenantClaim, out var jwtTenantId))
        {
            tenantContext.SetTenant(jwtTenantId);
            await next(context);
            return;
        }

        if (context.Request.Headers.TryGetValue("X-Api-Key", out var rawKeyHeader)
            && !string.IsNullOrWhiteSpace(rawKeyHeader.ToString()))
        {
            var hash = tokens.HashSecret(rawKeyHeader.ToString().Trim());
            var apiKey = await db.FindActiveApiKeyByHashIgnoreFiltersAsync(hash, context.RequestAborted);
            if (apiKey is not null)
            {
                tenantContext.SetTenant(apiKey.TenantId);
                apiKey.MarkUsed();
                await db.SaveChangesAsync(context.RequestAborted);

                var identity = new ClaimsIdentity(
                [
                    new Claim("tenant_id", apiKey.TenantId.ToString()),
                    new Claim("api_key_id", apiKey.Id.ToString()),
                    new Claim(ClaimTypes.Role, "ApiKey")
                ], "ApiKey");

                context.User = new ClaimsPrincipal(identity);
            }
        }

        await next(context);
    }
}
