import { Pool, PoolClient } from "pg";
import { v4 as uuidv4 } from "uuid";
import { PaymentEvent, PaymentStatus } from "../types";
import { pool } from "../db/pool";

function mapRowToPaymentEvent(row: Record<string, unknown>): PaymentEvent {
  return {
    id: row.id as string,
    paymentId: row.payment_id as string,
    fromStatus: (row.from_status ?? null) as PaymentStatus | null,
    toStatus: row.to_status as PaymentStatus,
    actor: row.actor as string,
    reason: (row.reason ?? null) as string | null,
    metadata: (row.metadata ?? {}) as Record<string, unknown>,
    occurredAt: row.occurred_at as Date,
  };
}

export class PaymentEventRepository {
  private pool: Pool;

  constructor() {
    this.pool = pool;
  }

  private async query<T>(
    query: string,
    params?: any[],
    client?: PoolClient,
  ): Promise<T[]> {
    const config: { text: string; values?: any[] } = { text: query };
    if (params && params.length > 0) {
      config.values = params;
    }
    const result = await (client
      ? client.query(config)
      : this.pool.query(config));
    return result.rows as T[];
  }

  async record(
    event: {
      paymentId: string;
      fromStatus?: PaymentStatus | null;
      toStatus: PaymentStatus;
      actor: string;
      reason?: string;
      metadata?: Record<string, unknown>;
    },
    client?: PoolClient,
  ): Promise<PaymentEvent> {
    const id = uuidv4();
    const now = new Date();

    const rows = await this.query<Record<string, unknown>>(
      `INSERT INTO payment_events (
        id, payment_id, from_status, to_status, actor, reason, metadata, occurred_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING *`,
      [
        id,
        event.paymentId,
        event.fromStatus ?? null,
        event.toStatus,
        event.actor,
        event.reason ?? null,
        event.metadata ?? {},
        now,
      ],
      client,
    );

    return mapRowToPaymentEvent(rows[0]!);
  }

  async findByPaymentId(paymentId: string): Promise<PaymentEvent[]> {
    const rows = await this.query<Record<string, unknown>>(
      "SELECT * FROM payment_events WHERE payment_id = $1 ORDER BY occurred_at ASC",
      [paymentId],
    );
    return rows.map(mapRowToPaymentEvent);
  }
}

export const paymentEventRepository = new PaymentEventRepository();
