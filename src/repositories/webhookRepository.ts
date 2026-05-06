import { Pool, PoolClient } from 'pg';
import { v4 as uuidv4 } from 'uuid';
import { WebhookEvent } from '../types';
import { pool } from '../db/pool';

function mapRowToWebhookEvent(row: Record<string, unknown>): WebhookEvent {
  return {
    id: row.id as string,
    paymentId: (row.payment_id ?? null) as string | null,
    gatewayEventId: row.gateway_event_id as string,
    rawPayload: (row.raw_payload ?? {}) as Record<string, unknown>,
    processed: row.processed as boolean,
    receivedAt: row.received_at as Date,
  };
}

export class WebhookRepository {
  private pool: Pool;

  constructor() {
    this.pool = pool;
  }

  private async query<T>(
    query: string,
    params?: any[],
    client?: PoolClient
  ): Promise<T[]> {
    const config: { text: string; values?: any[] } = { text: query };
    if (params && params.length > 0) {
      config.values = params;
    }
    const result = await (client ? client.query(config) : this.pool.query(config));
    return result.rows as T[];
  }

  async storeRaw(
    gatewayEventId: string,
    paymentId: string | null,
    payload: Record<string, unknown>
  ): Promise<WebhookEvent | null> {
    const id = uuidv4();
    const now = new Date();
    
    try {
      const rows = await this.query<Record<string, unknown>>(
        `INSERT INTO webhook_events (
          id, payment_id, gateway_event_id, raw_payload, received_at
        ) VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (gateway_event_id) DO NOTHING
        RETURNING *`,
        [id, paymentId, gatewayEventId, payload, now]
      );
      
      return rows.length ? mapRowToWebhookEvent(rows[0]!) : null;
    } catch (error: unknown) {
      console.error('Failed to store webhook event:', error);
      throw error;
    }
  }

  async markProcessed(id: string, client?: PoolClient): Promise<void> {
    await this.query(
      'UPDATE webhook_events SET processed = true WHERE id = $1',
      [id],
      client
    );
  }

  async findByGatewayEventId(gatewayEventId: string): Promise<WebhookEvent | null> {
    const rows = await this.query<Record<string, unknown>>(
      'SELECT * FROM webhook_events WHERE gateway_event_id = $1',
      [gatewayEventId]
    );
    return rows.length ? mapRowToWebhookEvent(rows[0]!) : null;
  }
}

export const webhookRepository = new WebhookRepository();
