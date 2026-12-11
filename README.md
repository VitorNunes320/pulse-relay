# PulseRelay

Multi-tenant notification and event orchestration hub built with .NET 10, React, TypeScript, PostgreSQL, and RabbitMQ.

PulseRelay provides a unified ingestion API and operator dashboard for dispatching Email, Webhook, and In-App notifications with strict tenant isolation, idempotent delivery, a transactional outbox, exponential backoff retries, dead-letter replay, and OWASP security hardening.

## Architecture

```mermaid
flowchart LR
    Client["Client / Service"] -->|JWT or X-Api-Key| API["PulseRelay.Api"]
    Web["React + TS Dashboard"] -->|Bearer JWT| API
    API -->|EF Core + Query Filters| DB[("PostgreSQL")]
    API -->|Outbox Dispatcher| MQ[("RabbitMQ Exchange / DLQ")]
    MQ --> Worker["PulseRelay.Worker"]
    Worker --> Email["SMTP / Mailpit"]
    Worker --> Webhook["HTTP + HMAC-SHA256 + SSRF Guard"]
    Worker --> InApp["In-App Feed"]
    Worker --> DB
```

### Project Layout

- `src/PulseRelay.Domain`: entities, state transitions, `TemplateRenderer`, `WebhookSigner` (HMAC-SHA256), and `WebhookUrlValidator` (SSRF guard).
- `src/PulseRelay.Application`: ports, DTO contracts, `AuthService`, `NotificationService`, and `DeliveryProcessor`.
- `src/PulseRelay.Infrastructure`: EF Core + Npgsql `DbContext` with per-tenant global query filters, PBKDF2 password hashing, JWT + API key security, RabbitMQ publisher, transactional outbox dispatcher, and channel senders.
- `src/PulseRelay.Api`: ASP.NET Core REST API with Swagger, per-tenant and auth rate limiting, scoped authorization policies, OWASP headers, RFC 7807 ProblemDetails, and health checks.
- `src/PulseRelay.Worker`: background consumer listening to RabbitMQ queues with manual ack/nack and dead-letter routing.
- `web/`: React + TypeScript + Tailwind CSS dashboard (metrics, template editor with variable preview, a page to send test messages, delivery list with a per-attempt timeline and DLQ replay, and masked API key/secret management).
- `tests/`: xUnit unit tests and ASP.NET Core `WebApplicationFactory` integration and security tests running against ephemeral PostgreSQL databases.

## Key Engineering Features

- **Multi-tenancy:** every tenant-owned table is protected by EF Core global query filters resolved from verified JWT claims or hashed `X-Api-Key` headers.
- **Idempotent ingestion:** duplicate requests carrying the same `Idempotency-Key` return the original notification without re-enqueueing.
- **Transactional Outbox:** notifications and outbox events are persisted in the same PostgreSQL transaction before dispatching to RabbitMQ.
- **Retries and DLQ replay:** failed deliveries back off exponentially up to 3 attempts before moving to `DeadLettered`, where operators can inspect each attempt and replay messages from the dashboard or API.
- **Signed webhooks with SSRF protection:** outgoing webhook requests include `X-PulseRelay-Timestamp` and `X-PulseRelay-Signature` (`sha256=...`) computed with the tenant secret, block private/loopback/metadata IPs (statically and after DNS resolution), and disable HTTP redirects.
- **Least-privilege API keys & JWT hardening:** `X-Api-Key` credentials are restricted to ingestion/listing and blocked (`403`) from management endpoints; JWT validation pins `HS256` and rotates refresh tokens on every use. See [SECURITY.md](SECURITY.md) for the full threat model.

## Quick Start

### Option 1: Docker Compose (full stack with PostgreSQL, RabbitMQ, and Mailpit)

```bash
docker compose up --build
```

Services:
- Dashboard: `http://localhost:3000`
- API & Swagger: `http://localhost:5050/swagger`
- RabbitMQ UI: `http://localhost:15672` (`guest` / `guest`)
- Mailpit Inbox: `http://localhost:8025`

### Option 2: Run locally with PostgreSQL

1. Create a local PostgreSQL database (for example, `pulserelay_dev`) and configure the connection string with `dotnet user-secrets` (or the `ConnectionStrings__DefaultConnection` environment variable):

```bash
dotnet user-secrets set "ConnectionStrings:DefaultConnection" \
  "Host=localhost;Port=5432;Database=pulserelay_dev;Username=postgres;Password=<your-password>" \
  --project src/PulseRelay.Api
```

2. Start the API (with transactional outbox and in-process queue consumer):

```bash
dotnet run --project src/PulseRelay.Api --urls http://localhost:5050
```

3. Start the React dashboard:

```bash
cd web
npm install
npm run dev
```

Open `http://localhost:5173` and click **Create a workspace**. Leave **Add sample data** checked to start with three templates and four deliveries, one of them in the DLQ so you can try a replay.

## API Example

```bash
curl -X POST http://localhost:5050/api/v1/notifications \
  -H "X-Api-Key: <your-api-key>" \
  -H "Idempotency-Key: order-4092-shipped" \
  -H "Content-Type: application/json" \
  -d '{
    "templateCode": "order-shipped",
    "recipient": "customer@example.com",
    "variables": {
      "customerName": "Ana",
      "orderId": "4092",
      "carrier": "Express"
    }
  }'
```

## Running Tests

Integration tests create and drop an isolated ephemeral PostgreSQL database per test run. Point `PULSERELAY_TEST_CONNECTION` (or `TestDatabase:AdminConnection` in `tests/PulseRelay.IntegrationTests` user-secrets) to a PostgreSQL server:

```bash
# Back-end unit, integration, and security tests (41 tests)
dotnet test

# Front-end unit tests and production build
cd web
npm test
npm run build
```
