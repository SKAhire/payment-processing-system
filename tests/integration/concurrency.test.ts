import { setupTestDb, cleanupTestDb, closeTestDb } from '../helpers/testDb';
import { pool } from '../../src/db/pool';
import { gatewayService } from '../../src/services/gatewayService';
import { paymentRepository } from '../../src/repositories/paymentRepository';
import { paymentEventRepository } from '../../src/repositories/paymentEventRepository';
import { paymentService } from '../../src/services/paymentService';
import { GatewayOutcome } from '../../src/types';
import { LockAcquisitionError } from '../../src/utils/errors';
import { v4 as uuidv4 } from 'uuid';

jest.mock('../../src/api/middlewares/rateLimiter', () => ({
  rateLimiterMiddleware: jest.fn((req: any, res: any, next: any) => next()),
}));


describe('concurrency tests', () => {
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

  it('only one worker acquires the lock', async () => {
    // Setup
    const payment = await paymentRepository.create({
      idempotencyKey: uuidv4(),
      amount: 1000,
      currency: 'USD',
    });

    // Mock gatewayService.charge() to resolve after 100ms with SUCCESS
    jest.spyOn(gatewayService, 'charge').mockImplementation(async () => {
      await new Promise(resolve => setTimeout(resolve, 100));
      return {
        outcome: GatewayOutcome.SUCCESS,
        gatewayReference: 'mock_pi_concurrent123',
        errorMessage: null,
        rawResponse: {},
      };
    });

    // Execute: 5 concurrent paymentService.processPayment() via Promise.allSettled()
    const results = await Promise.allSettled([
      paymentService.processPayment(payment.id, 'worker1'),
      paymentService.processPayment(payment.id, 'worker2'),
      paymentService.processPayment(payment.id, 'worker3'),
      paymentService.processPayment(payment.id, 'worker4'),
      paymentService.processPayment(payment.id, 'worker5'),
    ]);

    // Assert: Exactly 1 fulfilled
    const fulfilled = results.filter(result => result.status === 'fulfilled');
    expect(fulfilled).toHaveLength(1);

    // Assert: Exactly 4 rejected with LockAcquisitionError
    const rejected = results.filter(result => result.status === 'rejected');
    expect(rejected).toHaveLength(4);
    rejected.forEach(rejection => {
      expect(rejection.reason).toBeInstanceOf(LockAcquisitionError);
    });

    // Assert: payment_events has exactly 1 entry with to_status = 'processing'
    const events = await paymentEventRepository.findByPaymentId(payment.id);
    const processingEvents = events.filter(event => event.toStatus === 'processing');
    expect(processingEvents).toHaveLength(1);

    // Assert: payment_events has exactly 1 entry with to_status = 'success'
    const successEvents = events.filter(event => event.toStatus === 'success');
    expect(successEvents).toHaveLength(1);

    // Assert: gatewayService.charge called exactly 1 time
    expect(gatewayService.charge).toHaveBeenCalledTimes(1);
  });

  it('idempotency under concurrent POST /payments', async () => {
    // Note: This test is tricky to implement with supertest concurrently.
    // We'll test the core idempotency logic by calling paymentService.initiatePayment concurrently
    const idempotencyKey = uuidv4();

    // Mock gateway SUCCESS for all
    jest.spyOn(gatewayService, 'charge').mockResolvedValue({
      outcome: GatewayOutcome.SUCCESS,
      gatewayReference: 'mock_pi_idempotent123',
      errorMessage: null,
      rawResponse: {},
    });

    // Execute: 10 concurrent paymentService.initiatePayment calls
    const promises = Array.from({ length: 10 }, () =>
      paymentService.initiatePayment({
        idempotencyKey,
        amount: 1000,
        currency: 'USD',
      })
    );

    const results = await Promise.allSettled(promises);

    console.log('Results:', results.map(r => ({ status: r.status, value: r.status === 'fulfilled' ? r.value.status : r.reason })));

    // Assert: all 10 return fulfilled
    const fulfilled = results.filter(result => result.status === 'fulfilled');
    expect(fulfilled).toHaveLength(10);

    // Assert: all 10 responses have identical payment.id
    const paymentIds = fulfilled.map(result => (result as PromiseFulfilledResult<any>).value.id);
    const uniqueIds = new Set(paymentIds);
    expect(uniqueIds.size).toBe(1);

    // Assert: exactly 1 row in payments table
    const { rows } = await pool.query('SELECT COUNT(*) as count FROM payments');
    expect(parseInt(rows[0].count)).toBe(1);
  });

  it('retry count increments exactly once under concurrent workers', async () => {
    // Setup: Insert payment directly with status = 'failed', retry_count = 1, next_retry_at = past
    const paymentId = uuidv4();
    const now = new Date();
    const pastTime = new Date(now.getTime() - 1000);

    await pool.query(
      `INSERT INTO payments (
        id, idempotency_key, amount, currency, status,
        retry_count, max_retries, next_retry_at, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        paymentId,
        uuidv4(),
        1000,
        'USD',
        'failed',
        1,
        3,
        pastTime,
        now,
        now,
      ]
    );

    // Mock gateway to return FAILURE
    jest.spyOn(gatewayService, 'charge').mockResolvedValue({
      outcome: GatewayOutcome.FAILURE,
      gatewayReference: null,
      errorMessage: 'Your card has been declined.',
      rawResponse: { code: 'card_declined', declineCode: 'generic_decline' },
    });

    // Get initial event count
    const initialEvents = await paymentEventRepository.findByPaymentId(paymentId);

    // Execute: 3 concurrent paymentService.processPayment() calls
    const results = await Promise.allSettled([
      paymentService.processPayment(paymentId, 'worker1'),
      paymentService.processPayment(paymentId, 'worker2'),
      paymentService.processPayment(paymentId, 'worker3'),
    ]);

    // Assert: payment.retry_count = 2 (not 3 or 4)
    const updatedPayment = await paymentRepository.findById(paymentId);
    expect(updatedPayment?.retryCount).toBe(2);

    // Assert: payment_events has exactly 1 new entry for this retry
    const finalEvents = await paymentEventRepository.findByPaymentId(paymentId);
    expect(finalEvents.length).toBe(initialEvents.length + 1);

    // Assert: gatewayService.charge called exactly 1 time
    expect(gatewayService.charge).toHaveBeenCalledTimes(1);
  });
});