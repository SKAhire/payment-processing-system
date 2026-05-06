import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import crypto from 'crypto';
import { setupTestDb, cleanupTestDb, closeTestDb } from '../helpers/testDb';
import { createTestApp } from '../helpers/testApp';
import { gatewayService } from '../../src/services/gatewayService';
import { paymentRepository } from '../../src/repositories/paymentRepository';
import { paymentEventRepository } from '../../src/repositories/paymentEventRepository';
import { GatewayOutcome, PaymentStatus } from '../../src/types';
import config from '../../src/config';

jest.mock('../../src/api/middlewares/rateLimiter', () => ({
  rateLimiterMiddleware: jest.fn((req: any, res: any, next: any) => next()),
}));

function generateSignature(body: string): string {
  const hmac = crypto.createHmac('sha256', config.webhook.stripe.secret);
  hmac.update(body);
  return hmac.digest('hex');
}

function buildWebhookPayload(paymentId: string, type: string, gatewayRef: string | null = null) {
  return {
    id: `evt_${uuidv4()}`,
    type,
    data: {
      paymentId,
      gatewayReference: gatewayRef,
      status: type === 'payment.succeeded' ? 'succeeded' : 'failed',
    },
  };
}

describe('POST /webhooks/gateway', () => {
  let paymentId: string;

  beforeAll(async () => {
    await setupTestDb();

    // Create a test payment
    const payment = await paymentRepository.create({
      idempotencyKey: uuidv4(),
      amount: 1000,
      currency: 'USD',
    });
    paymentId = payment.id;
  });

  beforeEach(async () => {
    await cleanupTestDb();
    jest.restoreAllMocks();

    // Recreate the payment for each test
    const payment = await paymentRepository.create({
      idempotencyKey: uuidv4(),
      amount: 1000,
      currency: 'USD',
    });
    paymentId = payment.id;
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it('missing X-Webhook-Signature header → 400', async () => {
    const app = createTestApp();
    const payload = buildWebhookPayload(paymentId, 'payment.succeeded');

    const response = await request(app)
      .post('/webhooks/gateway')
      .send(JSON.stringify(payload))
      .set('Content-Type', 'application/json');

    expect(response.status).toBe(400);
    expect(response.body.error.message).toContain('X-Webhook-Signature header is required');
  });

  it('invalid signature → 400, code VALIDATION_ERROR', async () => {
    const app = createTestApp();
    const payload = buildWebhookPayload(paymentId, 'payment.succeeded');

    const response = await request(app)
      .post('/webhooks/gateway')
      .send(JSON.stringify(payload))
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', 'invalid-signature');

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('valid signature, payment.succeeded → 200, { received: true, duplicate: false }, payment status in DB = "success", payment_events has entry with actor = "webhook"', async () => {
    const app = createTestApp();
    const payload = buildWebhookPayload(paymentId, 'payment.succeeded', 'mock_pi_webhook123');
    const body = JSON.stringify(payload);
    const signature = generateSignature(body);

    const response = await request(app)
      .post('/webhooks/gateway')
      .send(body)
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', signature);

    expect(response.status).toBe(200);
    expect(response.body.received).toBe(true);
    expect(response.body.duplicate).toBe(false);

    // Check payment status in DB
    const updatedPayment = await paymentRepository.findById(paymentId);
    expect(updatedPayment?.status).toBe('success');

    // Check payment events
    const events = await paymentEventRepository.findByPaymentId(paymentId);
    const webhookEvent = events.find(event => event.actor === 'webhook');
    expect(webhookEvent).toBeDefined();
    expect(webhookEvent?.toStatus).toBe('success');
  });

  it('valid signature, payment.failed → 200, payment status in DB = "failed"', async () => {
    const app = createTestApp();
    const payload = buildWebhookPayload(paymentId, 'payment.failed');
    const body = JSON.stringify(payload);
    const signature = generateSignature(body);

    const response = await request(app)
      .post('/webhooks/gateway')
      .send(body)
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', signature);

    expect(response.status).toBe(200);
    expect(response.body.received).toBe(true);

    // Check payment status in DB
    const updatedPayment = await paymentRepository.findById(paymentId);
    expect(updatedPayment?.status).toBe('failed');
  });

  it('duplicate webhook (same id twice) → both 200, second has duplicate: true, payment_events has exactly ONE webhook-actor entry', async () => {
    const app = createTestApp();
    const payload = buildWebhookPayload(paymentId, 'payment.succeeded', 'mock_pi_webhook123');
    const body = JSON.stringify(payload);
    const signature = generateSignature(body);

    // First webhook
    const response1 = await request(app)
      .post('/webhooks/gateway')
      .send(body)
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', signature);

    expect(response1.status).toBe(200);
    expect(response1.body.duplicate).toBe(false);

    // Second webhook with same ID
    const response2 = await request(app)
      .post('/webhooks/gateway')
      .send(body)
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', signature);

    expect(response2.status).toBe(200);
    expect(response2.body.duplicate).toBe(true);

    // Check payment events - should have exactly ONE webhook-actor entry
    const events = await paymentEventRepository.findByPaymentId(paymentId);
    const webhookEvents = events.filter(event => event.actor === 'webhook');
    expect(webhookEvents).toHaveLength(1);
  });

  it('late payment.failed after payment already success → 200 accepted, payment status remains "success", no new payment_event written', async () => {
    const app = createTestApp();

    // First set payment to success
    await paymentRepository.transitionStatus(paymentId, PaymentStatus.PENDING, PaymentStatus.SUCCESS, {
      gatewayReference: 'mock_pi_success123',
    });

    const initialEvents = await paymentEventRepository.findByPaymentId(paymentId);
    const initialEventCount = initialEvents.length;

    // Now send failed webhook
    const payload = buildWebhookPayload(paymentId, 'payment.failed');
    const body = JSON.stringify(payload);
    const signature = generateSignature(body);

    const response = await request(app)
      .post('/webhooks/gateway')
      .send(body)
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', signature);

    expect(response.status).toBe(200);
    expect(response.body.received).toBe(true);

    // Payment status should remain success
    const updatedPayment = await paymentRepository.findById(paymentId);
    expect(updatedPayment?.status).toBe('success');

    // No new payment event should be written
    const finalEvents = await paymentEventRepository.findByPaymentId(paymentId);
    expect(finalEvents.length).toBe(initialEventCount);
  });

  it('unknown event type → 200, payment unchanged', async () => {
    const app = createTestApp();
    const payload = {
      id: `evt_${uuidv4()}`,
      type: 'unknown.event',
      data: { paymentId },
    };
    const body = JSON.stringify(payload);
    const signature = generateSignature(body);

    const initialPayment = await paymentRepository.findById(paymentId);

    const response = await request(app)
      .post('/webhooks/gateway')
      .send(body)
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', signature);

    expect(response.status).toBe(200);
    expect(response.body.received).toBe(true);

    // Payment should be unchanged
    const updatedPayment = await paymentRepository.findById(paymentId);
    expect(updatedPayment?.status).toBe(initialPayment?.status);
  });

  it('malformed JSON body → 400', async () => {
    const app = createTestApp();
    const malformedBody = '{ invalid json }';
    const signature = generateSignature(malformedBody);

    const response = await request(app)
      .post('/webhooks/gateway')
      .send(malformedBody)
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', signature);

    expect(response.status).toBe(400);
    expect(response.body.error.message).toContain('Invalid JSON payload');
  });
});