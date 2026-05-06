import winston from "winston";

const logger = winston.createLogger({
  level: process.env.NODE_ENV === "production" ? "info" : "debug",
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json(),
  ),
  defaultMeta: { service: "payment-processing-system" },
  transports: [new winston.transports.Console()],
});

export function createRequestLogger(requestId: string) {
  return logger.child({ requestId });
}

export default logger;
