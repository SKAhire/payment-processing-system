import {
  Payment,
  PaymentStatus,
  CreatePaymentRequest,
  PaymentEvent,
  GatewayOutcome,
  isValidTransition,
} from "../types";
import { paymentRepository } from "../repositories/paymentRepository";
import { paymentEventRepository } from "../repositories/paymentEventRepository";
import { gatewayService } from "./gatewayService";
import {
  PaymentNotFoundError,
  InvalidTransitionError,
  LockAcquisitionError,
  ValidationError,
} from "../utils/errors";
import { calculateNextRetryAt } from "../utils/backoff";
import logger from "../utils/logger";
import { withTransaction } from "../db/pool";
import { retryQueue } from "../workers/retryQueue";

function createPaymentLogger(paymentId: string) {
  return logger.child({ paymentId });
}

export class PaymentService {
  async initiatePayment(request: CreatePaymentRequest): Promise<Payment> {
    const log = logger.child({ idempotencyKey: request.idempotencyKey });

    log.info("Initiating payment");

    let isNew = false;

    const payment = await withTransaction(async (client): Promise<Payment> => {
      let payment = await paymentRepository.findByIdempotencyKey(
        request.idempotencyKey,
        client,
      );

      if (payment) {
        log.info("Returning existing payment for idempotency key");
        // If payment is failed, transition to permanently_failed since no more retries
        if (payment.status === PaymentStatus.FAILED) {
          const transitioned = await paymentRepository.transitionStatus(
            payment!.id,
            PaymentStatus.FAILED,
            PaymentStatus.PERMANENTLY_FAILED,
            {},
            client,
          );

          await paymentEventRepository.record(
            {
              paymentId: payment!.id,
              fromStatus: PaymentStatus.FAILED,
              toStatus: PaymentStatus.PERMANENTLY_FAILED,
              actor: "system",
              reason: `Max retries (${payment!.maxRetries}) exceeded`,
            },
            client,
          );

          return transitioned!;
        }
        return payment;
      }

      try {
        payment = await paymentRepository.create(request, undefined, client);
        isNew = true;
      } catch (err) {
        if (err instanceof ValidationError && err.details.some(d => d.field === 'idempotencyKey')) {
          payment = await paymentRepository.findByIdempotencyKey(request.idempotencyKey, client);
          if (!payment) throw err;
        } else {
          throw err;
        }
      }

      return payment!;
    });

    if (isNew) {
      const paymentLog = createPaymentLogger(payment.id);
      paymentLog.info("Payment created, starting processing");

      const finalPayment = await this.processPayment(payment.id);

      return finalPayment;
    }

    return payment;
  }

