import config from "../config";
import { paymentRepository } from "../repositories/paymentRepository";
import logger from "../utils/logger";

let intervalHandle: NodeJS.Timeout | null = null;

export function startStaleLockWorker(): NodeJS.Timeout {
  if (intervalHandle) {
    throw new Error("Stale lock worker is already running");
  }

  intervalHandle = setInterval(async () => {
    try {
      const releasedCount = await paymentRepository.releaseStaleLocksInternal();
      if (releasedCount > 0) {
        logger.info("Released stale locks", { count: releasedCount });
      }
    } catch (error) {
      logger.error("Error releasing stale locks", { error: (error as Error).message });
    }
  }, config.payment.staleLockSweepIntervalMs);

  logger.info("Stale lock worker started", { intervalMs: config.payment.staleLockSweepIntervalMs });
  return intervalHandle;
}

export function stopStaleLockWorker(): void {
  if (!intervalHandle) {
    throw new Error("Stale lock worker is not running");
  }

  clearInterval(intervalHandle);
  intervalHandle = null;
  logger.info("Stale lock worker stopped");
}