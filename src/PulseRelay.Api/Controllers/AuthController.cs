using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using PulseRelay.Application.Contracts;
using PulseRelay.Application.Ports;
using PulseRelay.Application.Services;
using PulseRelay.Domain.Entities;

namespace PulseRelay.Api.Controllers;

[ApiController]
[EnableRateLimiting("auth-strict")]
[Route("api/v1/auth")]
public sealed class AuthController(
    AuthService authService,
    IAppDbContext db,
    ITokenService tokens) : ControllerBase
{
    [HttpPost("register")]
    public async Task<ActionResult<AuthResponse>> Register(RegisterTenantRequest request, CancellationToken ct)
    {
        var result = await authService.RegisterAsync(request, ct);
        return Created("", result);
    }

    [HttpPost("login")]
    public async Task<ActionResult<AuthResponse>> Login(LoginRequest request, CancellationToken ct)
    {
        var result = await authService.LoginAsync(request, ct);
        return Ok(result);
    }

    [HttpPost("refresh")]
    public async Task<ActionResult<AuthResponse>> Refresh(RefreshTokenRequest request, CancellationToken ct)
    {
        var hash = tokens.HashSecret(request.RefreshToken);
        var existing = await db.RefreshTokens.FirstOrDefaultAsync(r => r.TokenHash == hash, ct);
        if (existing is null || !existing.IsActive)
            return Unauthorized(new { error = "Invalid or expired refresh token." });

        existing.Revoke();

        var user = await db.Users.IgnoreQueryFilters().FirstOrDefaultAsync(u => u.Id == existing.UserId, ct);
        if (user is null)
            return Unauthorized();

        var tenant = await db.FindTenantByIdAsync(user.TenantId, ct);
        if (tenant is null)
            return Unauthorized();

        var (rawRefresh, newHash) = tokens.GenerateRefreshToken();
        db.Add(new RefreshToken(user.Id, newHash, DateTime.UtcNow.AddDays(14)));
        await db.SaveChangesAsync(ct);

        var accessToken = tokens.GenerateAccessToken(user, tenant);
        return Ok(new AuthResponse(accessToken, rawRefresh, tenant.Id, tenant.Name, user.Name, user.Email, user.Role.ToString()));
    }
}
