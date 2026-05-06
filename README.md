# Payment Processing System

A production-grade, distributed payment processing system that simulates real-world payment gateway behavior. Built with Node.js, TypeScript, Express, PostgreSQL, Redis, and BullMQ.

## Features

### Core Functionality
- **Payment Lifecycle**: Full state management (pending → processing → success/failed → permanently_failed/refunded)
- **Idempotency**: UUID v4-based idempotency keys prevent duplicate payments
- **Concurrency Control**: Optimistic locking with stale lock cleanup
- **Retry Logic**: Exponential backoff with jitter, configurable max attempts
- **Circuit Breaker**: Protects against cascade failures from gateway issues
- **Rate Limiting**: Redis-based per-IP rate limiting (configurable windows)

### Architecture Highlights
- Layered architecture (Controllers → Services → Repositories)
- Event sourcing via immutable payment_events audit log
- BullMQ queues for async retry and webhook processing
- Transactional state transitions ensuring consistency
- Structured JSON logging with request IDs
- Comprehensive error handling with typed errors

### Observability
- Winston-based JSON logging
- Request tracing via request IDs
- Payment event history for audit trails
- Health checks with dependency monitoring

## Tech Stack

- **Runtime**: Node.js 20+, TypeScript 6
- **Web Framework**: Express 5
- **Database**: PostgreSQL 14+ with migrations
- **Queue & Cache**: Redis 7+ (BullMQ, rate-limiter-flexible)
- **Logging**: Winston
- **Validation**: Zod
- **Testing**: Jest, Supertest

## Quick Start

### Prerequisites

- Node.js 20+
- PostgreSQL 14+
- Redis 7+
- Docker & Docker Compose (optional)

### Using Docker Compose (Recommended)

```bash
# Start all dependencies
docker-compose up -d

# Install dependencies
npm install

# Run migrations
npm run migrate

# Start the server
npm run dev
```

The API will be available at `http://localhost:3000`.

### Manual Setup

1. **Clone and install**

```bash
npm install
```

2. **Configure environment**

```bash
cp .env.example .env
# Edit .env with your database and Redis credentials
```

3. **Set up database**

```bash
# Create a PostgreSQL database
createdb payment_processing

# Run migrations
npm run migrate
```

4. **Start the server**

```bash
npm run dev
```

## API Reference

### Base URL
```
http://localhost:3000/api/v1
```

### Authentication
Currently uses header-based idempotency keys for create operations.

### Endpoints

#### Create Payment
```http
POST /payments
Idempotency-Key: <uuid-v4>
Content-Type: application/json

{
  "amount": 1000,
  "currency": "USD",
  "metadata": {
    "customerId": "cust_123",
    "description": "Monthly subscription"
  }
}
```

**Response (201)**
```json
{
  "id": "uuid",
  "idempotencyKey": "uuid",
  "amount": 1000,
  "currency": "USD",
  "status": "pending|processing|success|failed|permanently_failed",
  "gatewayReference": "mock_pi_...",
  "retryCount": 0,
  "lastError": null,
  "metadata": {},
  "createdAt": "2025-01-01T00:00:00.000Z",
  "updatedAt": "2025-01-01T00:00:00.000Z"
}
```

#### Get Payment
```http
GET /payments/:id
```

**Response (200)**
```json
{
  "id": "uuid",
  "idempotencyKey": "uuid",
  "amount": 1000,
  "currency": "USD",
  "status": "success",
  "gatewayReference": "mock_pi_...",
  "retryCount": 0,
  "lastError": null,
  "metadata": {},
  "createdAt": "...",
  "updatedAt": "..."
}
```

#### Get Payment Events
```http
GET /payments/:id/events
```

**Response (200)**
```json
[
  {
    "id": "uuid",
    "paymentId": "uuid",
    "fromStatus": null,
    "toStatus": "pending",
    "actor": "system",
    "reason": "Payment created",
    "metadata": {},
    "occurredAt": "2025-01-01T00:00:00.000Z"
  },
  ...
]
```

#### Webhook Endpoint
```http
POST /webhooks/gateway
Content-Type: application/json
X-Webhook-Signature: <hmac-sha256>

{
  "id": "evt_uuid",
  "type": "payment.succeeded|payment.failed",
  "data": {
    "paymentId": "uuid",
    "gatewayReference": "mock_pi_...",
    "status": "succeeded|failed"
  }
}
```

**Response (200)**
```json
{
  "received": true,
  "duplicate": false
}
```

### Health Check

```http
GET /health
```

**Response (200)**
```json
{
  "status": "ok",
  "db": "ok",
  "redis": "ok",
  "uptime": 1234.56,
  "timestamp": "2025-01-01T00:00:00.000Z"
}
```

## Configuration

