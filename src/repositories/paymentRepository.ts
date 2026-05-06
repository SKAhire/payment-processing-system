import { Pool, PoolClient } from "pg";
import { v4 as uuidv4 } from "uuid";
import config from "../config";
import {
  Payment,
  PaymentStatus,
  CreatePaymentRequest,
  PaymentResponse,
} from "../types";
import { ValidationError } from "../utils/errors";
import { pool } from "../db/pool";
import { paymentEventRepository } from "./paymentEventRepository";

function mapRowToPayment(row: Record<string, unknown>): Payment {
  return {
    id: row.id as string,
    idempotencyKey: row.idempotency_key as string,
    amount: parseInt(row.amount as string, 10),
    currency: row.currency as string,
    status: row.status as PaymentStatus,
    gatewayReference: (row.gateway_reference ?? null) as string | null,
    retryCount: row.retry_count as number,
    maxRetries: row.max_retries as number,
    nextRetryAt: (row.next_retry_at ?? null) as Date | null,
    lockedAt: (row.locked_at ?? null) as Date | null,
    lockedBy: (row.locked_by ?? null) as string | null,
    lastError: (row.last_error ?? null) as string | null,
    metadata: (row.metadata ?? {}) as Record<string, unknown>,
    createdAt: row.created_at as Date,
    updatedAt: row.updated_at as Date,
  };
}

export class PaymentRepository {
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

  async create(
    request: CreatePaymentRequest,
    maxRetries?: number,
    client?: PoolClient,
  ): Promise<Payment> {
    const id = uuidv4();
    const now = new Date();

    try {
      const rows = await this.query<Record<string, unknown>>(
        `INSERT INTO payments (
          id, idempotency_key, amount, currency, status,
          max_retries, metadata, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        RETURNING *`,
        [
          id,
          request.idempotencyKey,
          request.amount,
          request.currency,
          PaymentStatus.PENDING,
          maxRetries ?? config.payment.maxRetries,
          request.metadata ?? {},
          now,
          now,
        ],
        client,
      );

      const payment = mapRowToPayment(rows[0]!);

      // Record initial event: null -> pending
      await paymentEventRepository.record(
        {
          paymentId: id,
          fromStatus: null,
          toStatus: PaymentStatus.PENDING,
          actor: "system",
          reason: "Payment created",
        },
        client,
      );

      return payment;
    } catch (error: unknown) {
      const pgError = error as { code?: string };
      if (pgError.code === "23505") {
        throw new ValidationError([
          {
            field: "idempotencyKey",
            message: "Duplicate idempotency key",
            value: request.idempotencyKey,
          },
        ]);
      }
      throw error;
    }
  }

  async findById(id: string, client?: PoolClient): Promise<Payment | null> {
    const rows = await this.query<Record<string, unknown>>(
      "SELECT * FROM payments WHERE id = $1",
      [id],
      client,
    );
    return rows.length ? mapRowToPayment(rows[0]!) : null;
  }

  async findByIdempotencyKey(key: string, client?: PoolClient): Promise<Payment | null> {
    const rows = await this.query<Record<string, unknown>>(
      "SELECT * FROM payments WHERE idempotency_key = $1",
      [key],
      client,
    );
    return rows.length ? mapRowToPayment(rows[0]!) : null;
  }

  async transitionStatus(
    paymentId: string,
    fromStatus: PaymentStatus,
    toStatus: PaymentStatus,
    updates?: {
      gatewayReference?: string | null;
      lastError?: string | null;
      nextRetryAt?: Date | null;
      retryCount?: number;
    },
    client?: PoolClient,
  ): Promise<Payment | null> {
    const setClause: string[] = ["status = $3", "updated_at = NOW()"];
    const values: unknown[] = [paymentId, fromStatus, toStatus];
    let paramIdx = 4;

    if (updates) {
      if (updates.gatewayReference !== undefined) {
        setClause.push(`gateway_reference = $${paramIdx++}`);
        values.push(updates.gatewayReference);
      }
      if (updates.lastError !== undefined) {
        setClause.push(`last_error = $${paramIdx++}`);
        values.push(updates.lastError);
      }
      if (updates.nextRetryAt !== undefined) {
        setClause.push(`next_retry_at = $${paramIdx++}`);
        values.push(updates.nextRetryAt);
      }
      if (updates.retryCount !== undefined) {
        setClause.push(`retry_count = $${paramIdx++}`);
        values.push(updates.retryCount);
      }
    }

    const sql = `
      UPDATE payments 
      SET ${setClause.join(", ")}
      WHERE id = $1 AND status = $2
      RETURNING *
    `;

    const rows = await this.query<Record<string, unknown>>(sql, values, client);
    return rows.length ? mapRowToPayment(rows[0]!) : null;
  }

  async acquireLock(
    paymentId: string,
    workerId: string,
    client?: PoolClient,
  ): Promise<Payment | null> {
    const rows = await this.query<Record<string, unknown>>(
      `UPDATE payments
       SET locked_at = NOW(), locked_by = $2
       WHERE id = $1 AND locked_at IS NULL AND status IN ('pending', 'failed')
       RETURNING *`,
      [paymentId, workerId],
      client,
    );
    return rows.length ? mapRowToPayment(rows[0]!) : null;
  }

  async releaseLock(paymentId: string, client?: PoolClient): Promise<void> {
    await this.query(
      "UPDATE payments SET locked_at = NULL, locked_by = NULL WHERE id = $1",
      [paymentId],
      client,
    );
  }

  async findEligibleForRetry(
    limit: number = 10,
    client?: PoolClient,
  ): Promise<Payment[]> {
    const rows = await this.query<Record<string, unknown>>(
      `SELECT * FROM payments 
       WHERE status = $1 
         AND next_retry_at <= NOW() 
         AND locked_at IS NULL 
         AND retry_count < max_retries
       ORDER BY next_retry_at ASC 
       LIMIT $2`,
      [PaymentStatus.FAILED, limit],
      client,
    );
    return rows.map(mapRowToPayment);
  }

  async releaseStaleLocksInternal(client?: PoolClient): Promise<number> {
    const ttlMinutes = config.payment.lockTtlMinutes;
    const result = await (client
      ? client.query(
          `UPDATE payments 
           SET locked_at = NULL, locked_by = NULL 
           WHERE locked_at < NOW() - INTERVAL '${ttlMinutes} minutes' 
           RETURNING id`,
        )
      : this.pool.query(
          `UPDATE payments 
           SET locked_at = NULL, locked_by = NULL 
           WHERE locked_at < NOW() - INTERVAL '${ttlMinutes} minutes' 
           RETURNING id`,
        ));
    return result.rowCount ?? 0;
  }
}

export const paymentRepository = new PaymentRepository();
