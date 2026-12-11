# PulseRelay

Multi-tenant notification and event orchestration hub built with .NET 10, React, TypeScript, PostgreSQL, and RabbitMQ.

PulseRelay provides a single ingestion API and management dashboard for dispatching Email, Webhook, and In-App notifications with tenant isolation, idempotency, transactional outbox delivery, exponential retries, and dead-letter replay.

## Architecture

```mermaid
flowchart LR
    Client[Client / Service] -->|JWT or X-Api-Key| API[PulseRelay.Api]
    Web[React + TS Dashboard] -->|Bearer JWT| API
    API -->|EF Core + Query Filters| DB[(PostgreSQL / SQLite)]
    API -->|Outbox Dispatcher| MQ[(RabbitMQ Exchange / DLQ)]
    MQ --> Worker[PulseRelay.Worker]
    Worker --> Email[SMTP / Mailpit]
    Worker --> Webhook[HTTP + HMAC-SHA256]
    Worker --> InApp[In-App Feed]
    Worker --> DB
```

### Project Layout

- `src/PulseRelay.Domain`: entities, state transitions, `TemplateRenderer`, and `WebhookSigner` (HMAC-SHA256).
- `src/PulseRelay.Application`: ports, DTO contracts, `AuthService`, `NotificationService`, and `DeliveryProcessor`.
- `src/PulseRelay.Infrastructure`: EF Core `DbContext` with per-tenant global query filters, PBKDF2 password hashing, JWT + API Key security, RabbitMQ publisher, outbox dispatcher, and channel senders.
- `src/PulseRelay.Api`: ASP.NET Core REST API with Swagger, per-tenant rate limiting, RFC 7807 ProblemDetails, and health checks.
- `src/PulseRelay.Worker`: background consumer listening to RabbitMQ queues with ack/nack and dead-letter routing.
- `web/`: React + TypeScript + Tailwind CSS dashboard (metrics, template editor with variable preview, send playground, delivery logs/DLQ replay, and API key management).
- `tests/`: xUnit unit tests and ASP.NET Core `WebApplicationFactory` integration tests.

## Key Engineering Features

- **Multi-tenancy:** every tenant-owned table is protected by EF Core global query filters resolved from either JWT claims or hashed `X-Api-Key` headers.
- **Idempotent ingestion:** duplicate requests carrying the same `Idempotency-Key` return the original notification without re-enqueueing.
- **Transactional Outbox:** notifications and outbox events are persisted in the same database transaction before dispatching to RabbitMQ.
- **Retries and DLQ replay:** failed deliveries back off exponentially up to 3 attempts before moving to `DeadLettered`, where operators can replay them from the UI or API.
- **Signed webhooks:** outgoing webhook requests include `X-PulseRelay-Timestamp` and `X-PulseRelay-Signature` (`sha256=...`) computed with the tenant secret.
- **Per-tenant rate limiting:** fixed-window rate limiter scoped by tenant ID on the ingestion endpoint.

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

### Option 2: Run locally without Docker (SQLite + in-process queue)

Terminal 1 (API + Outbox + local consumer):
```bash
dotnet run --project src/PulseRelay.Api --urls http://localhost:5050
```

Terminal 2 (React dashboard):
```bash
cd web
npm install
npm run dev
```

Open `http://localhost:5173` and click **Create tenant** to register your first isolated workspace.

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

```bash
# Back-end unit and integration tests
dotnet test

# Front-end unit tests and production build
cd web
npm test
npm run build
```
