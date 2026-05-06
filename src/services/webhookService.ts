import crypto from 'crypto';
import config from '../config';
import { WebhookJobData, PaymentStatus, isValidTransition } from '../types';
import { webhookRepository } from '../repositories/webhookRepository';
import { paymentRepository } from '../repositories/paymentRepository';
import { paymentEventRepository } from '../repositories/paymentEventRepository';
import { ValidationError } from '../utils/errors';
import logger from '../utils/logger';
import { withTransaction } from '../db/pool';
import { webhookQueue } from '../workers/webhookQueue';

/**
 * Webhook Payload Format
 *
 * Since we have no real Stripe, our simulated webhooks use this shape:
 * {
 *   "id": "evt_<uuid>",
 *   "type": "payment.succeeded" | "payment.failed",
 *   "data": {
 *     "paymentId": "<internal payment UUID>",
 *     "gatewayReference": "mock_pi_<uuid>",
 *     "status": "succeeded" | "failed"
 *   }
 * }
 *
 * Clients can POST this payload to POST /webhooks/gateway with the header:
 * X-Webhook-Signature: <HMAC-SHA256 of raw body using WEBHOOK_SECRET>
 */

export class WebhookService {
  verifySignature(rawBody: string, signature: string): boolean {
    const hmac = crypto.createHmac('sha256', config.webhook.stripe.secret);
    hmac.update(rawBody);
    const expected = hmac.digest('hex');
    try {
      return crypto.timingSafeEqual(
        Buffer.from(signature, 'hex'),
        Buffer.from(expected, 'hex')
      );
    } catch {
      return false;
    }
  }

  async ingestWebhook(
    payload: Record<string, unknown>,
    signature: string,
    rawBody: string
  ): Promise<{ accepted: boolean; duplicate: boolean }> {
    if (!this.verifySignature(rawBody, signature)) {
      throw new ValidationError([{ field: 'signature', message: 'Invalid webhook signature', value: signature }]);
    }

    const gatewayEventId = payload.id as string;
    const paymentId = (payload.data as Record<string, unknown>)?.paymentId as string | null;

    const stored = await webhookRepository.storeRaw(gatewayEventId, paymentId, payload);
    if (stored === null) {
      return { accepted: true, duplicate: true };
    }

    await webhookQueue.addWebhookJob({
      webhookEventId: stored.id,
      paymentId: paymentId!,
      gatewayEventId,
      payload,
    });

    return { accepted: true, duplicate: false };
  }

  async processWebhook(
    webhookEventId: string,
    paymentId: string,
    payload: Record<string, unknown>
  ): Promise<void> {
    const payment = await paymentRepository.findById(paymentId);
    if (!payment) {
      logger.warn('Webhook received for unknown payment', { paymentId, webhookEventId });
      await webhookRepository.markProcessed(webhookEventId);
      return;
    }

    let incomingStatus: PaymentStatus;
    const eventType = payload.type as string;
    switch (eventType) {
      case 'payment.succeeded':
        incomingStatus = PaymentStatus.SUCCESS;
        break;
      case 'payment.failed':
        incomingStatus = PaymentStatus.FAILED;
        break;
      default:
        logger.warn('Unhandled webhook event type', { eventType, webhookEventId, paymentId });
        await webhookRepository.markProcessed(webhookEventId);
        return;
    }

    const gatewayEventId = payload.id as string;
    if (!isValidTransition(payment.status, incomingStatus)) {
      logger.warn('Invalid webhook transition ignored', {
        currentStatus: payment.status,
        incomingStatus,
        gatewayEventId,
        webhookEventId,
        paymentId,
      });
      await webhookRepository.markProcessed(webhookEventId);
      return;
    }

    await withTransaction(async (client) => {
      await paymentRepository.transitionStatus(paymentId, payment.status, incomingStatus, undefined, client);
      await paymentEventRepository.record({
        paymentId,
        fromStatus: payment.status,
        toStatus: incomingStatus,
        actor: 'webhook',
      }, client);
      await webhookRepository.markProcessed(webhookEventId, client);
    });
  }
}

export const webhookService = new WebhookService();