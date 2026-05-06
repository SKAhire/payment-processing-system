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

function requiredNumber(name: string): number {
  const value = required(name);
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
  port: optionalNumber("PORT", 3000),
  isProduction,
  isTest,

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
    password: process.env.REDIS_PASSWORD || undefined,
  }),

  stripe: Object.freeze({
    secretKey: required("STRIPE_SECRET_KEY"),
    webhookSecret: required("STRIPE_WEBHOOK_SECRET"),
  }),

  payment: Object.freeze({
    maxRetries: optionalNumber("MAX_RETRIES", 3),
    baseBackoffDelayMs: optionalNumber("BASE_BACKOFF_DELAY_MS", 1000),
    gatewayTimeoutMs: optionalNumber("GATEWAY_TIMEOUT_MS", 5000),
    lockTtlMinutes: optionalNumber("LOCK_TTL_MINUTES", 10),
    staleLockSweepIntervalMs: optionalNumber(
      "STALE_LOCK_SWEEP_INTERVAL_MS",
      60000,
    ),
  }),

  rateLimit: Object.freeze({
    windowMs: optionalNumber("RATE_LIMIT_WINDOW_MS", 60000),
    maxRequests: optionalNumber("RATE_LIMIT_MAX_REQUESTS", 100),
  }),

  circuitBreaker: Object.freeze({
    failureThreshold: optionalNumber("CIRCUIT_BREAKER_FAILURE_THRESHOLD", 5),
    successThreshold: optionalNumber("CIRCUIT_BREAKER_SUCCESS_THRESHOLD", 2),
    timeoutMs: optionalNumber("CIRCUIT_BREAKER_TIMEOUT_MS", 30000),
  }),

  webhook: Object.freeze({
    stripe: Object.freeze({
      secret: required("STRIPE_WEBHOOK_SECRET"),
    }),
  }),
});

export default config;
