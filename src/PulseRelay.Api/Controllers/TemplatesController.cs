using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using PulseRelay.Application.Contracts;
using PulseRelay.Application.Ports;
using PulseRelay.Domain.Entities;
using PulseRelay.Domain.Services;

namespace PulseRelay.Api.Controllers;

[ApiController]
[Authorize(Policy = "WorkspaceUser")]
[Route("api/v1/templates")]
public sealed class TemplatesController(IAppDbContext db, ITenantContext tenantContext) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<List<TemplateDto>>> List(CancellationToken ct)
    {
        var items = await db.Templates
            .OrderByDescending(t => t.UpdatedAtUtc)
            .ToListAsync(ct);

        return Ok(items.Select(MapToDto).ToList());
    }

    [HttpPost]
    public async Task<ActionResult<TemplateDto>> Create(UpsertTemplateRequest request, CancellationToken ct)
    {
        var code = request.Code.Trim().ToLowerInvariant();
        if (await db.Templates.AnyAsync(t => t.Code == code, ct))
            return Conflict(new { error = $"Template code '{code}' already exists for this tenant." });

        var entity = new NotificationTemplate(
            tenantContext.TenantId,
            code,
            request.Name,
            request.Channel,
            request.Subject,
            request.Body);

        db.Add(entity);
        await db.SaveChangesAsync(ct);
        return CreatedAtAction(nameof(List), new { id = entity.Id }, MapToDto(entity));
    }

    [HttpPut("{id:guid}")]
    public async Task<ActionResult<TemplateDto>> Update(Guid id, UpsertTemplateRequest request, CancellationToken ct)
    {
        var entity = await db.Templates.FirstOrDefaultAsync(t => t.Id == id, ct);
        if (entity is null) return NotFound();

        entity.Update(request.Name, request.Channel, request.Subject, request.Body, request.IsActive);
        await db.SaveChangesAsync(ct);
        return Ok(MapToDto(entity));
    }

    [HttpPost("preview")]
    public ActionResult<PreviewTemplateResponse> Preview(PreviewTemplateRequest request)
    {
        var renderedSubject = TemplateRenderer.Render(request.Subject ?? string.Empty, request.Variables);
        var renderedBody = TemplateRenderer.Render(request.Body ?? string.Empty, request.Variables);
        var vars = TemplateRenderer.ExtractVariables($"{request.Subject} {request.Body}");
        return Ok(new PreviewTemplateResponse(renderedSubject, renderedBody, vars));
    }

    private static TemplateDto MapToDto(NotificationTemplate t) => new(
        t.Id,
        t.Code,
        t.Name,
        t.Channel.ToString(),
        t.Subject,
        t.Body,
        TemplateRenderer.ExtractVariables($"{t.Subject} {t.Body}"),
        t.IsActive,
        t.UpdatedAtUtc);
}
