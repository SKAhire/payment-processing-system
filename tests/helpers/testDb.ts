import { pool } from '../../src/db/pool';
import { runMigrations } from '../../src/db/migrate';

export async function setupTestDb(): Promise<void> {
  // Run migrations on test database
  await runMigrations();
}

export async function cleanupTestDb(): Promise<void> {
  // Delete in FK-safe order
  await pool.query('DELETE FROM webhook_events');
  await pool.query('DELETE FROM payment_events');
  await pool.query('DELETE FROM payments');
}

export async function closeTestDb(): Promise<void> {
  // Close DB pool - commented out to avoid issues with parallel tests
  // await pool.end();
}