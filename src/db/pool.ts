import { Pool, PoolClient } from "pg";
import config from "../config";
import logger from "../utils/logger";

const connectionString = `postgres://${config.db.user}:${config.db.password}@${config.db.host}:${config.db.port}/${config.db.name}`;

export const pool = new Pool({
  connectionString,
  min: config.db.poolMin,
  max: config.db.poolMax,
  ssl: config.isProduction ? { rejectUnauthorized: false } : false,
});

pool.on("connect", () => {
  logger.info("Database pool connected");
});

pool.on("error", (err) => {
  logger.error("Database pool error", { error: err.message, stack: err.stack });
});

export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function closePool(): Promise<void> {
  await pool.end();
  logger.info("Database pool closed");
}
