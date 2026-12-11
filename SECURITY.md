# Security Architecture & Threat Model

PulseRelay handles multi-tenant credentials, API keys, and outbound webhook traffic. This document outlines the primary threats considered in the design, the controls implemented in the codebase, and the automated tests that verify each control.

## Threat Model (OWASP Top 10)

| Threat | Mitigation | Automated Verification |
| --- | --- | --- |
| **SSRF via Outbound Webhooks** (`A10:2021`) | `WebhookUrlValidator` blocks non-HTTP(S) schemes, embedded credentials, `localhost`, `.local`/`.internal` hostnames, loopback, RFC 1918 private ranges, CGNAT (`100.64.0.0/10`), link-local / cloud metadata (`169.254.0.0/16`), and IPv6 ULA/link-local addresses. Static validation runs at ingestion and DNS-resolved IP checks run again before dispatch, with `AllowAutoRedirect = false` on the `WebhookSender` HTTP client. | `WebhookUrlValidatorTests`, `SecurityHardeningTests.WebhookIngestion_BlocksSsrfTargets` |
| **Broken Access Control / API-Key Privilege Escalation** (`A01:2021`) | `X-Api-Key` tokens carry the `ApiKey` role and are scoped to notification ingestion and listing. Management endpoints (API keys, tenant signing secrets, templates, metrics, and DLQ replay) enforce the `WorkspaceUser` policy, returning `403 Forbidden` for API keys. Revoking a key immediately invalidates it (`401 Unauthorized`). | `SecurityHardeningTests.ApiKeyScopeIsolation_AllowsIngestion_BlocksManagementEndpoints` |
| **Cross-Tenant Data Leakage** (`A01:2021`) | Every tenant-owned entity (`AppUser`, `ApiKey`, `NotificationTemplate`, `NotificationMessage`, `DeliveryAttempt`) is guarded by EF Core global query filters bound to `ITenantContext`, resolved from verified JWT claims or hashed API keys. | `PulseRelayApiTests.MultiTenantIsolation_TemplatesAreScopedPerTenant`, `SecurityHardeningTests.CrossTenantIsolation_PreventsModifyingOtherTenantResources` |
| **JWT Tampering & Algorithm Confusion** (`A07:2021`) | JWT bearer validation pins `ValidAlgorithms = [HS256]`, enforces issuer, audience, signing key, and lifetime (`ClockSkew = 30s`), and rotates refresh tokens on every use while revoking the previous token. | `SecurityHardeningTests.JwtValidation_RejectsTamperedAlgNoneWrongKeyAlgConfusionAndExpiredTokens`, `SecurityHardeningTests.RefreshToken_RotatesAndRejectsReuse` |
| **Credential Storage & Brute Force** (`A02:2021` / `A07:2021`) | Passwords use PBKDF2-HMAC-SHA256 (100,000 iterations, 16-byte random salt, constant-time verification) with a minimum length of 8 characters. API keys and refresh tokens are stored only as SHA-256 hashes. `/api/v1/auth/*` is protected by a per-IP fixed-window rate limiter (`auth-strict`), and ingestion uses per-tenant rate limiting (`tenant-ingestion`). | `DomainServicesTests.PasswordHasher_HashesWithUniqueSaltAndVerifies`, `SecurityHardeningTests.Register_RejectsShortPassword` |
| **Webhook Spoofing & Replay** (`A08:2021`) | Outgoing webhook deliveries are signed with `HMAC-SHA256` over `{timestamp}.{payload}` using the tenant's unique `whsec_` signing secret and verified with constant-time comparison (`CryptographicOperations.FixedTimeEquals`). | `DomainServicesTests.WebhookSigner_ValidatesAuthenticSignatureAndRejectsTampering` |
| **Security Misconfiguration & Error Leakage** (`A05:2021`) | Responses set `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and `Permissions-Policy`. CORS origins are restricted via configuration (`Cors:AllowedOrigins`). Unhandled `500` errors return a generic RFC 7807 ProblemDetails message without internal exception details. | `SecurityHardeningTests.SecurityHeaders_ArePresentOnResponses` |
| **Vulnerable Dependencies** (`A06:2021`) | GitHub Actions runs a dedicated `security-audit` job executing `dotnet list package --vulnerable --include-transitive` and `npm audit --audit-level=high` on every push and pull request. | `.github/workflows/ci.yml` (`security-audit` job) |

## Secret Management

- Never commit database passwords, JWT signing keys, or seed credentials to the repository.
- For local development, use `dotnet user-secrets` or a local `.env` file (ignored by Git).
- If `Jwt:SigningKey` is omitted in development, the API generates an ephemeral 48-byte CSPRNG key per process. In production deployments, supply a persistent secret via environment variables or a secret manager.

## Reporting a Vulnerability

If you discover a security issue in this repository, please open a private security advisory on GitHub or contact the maintainer directly before disclosing it publicly.
