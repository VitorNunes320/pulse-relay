using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using PulseRelay.Application.Contracts;
using PulseRelay.Application.Ports;
using PulseRelay.Domain.Entities;

namespace PulseRelay.Api.Controllers;

[ApiController]
[Authorize(Policy = "WorkspaceUser")]
[Route("api/v1/api-keys")]
public sealed class ApiKeysController(
    IAppDbContext db,
    ITenantContext tenantContext,
    ITokenService tokens) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<List<ApiKeyDto>>> List(CancellationToken ct)
    {
        var keys = await db.ApiKeys
            .OrderByDescending(k => k.CreatedAtUtc)
            .Select(k => new ApiKeyDto(k.Id, k.Name, k.Prefix, k.IsRevoked, k.CreatedAtUtc, k.LastUsedAtUtc))
            .ToListAsync(ct);

        return Ok(keys);
    }

    [HttpPost]
    public async Task<ActionResult<CreateApiKeyResponse>> Create(CreateApiKeyRequest request, CancellationToken ct)
    {
        var (rawKey, prefix, keyHash) = tokens.GenerateApiKey();
        var entity = new ApiKey(tenantContext.TenantId, request.Name, prefix, keyHash);
        db.Add(entity);
        await db.SaveChangesAsync(ct);

        return Created("", new CreateApiKeyResponse(entity.Id, entity.Name, entity.Prefix, rawKey, entity.CreatedAtUtc));
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Revoke(Guid id, CancellationToken ct)
    {
        var key = await db.ApiKeys.FirstOrDefaultAsync(k => k.Id == id, ct);
        if (key is null) return NotFound();

        key.Revoke();
        await db.SaveChangesAsync(ct);
        return NoContent();
    }

    [HttpGet("tenant-settings")]
    public async Task<IActionResult> TenantSettings(CancellationToken ct)
    {
        var tenant = await db.FindTenantByIdAsync(tenantContext.TenantId, ct);
        if (tenant is null) return NotFound();

        return Ok(new
        {
            tenant.Id,
            tenant.Name,
            tenant.Slug,
            tenant.WebhookSigningSecret,
            tenant.RateLimitPerMinute
        });
    }
}
