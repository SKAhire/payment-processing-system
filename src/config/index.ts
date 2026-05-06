import "dotenv/config";

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function optionalNumber(name: string, defaultValue: number): number {
  const value = process.env[name];
  if (!value) return defaultValue;
  const parsed = parseInt(value, 10);
  if (Number.isNaN(parsed)) {
    throw new Error(`Invalid number for ${name}: ${value}`);
  }
  return parsed;
}

const env = process.env.NODE_ENV || "development";
const isProduction = env === "production";
const isTest = env === "test";

const config = Object.freeze({
  env,
  isProduction,
  isTest,
  port: optionalNumber("PORT", 3000),

  db: Object.freeze({
    host: required("DB_HOST"),
    port: optionalNumber("DB_PORT", 5432),
    name: required("DB_NAME"),
    user: required("DB_USER"),
    password: required("DB_PASSWORD"),
    poolMin: optionalNumber("DB_POOL_MIN", 2),
    poolMax: optionalNumber("DB_POOL_MAX", 10),
  }),

  redis: Object.freeze({
    host: required("REDIS_HOST"),
    port: optionalNumber("REDIS_PORT", 6379),
    password: process.env.REDIS_PASSWORD,
  }),

  stripe: Object.freeze({
    secretKey: required("STRIPE_SECRET_KEY"),
    webhookSecret: required("STRIPE_WEBHOOK_SECRET"),
  }),

  rateLimit: Object.freeze({
    windowMs: optionalNumber("RATE_LIMIT_WINDOW_MS", 900000),
    maxRequests: optionalNumber("RATE_LIMIT_MAX_REQUESTS", 100),
  }),
});

export default config;
