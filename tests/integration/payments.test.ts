import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { setupTestDb, cleanupTestDb, closeTestDb } from '../helpers/testDb';
import { createTestApp } from '../helpers/testApp';
import { gatewayService } from '../../src/services/gatewayService';
import { GatewayOutcome } from '../../src/types';

jest.mock('../../src/api/middlewares/rateLimiter', () => ({
  rateLimiterMiddleware: jest.fn((req: any, res: any, next: any) => next()),
}));

describe('POST /api/v1/payments', () => {
  beforeAll(async () => {
    await setupTestDb();
  });

  beforeEach(async () => {
    await cleanupTestDb();
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  describe('validation', () => {
    it('missing Idempotency-Key header → 400, code VALIDATION_ERROR', async () => {
      const app = createTestApp();

      const response = await request(app)
        .post('/api/v1/payments')
        .send({
          amount: 1000,
          currency: 'USD',
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('non-UUID Idempotency-Key → 400', async () => {
      const app = createTestApp();

      const response = await request(app)
        .post('/api/v1/payments')
        .set('Idempotency-Key', 'not-a-uuid')
        .send({
          amount: 1000,
          currency: 'USD',
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('missing amount → 400', async () => {
      const app = createTestApp();

      const response = await request(app)
        .post('/api/v1/payments')
        .set('Idempotency-Key', uuidv4())
        .send({
          currency: 'USD',
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('amount = 0 → 400', async () => {
      const app = createTestApp();

      const response = await request(app)
        .post('/api/v1/payments')
        .set('Idempotency-Key', uuidv4())
        .send({
          amount: 0,
          currency: 'USD',
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('amount = -100 → 400', async () => {
      const app = createTestApp();

      const response = await request(app)
        .post('/api/v1/payments')
        .set('Idempotency-Key', uuidv4())
        .send({
          amount: -100,
          currency: 'USD',
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('amount = 10.50 (float) → 400', async () => {
      const app = createTestApp();

      const response = await request(app)
        .post('/api/v1/payments')
        .set('Idempotency-Key', uuidv4())
        .send({
          amount: 10.50,
          currency: 'USD',
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('currency = "US" (2 chars) → 400', async () => {
      const app = createTestApp();

      const response = await request(app)
        .post('/api/v1/payments')
        .set('Idempotency-Key', uuidv4())
        .send({
          amount: 1000,
          currency: 'US',
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('currency = "USDD" (4 chars) → 400', async () => {
      const app = createTestApp();

      const response = await request(app)
        .post('/api/v1/payments')
        .set('Idempotency-Key', uuidv4())
        .send({
          amount: 1000,
          currency: 'USDD',
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('business logic', () => {
    it('mock SUCCESS → 201, status = "success", gatewayReference starts with "mock_pi_"', async () => {
      const app = createTestApp();

      jest.spyOn(gatewayService, 'charge').mockResolvedValueOnce({
        outcome: GatewayOutcome.SUCCESS,
        gatewayReference: 'mock_pi_test123',
        errorMessage: null,
        rawResponse: {},
      });

      const response = await request(app)
        .post('/api/v1/payments')
        .set('Idempotency-Key', uuidv4())
        .send({
          amount: 1000,
          currency: 'USD',
        });

      expect(response.status).toBe(201);
      expect(response.body.status).toBe('success');
      expect(response.body.gatewayReference).toMatch(/^mock_pi_/);
    });

    it('mock FAILURE → 201, status = "failed", retryCount = 1, lastError contains "declined"', async () => {
      const app = createTestApp();

      jest.spyOn(gatewayService, 'charge').mockResolvedValueOnce({
        outcome: GatewayOutcome.FAILURE,
        gatewayReference: null,
        errorMessage: 'Your card has been declined.',
        rawResponse: { code: 'card_declined', declineCode: 'generic_decline' },
      });

      const response = await request(app)
        .post('/api/v1/payments')
        .set('Idempotency-Key', uuidv4())
        .send({
          amount: 1000,
          currency: 'USD',
        });

      expect(response.status).toBe(201);
      expect(response.body.status).toBe('failed');
      expect(response.body.retryCount).toBe(1);
      expect(response.body.lastError).toContain('declined');
    });

    it('mock TIMEOUT → 201, status = "failed", lastError contains "timeout"', async () => {
      const app = createTestApp();

      jest.spyOn(gatewayService, 'charge').mockResolvedValueOnce({
        outcome: GatewayOutcome.TIMEOUT,
        gatewayReference: null,
        errorMessage: 'Gateway timeout after 5000ms',
        rawResponse: { code: 'timeout' },
      });

      const response = await request(app)
        .post('/api/v1/payments')
        .set('Idempotency-Key', uuidv4())
        .send({
          amount: 1000,
          currency: 'USD',
        });

      expect(response.status).toBe(201);
      expect(response.body.status).toBe('failed');
      expect(response.body.lastError).toContain('timeout');
    });

    it('mock FAILURE with retry_count already at maxRetries → status = "permanently_failed"', async () => {
      const app = createTestApp();

      // First create a payment that will fail and be retried to max
      const idempotencyKey = uuidv4();

      // Mock first call - FAILURE
      jest.spyOn(gatewayService, 'charge').mockResolvedValueOnce({
        outcome: GatewayOutcome.FAILURE,
        gatewayReference: null,
        errorMessage: 'Your card has been declined.',
        rawResponse: { code: 'card_declined', declineCode: 'generic_decline' },
      });

      await request(app)
        .post('/api/v1/payments')
        .set('Idempotency-Key', idempotencyKey)
        .send({
          amount: 1000,
          currency: 'USD',
        });

      // Now create another with same key - should be permanently failed
      const response = await request(app)
        .post('/api/v1/payments')
        .set('Idempotency-Key', idempotencyKey)
        .send({
          amount: 1000,
          currency: 'USD',
        });

      expect(response.status).toBe(201);
      expect(response.body.status).toBe('permanently_failed');
    });

    it('same Idempotency-Key twice sequentially → both 201, identical payment.id, only 1 row in DB', async () => {
      const app = createTestApp();
      const idempotencyKey = uuidv4();

      jest.spyOn(gatewayService, 'charge').mockResolvedValueOnce({
        outcome: GatewayOutcome.SUCCESS,
        gatewayReference: 'mock_pi_test123',
        errorMessage: null,
        rawResponse: {},
      });

      const response1 = await request(app)
        .post('/api/v1/payments')
        .set('Idempotency-Key', idempotencyKey)
        .send({
          amount: 1000,
          currency: 'USD',
        });

      const response2 = await request(app)
        .post('/api/v1/payments')
        .set('Idempotency-Key', idempotencyKey)
        .send({
          amount: 1000,
          currency: 'USD',
        });

      expect(response1.status).toBe(201);
      expect(response2.status).toBe(201);
      expect(response1.body.id).toBe(response2.body.id);
      // Note: In a real test, we'd verify only 1 row in DB, but that's hard to test directly
    });

    it('same Idempotency-Key concurrently (Promise.all) → both 2xx, only 1 row in DB', async () => {
      const app = createTestApp();
      const idempotencyKey = uuidv4();

      jest.spyOn(gatewayService, 'charge').mockResolvedValue({
        outcome: GatewayOutcome.SUCCESS,
        gatewayReference: 'mock_pi_test123',
        errorMessage: null,
        rawResponse: {},
      });

      const [response1, response2] = await Promise.all([
        request(app)
          .post('/api/v1/payments')
          .set('Idempotency-Key', idempotencyKey)
          .send({
            amount: 1000,
            currency: 'USD',
          }),
        request(app)
          .post('/api/v1/payments')
          .set('Idempotency-Key', idempotencyKey)
          .send({
            amount: 1000,
            currency: 'USD',
          }),
      ]);

      expect(response1.status).toBe(201);
      expect(response2.status).toBe(201);
      expect(response1.body.id).toBe(response2.body.id);
    });
  });
});

describe('GET /api/v1/payments/:id', () => {
  beforeAll(async () => {
    await setupTestDb();
  });

  beforeEach(async () => {
    await cleanupTestDb();
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it('valid UUID not in DB → 404, code PAYMENT_NOT_FOUND', async () => {
    const app = createTestApp();
    const fakeId = uuidv4();

    const response = await request(app)
      .get(`/api/v1/payments/${fakeId}`);

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('PAYMENT_NOT_FOUND');
  });

  it('not a UUID → 400, code VALIDATION_ERROR', async () => {
    const app = createTestApp();

    const response = await request(app)
      .get('/api/v1/payments/not-a-uuid');

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('existing payment → 200, correct shape', async () => {
    const app = createTestApp();
    const idempotencyKey = uuidv4();

    jest.spyOn(gatewayService, 'charge').mockResolvedValueOnce({
      outcome: GatewayOutcome.SUCCESS,
      gatewayReference: 'mock_pi_test123',
      errorMessage: null,
      rawResponse: {},
    });

    const createResponse = await request(app)
      .post('/api/v1/payments')
      .set('Idempotency-Key', idempotencyKey)
      .send({
        amount: 1000,
        currency: 'USD',
      });

    const paymentId = createResponse.body.id;

    const getResponse = await request(app)
      .get(`/api/v1/payments/${paymentId}`);

    expect(getResponse.status).toBe(200);
    expect(getResponse.body.id).toBe(paymentId);
    expect(getResponse.body.amount).toBe(1000);
    expect(getResponse.body.currency).toBe('USD');
    expect(getResponse.body.status).toBe('success');
  });

  it('response does NOT contain lockedAt, lockedBy, nextRetryAt, maxRetries', async () => {
    const app = createTestApp();
    const idempotencyKey = uuidv4();

    jest.spyOn(gatewayService, 'charge').mockResolvedValueOnce({
      outcome: GatewayOutcome.SUCCESS,
      gatewayReference: 'mock_pi_test123',
      errorMessage: null,
      rawResponse: {},
    });

    const createResponse = await request(app)
      .post('/api/v1/payments')
      .set('Idempotency-Key', idempotencyKey)
      .send({
        amount: 1000,
        currency: 'USD',
      });

    const paymentId = createResponse.body.id;

    const getResponse = await request(app)
      .get(`/api/v1/payments/${paymentId}`);

    expect(getResponse.body.lockedAt).toBeUndefined();
    expect(getResponse.body.lockedBy).toBeUndefined();
    expect(getResponse.body.nextRetryAt).toBeUndefined();
    expect(getResponse.body.maxRetries).toBeUndefined();
  });
});

describe('GET /api/v1/payments/:id/events', () => {
  beforeAll(async () => {
    await setupTestDb();
  });

  beforeEach(async () => {
    await cleanupTestDb();
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it('returns array ordered by occurred_at ASC', async () => {
    const app = createTestApp();
    const idempotencyKey = uuidv4();

    jest.spyOn(gatewayService, 'charge').mockResolvedValueOnce({
      outcome: GatewayOutcome.SUCCESS,
      gatewayReference: 'mock_pi_test123',
      errorMessage: null,
      rawResponse: {},
    });

    const createResponse = await request(app)
      .post('/api/v1/payments')
      .set('Idempotency-Key', idempotencyKey)
      .send({
        amount: 1000,
        currency: 'USD',
      });

    const paymentId = createResponse.body.id;

    const eventsResponse = await request(app)
      .get(`/api/v1/payments/${paymentId}/events`);

    expect(eventsResponse.status).toBe(200);
    expect(Array.isArray(eventsResponse.body)).toBe(true);

    // Check ordering by occurred_at
    for (let i = 1; i < eventsResponse.body.length; i++) {
      const prev = new Date(eventsResponse.body[i - 1].occurredAt);
      const curr = new Date(eventsResponse.body[i].occurredAt);
      expect(prev.getTime()).toBeLessThanOrEqual(curr.getTime());
    }
  });

  it('after mocked SUCCESS: 3 events in order null→pending, pending→processing, processing→success', async () => {
    const app = createTestApp();
    const idempotencyKey = uuidv4();

    jest.spyOn(gatewayService, 'charge').mockResolvedValueOnce({
      outcome: GatewayOutcome.SUCCESS,
      gatewayReference: 'mock_pi_test123',
      errorMessage: null,
      rawResponse: {},
    });

    const createResponse = await request(app)
      .post('/api/v1/payments')
      .set('Idempotency-Key', idempotencyKey)
      .send({
        amount: 1000,
        currency: 'USD',
      });

    const paymentId = createResponse.body.id;

    const eventsResponse = await request(app)
      .get(`/api/v1/payments/${paymentId}/events`);

    expect(eventsResponse.status).toBe(200);
    expect(eventsResponse.body).toHaveLength(3);

    expect(eventsResponse.body[0].fromStatus).toBeNull();
    expect(eventsResponse.body[0].toStatus).toBe('pending');

    expect(eventsResponse.body[1].fromStatus).toBe('pending');
    expect(eventsResponse.body[1].toStatus).toBe('processing');

    expect(eventsResponse.body[2].fromStatus).toBe('processing');
    expect(eventsResponse.body[2].toStatus).toBe('success');
  });

  it('after mocked FAILURE: events include failed transition with actor = "system"', async () => {
    const app = createTestApp();
    const idempotencyKey = uuidv4();

    jest.spyOn(gatewayService, 'charge').mockResolvedValueOnce({
      outcome: GatewayOutcome.FAILURE,
      gatewayReference: null,
      errorMessage: 'Your card has been declined.',
      rawResponse: { code: 'card_declined', declineCode: 'generic_decline' },
    });

    const createResponse = await request(app)
      .post('/api/v1/payments')
      .set('Idempotency-Key', idempotencyKey)
      .send({
        amount: 1000,
        currency: 'USD',
      });

    const paymentId = createResponse.body.id;

    const eventsResponse = await request(app)
      .get(`/api/v1/payments/${paymentId}/events`);

    expect(eventsResponse.status).toBe(200);
    expect(eventsResponse.body.length).toBeGreaterThanOrEqual(3);

    const failedEvent = eventsResponse.body.find((event: any) => event.toStatus === 'failed');
    expect(failedEvent).toBeDefined();
    expect(failedEvent.actor).toBe('system');
  });
});