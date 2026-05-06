import { v4 as uuidv4 } from "uuid";
import config from "../config";
import { GatewayChargeRequest, GatewayChargeResult, GatewayOutcome } from "../types";
import { GatewayTimeoutError } from "../utils/errors";
import { withTimeout, sleep } from "../utils/backoff";
import { gatewayCircuitBreaker } from "../utils/circuitBreaker";
import logger from "../utils/logger";

export class GatewayService {
  async charge(request: GatewayChargeRequest): Promise<GatewayChargeResult> {
    return gatewayCircuitBreaker.execute(async () => {
      const log = logger.child({ paymentId: request.paymentId });
      const random = Math.random();

      log.debug("Selected outcome", { random, amount: request.amount, currency: request.currency });

      log.info("Charge started", {
        amount: request.amount,
        currency: request.currency,
      });

      let outcome: GatewayOutcome;
      let gatewayReference: string | null = null;
      let errorMessage: string | null = null;
      let rawResponse: Record<string, unknown> | null = null;

      if (random < 0.40) {
        outcome = GatewayOutcome.SUCCESS;
        await sleep(this.randomBetween(200, 600));
        gatewayReference = `mock_pi_${uuidv4()}`;
        rawResponse = { status: "succeeded", simulatedCard: "visa_4242" };
      } else if (random < 0.55) {
        outcome = GatewayOutcome.SUCCESS;
        try {
          await withTimeout(
            sleep(this.randomBetween(2000, 4000)),
            config.payment.gatewayTimeoutMs
          );
          gatewayReference = `mock_pi_${uuidv4()}`;
          rawResponse = { status: "succeeded", simulatedCard: "visa_debit" };
        } catch (e) {
          if (e instanceof GatewayTimeoutError) {
            log.warn("Gateway timeout during slow_success outcome");
            outcome = GatewayOutcome.TIMEOUT;
            errorMessage = `Gateway timeout after ${config.payment.gatewayTimeoutMs}ms`;
            rawResponse = { code: "timeout" };
          } else {
            throw e;
          }
        }
      } else if (random < 0.75) {
        outcome = GatewayOutcome.FAILURE;
        await sleep(this.randomBetween(100, 300));
        errorMessage = "Your card has been declined.";
        rawResponse = {
          code: "card_declined",
          declineCode: "generic_decline",
          simulatedCard: "visa_declined",
        };
      } else if (random < 0.90) {
        outcome = GatewayOutcome.FAILURE;
        await sleep(this.randomBetween(100, 300));
        errorMessage = "Your card has insufficient funds.";
        rawResponse = {
          code: "card_declined",
          declineCode: "insufficient_funds",
          simulatedCard: "visa_insufficient_funds",
        };
      } else {
        outcome = GatewayOutcome.TIMEOUT;
        try {
          await withTimeout(
            new Promise<void>(() => {}),
            config.payment.gatewayTimeoutMs
          );
        } catch (e) {
          if (e instanceof GatewayTimeoutError) {
            log.warn("Gateway timeout during timeout outcome");
            errorMessage = `Gateway timeout after ${config.payment.gatewayTimeoutMs}ms`;
            rawResponse = { code: "timeout" };
          } else {
            throw e;
          }
        }
      }

      log.info("Charge result", { outcome });

      return {
        outcome,
        gatewayReference: gatewayReference ?? null,
        errorMessage: errorMessage ?? null,
        rawResponse: rawResponse ?? null,
      };
    });
  }

  private randomBetween(min: number, max: number): number {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }
}

export const gatewayService = new GatewayService();