Environment variables:

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | 3000 | Server port |
| `DB_HOST` | localhost | PostgreSQL host |
| `DB_PORT` | 5432 | PostgreSQL port |
| `DB_NAME` | payment_processing | Database name |
| `DB_USER` | postgres | Database user |
| `DB_PASSWORD` | | Database password |
| `DB_POOL_MIN` | 2 | Min DB connections |
| `DB_POOL_MAX` | 10 | Max DB connections |
| `REDIS_HOST` | localhost | Redis host |
| `REDIS_PORT` | 6379 | Redis port |
| `REDIS_PASSWORD` | | Redis password (optional) |
| `MAX_RETRIES` | 3 | Max payment retry attempts |
| `BASE_BACKOFF_DELAY_MS` | 1000 | Base retry delay |
| `GATEWAY_TIMEOUT_MS` | 5000 | Gateway call timeout |
| `LOCK_TTL_MINUTES` | 10 | Lock expiration (minutes) |
| `STALE_LOCK_SWEEP_INTERVAL_MS` | 60000 | Stale lock cleanup interval |
| `RATE_LIMIT_WINDOW_MS` | 60000 | Rate limit window (ms) |
| `RATE_LIMIT_MAX_REQUESTS` | 100 | Max requests per window |
| `CIRCUIT_BREAKER_FAILURE_THRESHOLD` | 5 | Failures to open circuit |
| `CIRCUIT_BREAKER_SUCCESS_THRESHOLD` | 2 | Successes to close circuit |
| `CIRCUIT_BREAKER_TIMEOUT_MS` | 30000 | Open → half-open delay |
| `STRIPE_SECRET_KEY` | | Webhook signing secret |
| `STRIPE_WEBHOOK_SECRET` | | Webhook verification secret |
| `NODE_ENV` | development | Environment |

See `.env.example` for full list.

## State Machine

```
    ┌─────────┐
    │ PENDING │
    └────┬────┘
         │ only transition
         ▼
    ┌──────────┐     ┌──────────┐
    │PROCESSING│────▶│  SUCCESS │
    └────┬─────┘     └──────────┘
         │ │
  ┌──────┘ └───────┐
  ▼                ▼
┌──────┐      ┌─────────────┐
│FAILED│─────▶│PERMANENTLY_ │
└──────┘      │  FAILED     │
              └─────────────┘
```

- **pending → processing**: Payment picked up by worker
- **processing → success**: Gateway succeeded
- **processing → failed**: Gateway declined/timeout (retryable)
- **failed → processing**: Retry attempt
- **failed → permanently_failed**: Exhausted retries (terminal)
- **success → refunded**: Refund issued (future extension)

Invalid transitions are rejected with `409 INVALID_TRANSITION`.

## Concurrency Model

- Workers compete to acquire locks via `locked_at IS NULL` check
- First worker wins; others get `409 LOCK_ACQUISITION_FAILED`
- Locks auto-expire after `LOCK_TTL_MINUTES` (sweeper reclaims)
- Race-condition safe: lock acquisition + state transition in single transaction

## Retry Strategy

1. Payment fails → status set to `failed`, `next_retry_at = now + backoff(attempt)`
2. Retry worker polls: `WHERE status=failed AND next_retry_at<=NOW() AND locked_at IS NULL`
3. Exponential backoff with jitter: `delay = min(1000 * 2^attempt + random, 60000)`
4. After `max_retries` → `permanently_failed` (terminal)

## Testing

```bash
# All tests with coverage
npm test

# Watch mode
npm run test:watch

# Type checking
npm run lint
```

Test coverage report generated in `coverage/`.

### Test Suites
- **unit/**: State machine, backoff calculation, circuit breaker
- **integration/**: Payment flow, webhook handling, concurrency control

## Project Structure

```
src/
├── api/              # HTTP layer
│   ├── controllers/  # Request handlers
│   ├── middlewares/  # Express middleware
│   └── routes/       # Route definitions
├── config/           # Environment configuration
├── db/               # Database & migrations
├── repositories/     # Data access layer
├── services/         # Business logic
├── types/            # TypeScript interfaces
├── utils/            # Helpers (logger, errors, backoff, circuit breaker)
├── workers/          # Background job processors
└── index.ts          # Application entry point

tests/
├── unit/
├── integration/
└── helpers/
```

## Operational Notes

### Graceful Shutdown
Handles `SIGTERM`/`SIGINT`: stops workers, closes DB/Redis pools, exits.

### Circuit Breaker
Wraps gateway calls. Opens after `CIRCUIT_BREAKER_FAILURE_THRESHOLD` consecutive failures; half-open after `CIRCUIT_BREAKER_TIMEOUT_MS`; closes after `CIRCUIT_BREAKER_SUCCESS_THRESHOLD` successes.

> **Note**: Current circuit breaker is in-memory per process. For multi-instance deployments, store state in Redis.

### Rate Limiting
Redis-based sliding window rate limiter (default: 100 req/min per IP). Middleware available but commented out in routes for local development; enable in production.

### Webhook Security
Uses HMAC-SHA256 signature verification. Configure `STRIPE_WEBHOOK_SECRET` to match gateway secrets.

## Development

```bash
# Start with hot reload
npm run dev

# Build for production
npm run build

# Run migrations
npm run migrate

# Run linter
npm run lint
```

### Adding Migrations
Edit `src/db/migrate.ts` — append new migration objects to the `migrations` array. Each migration has `version`, `name`, and `up` function.

## Production Considerations

- **Circuit Breaker**: Replace in-memory with Redis-backed state for multi-instance coordination
- **Monitoring**: Add metrics (Prometheus) and distributed tracing (OpenTelemetry)
- **Secrets**: Use secret manager (AWS Secrets Manager, HashiCorp Vault)
- **Queue Persistence**: Configure Redis AOF/RDB for BullMQ durability
- **Read Replicas**: Route read queries (GET) to replicas
- **API Documentation**: Generate OpenAPI spec from code annotations

