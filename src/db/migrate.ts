import { pool } from './pool';

interface Migration {
  version: number;
  name: string;
  up: (client: import('pg').PoolClient) => Promise<void>;
}

const migrations: Migration[] = [
  {
    version: 1,
    name: 'create_payments_table',
    up: async (client) => {
      await client.query(`
        CREATE TYPE payment_status AS ENUM (
          'pending',
          'processing',
          'success',
          'failed',
          'permanently_failed',
          'refunded'
        );
      `);

      await client.query(`
        CREATE TABLE payments (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          idempotency_key VARCHAR(255) UNIQUE NOT NULL,
          amount BIGINT NOT NULL CHECK (amount > 0),
          currency CHAR(3) NOT NULL,
          status payment_status NOT NULL DEFAULT 'pending',
          gateway_reference VARCHAR(255),
          retry_count INT NOT NULL DEFAULT 0,
          max_retries INT NOT NULL DEFAULT 3,
          next_retry_at TIMESTAMPTZ,
          locked_at TIMESTAMPTZ,
          locked_by VARCHAR(255),
          last_error TEXT,
          metadata JSONB NOT NULL DEFAULT '{}',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await client.query(`
        CREATE UNIQUE INDEX idx_payments_idempotency_key ON payments(idempotency_key);
      `);

      await client.query(`
        CREATE INDEX idx_payments_failed_retry ON payments(status, next_retry_at, locked_at) 
        WHERE status = 'failed';
      `);

      await client.query(`
        CREATE INDEX idx_payments_locked ON payments(locked_at) 
        WHERE locked_at IS NOT NULL;
      `);

      await client.query(`
        CREATE INDEX idx_payments_status_created ON payments(status, created_at);
      `);
    },
  },
  {
    version: 2,
    name: 'create_payment_events_table',
    up: async (client) => {
      await client.query(`
        CREATE TABLE payment_events (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
          from_status payment_status,
          to_status payment_status NOT NULL,
          actor VARCHAR(100) NOT NULL DEFAULT 'system',
          reason TEXT,
          metadata JSONB NOT NULL DEFAULT '{}',
          occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await client.query(`
        CREATE INDEX idx_payment_events_payment_id ON payment_events(payment_id, occurred_at);
      `);
    },
  },
  {
    version: 3,
    name: 'create_webhook_events_table',
    up: async (client) => {
      await client.query(`
        CREATE TABLE webhook_events (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          payment_id UUID REFERENCES payments(id) ON DELETE SET NULL,
          gateway_event_id VARCHAR(255) NOT NULL,
          raw_payload JSONB NOT NULL,
          processed BOOLEAN NOT NULL DEFAULT false,
          received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await client.query(`
        CREATE UNIQUE INDEX idx_webhook_events_gateway_id ON webhook_events(gateway_event_id);
      `);

      await client.query(`
        CREATE INDEX idx_webhook_events_unprocessed ON webhook_events(processed, received_at) 
        WHERE processed = false;
      `);
    },
  },
];

async function ensureSchemaMigrationsTable(client: import('pg').PoolClient): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INT PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

async function getAppliedMigrations(client: import('pg').PoolClient): Promise<number[]> {
  const result = await client.query<{ version: number }>(
    'SELECT version FROM schema_migrations ORDER BY version'
  );
  return result.rows.map(row => row.version);
}

async function recordMigration(client: import('pg').PoolClient, version: number, name: string): Promise<void> {
  await client.query(
    'INSERT INTO schema_migrations (version, name) VALUES ($1, $2)',
    [version, name]
  );
}

export async function runMigrations(): Promise<void> {
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    await ensureSchemaMigrationsTable(client);
    const applied = await getAppliedMigrations(client);
    
    for (const migration of migrations) {
      if (applied.includes(migration.version)) {
        console.log(`Migration ${migration.version} (${migration.name}) already applied, skipping`);
        continue;
      }
      
      console.log(`Running migration ${migration.version}: ${migration.name}...`);
      await migration.up(client);
      await recordMigration(client, migration.version, migration.name);
      console.log(`Migration ${migration.version} completed`);
    }
    
    await client.query('COMMIT');
    console.log('All migrations completed successfully');
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Migration failed:', error);
    throw error;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  runMigrations().catch((err) => {
    console.error('Failed to run migrations:', err);
    process.exit(1);
  });
}