  async processPayment(
    paymentId: string,
    workerId?: string,
  ): Promise<Payment> {
    const log = createPaymentLogger(paymentId);

    log.info("Processing payment", { workerId });

    const payment = await paymentRepository.findById(paymentId);

    if (!payment) {
      throw new PaymentNotFoundError(paymentId);
    }

    const lockedPayment = await paymentRepository.acquireLock(
      paymentId,
      workerId || "system",
    );

    if (!lockedPayment) {
      throw new LockAcquisitionError(paymentId);
    }

    try {
      if (!isValidTransition(payment.status, PaymentStatus.PROCESSING)) {
        throw new InvalidTransitionError(
          payment.status,
          PaymentStatus.PROCESSING,
        );
      }

      const updatedPayment = await withTransaction(async (client) => {
        const transitioned = await paymentRepository.transitionStatus(
          paymentId,
          payment.status,
          PaymentStatus.PROCESSING,
          {},
          client,
        );

        if (!transitioned) {
          throw new Error("Failed to transition to PROCESSING");
        }

        if (payment.status === PaymentStatus.PENDING) {
          await paymentEventRepository.record(
            {
              paymentId,
              fromStatus: payment.status,
              toStatus: PaymentStatus.PROCESSING,
              actor: workerId || "system",
              reason: "Starting payment processing",
            },
            client,
          );
        }

        return transitioned;
      });

      const chargeResult = await gatewayService.charge({
        paymentId,
        amount: payment.amount,
        currency: payment.currency,
        metadata: payment.metadata,
      });

      let finalPayment: Payment;
      if (chargeResult.outcome === GatewayOutcome.SUCCESS) {
        finalPayment = await withTransaction(async (client) => {
          const updates: {
            gatewayReference?: string | null;
            lastError?: string | null;
            nextRetryAt?: Date | null;
            retryCount?: number;
          } = {
            lastError: null,
          };
          if (chargeResult.gatewayReference !== undefined) {
            updates.gatewayReference = chargeResult.gatewayReference;
          }

          const transitioned = await paymentRepository.transitionStatus(
            paymentId,
            PaymentStatus.PROCESSING,
            PaymentStatus.SUCCESS,
            updates,
            client,
          );

          const meta: Record<string, unknown> = {};
          if (chargeResult.gatewayReference) meta.gatewayReference = chargeResult.gatewayReference;
          if (chargeResult.rawResponse) meta.rawResponse = chargeResult.rawResponse;

          await paymentEventRepository.record(
            {
              paymentId,
              fromStatus: PaymentStatus.PROCESSING,
              toStatus: PaymentStatus.SUCCESS,
              actor: workerId || "system",
              reason: "Gateway charge successful",
              metadata: meta,
            },
            client,
          );

          return transitioned!;
        });
      } else {
        // FAILURE or TIMEOUT
        finalPayment = await this.handleFailure(
          updatedPayment,
          chargeResult.errorMessage || "Gateway error",
        );
      }

      if (finalPayment.status !== PaymentStatus.FAILED) {
        await paymentRepository.releaseLock(paymentId);
      }

      return finalPayment;
    } catch (err) {
      await paymentRepository.releaseLock(paymentId);
      throw err;
    }
  }

  async handleFailure(
    payment: Payment,
    errorMessage: string,
  ): Promise<Payment> {
    const log = createPaymentLogger(payment.id);

    const newRetryCount = payment.retryCount + 1;
    const maxRetries = payment.maxRetries;

    if (newRetryCount < maxRetries) {
      const nextRetryAt = calculateNextRetryAt(newRetryCount);

      const failedPayment = await withTransaction(async (client) => {
        const transitioned = await paymentRepository.transitionStatus(
          payment.id,
          payment.status,
          PaymentStatus.FAILED,
          {
            lastError: errorMessage,
            nextRetryAt,
            retryCount: newRetryCount,
          },
          client,
        );

        const meta: Record<string, unknown> = { nextRetryAt: nextRetryAt.toISOString() };
        if (errorMessage) meta.errorMessage = errorMessage;

        await paymentEventRepository.record(
          {
            paymentId: payment.id,
            fromStatus: payment.status,
            toStatus: PaymentStatus.FAILED,
            actor: "system",
            reason: `Retry ${newRetryCount}/${maxRetries}`,
            metadata: meta,
          },
          client,
        );

        return transitioned;
      });

      // Enqueue retry job
      const delayMs = nextRetryAt.getTime() - Date.now();
      await retryQueue.addRetryJob(payment.id, newRetryCount, delayMs);

      return failedPayment!;
    } else {
      const permanentPayment = await withTransaction(async (client) => {
        const transitioned = await paymentRepository.transitionStatus(
          payment.id,
          payment.status,
          PaymentStatus.PERMANENTLY_FAILED,
          {
            lastError: errorMessage,
          },
          client,
        );

        const meta: Record<string, unknown> = {};
        if (errorMessage) meta.errorMessage = errorMessage;

        await paymentEventRepository.record(
          {
            paymentId: payment.id,
            fromStatus: payment.status,
            toStatus: PaymentStatus.PERMANENTLY_FAILED,
            actor: "system",
            reason: `Max retries (${maxRetries}) exceeded`,
            metadata: meta,
          },
          client,
        );

        return transitioned;
      });

      return permanentPayment!;
    }
  }

  async getPayment(id: string): Promise<Payment> {
    const payment = await paymentRepository.findById(id);

    if (!payment) {
      throw new PaymentNotFoundError(id);
    }

    return payment;
  }

  async getPaymentEvents(paymentId: string): Promise<PaymentEvent[]> {
    return await paymentEventRepository.findByPaymentId(paymentId);
  }
}

export const paymentService = new PaymentService();