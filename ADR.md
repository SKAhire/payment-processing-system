### Question 0 - Tech Stack and Design Choices

We are using NodeJS with Typescript, Express, Postgres, Redis, BullMQ, and Docker for Postgres and Redis. Winston for logging, and rate-limiter-flexible for rate limiting. We are using Stripe for payment processing mockup - Reference: https://docs.stripe.com/api -.

We are using Layer-based architecture architecture.

For payment flow, we are not using frontend-initiated, client-confirmed payment flow  that are usually used in e-commerce sites. We are using subscription billing, marketplace payouts like method anywhere the server initiates the charge rather than waiting for a user to click pay on a hosted page.

### Question 1 - Database Schema Design and Migrations

We are using Postgres for our database. We have created a migration script to create the database schema. The reason behind using migrations is to keep the database schema in sync with the codebase. This way, we can easily update the schema without breaking the existing data.

#### Table and key columns

##### Payments Table
- **idempotency_key**: Client-supplied dedup key — if this already exists, return the existing payment instead of creating a new one.
- **amount**: Payment amount in smallest currency unit (paise/cents) stored as integer — never float because float math on money is broken.
- **gateway_reference**: Gateway-supplied unique identifier for the payment.
- **retry_count**: How many times this payment has been attempted so far.
- **max_retries**: Maximum number of times the payment can be retried.
- **next_retry_at**:Timestamp after which this payment is eligible for retry — the retry worker queries this to find what's due.
- **locked_at**: When the current worker locked this payment — non-null means someone is processing it right now, null means available.
- **locked_by**: Which worker instance holds the lock — for debugging stuck payments.

##### Payment Events Table
- **payment_id**: The payment this event is for.
- **from_status**: The previous status of the payment.
- **to_status**: The new status of the payment.
- **actor**: The user who caused the transition.
- **reason**: The reason for the transition.
- **metadata**: Any additional data associated with the transition.

##### Webhook Events Table
- **gateway_event_id**: Gateway-supplied unique identifier for the webhook event.
- **raw_payload**: The raw payload from the gateway.
- **processed**: Whether the webhook event has been processed.
- **received_at**: When the webhook event was received.

### Question 2 - Why choose Redis for Queues and rate limiting

The reason for choosing Redis do we can use it for both background job processing and rate limiting, so we don't relay on multiple libraries for the same functionality. BullMQ is a radis-based queueing with built-in support for retries, delayed jobs, and backoff strategies, which will be useful for implementing payment retry logic. And for rate limiting, we are using rate-limiter-flexible, which also uses Redis, and is more flexible than express-rate-limit. But the main reason is that we can configer rate-limiter-flexible to have muliple limiter instances for example, per-minute and per-day limits, that are important for protecting payment endpoints from abuse and accidental overuse.