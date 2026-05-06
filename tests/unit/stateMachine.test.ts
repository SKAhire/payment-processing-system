import { isValidTransition, PaymentStatus } from '../../src/types';

describe('isValidTransition', () => {
  describe('valid transitions', () => {
    it('allows pending → processing', () => {
      expect(isValidTransition(PaymentStatus.PENDING, PaymentStatus.PROCESSING)).toBe(true);
    });

    it('allows processing → success', () => {
      expect(isValidTransition(PaymentStatus.PROCESSING, PaymentStatus.SUCCESS)).toBe(true);
    });

    it('allows processing → failed', () => {
      expect(isValidTransition(PaymentStatus.PROCESSING, PaymentStatus.FAILED)).toBe(true);
    });

    it('allows failed → processing', () => {
      expect(isValidTransition(PaymentStatus.FAILED, PaymentStatus.PROCESSING)).toBe(true);
    });

    it('allows failed → permanently_failed', () => {
      expect(isValidTransition(PaymentStatus.FAILED, PaymentStatus.PERMANENTLY_FAILED)).toBe(true);
    });

    it('allows success → refunded', () => {
      expect(isValidTransition(PaymentStatus.SUCCESS, PaymentStatus.REFUNDED)).toBe(true);
    });
  });

  describe('invalid transitions', () => {
    it('rejects pending → success', () => {
      expect(isValidTransition(PaymentStatus.PENDING, PaymentStatus.SUCCESS)).toBe(false);
    });

    it('rejects pending → failed', () => {
      expect(isValidTransition(PaymentStatus.PENDING, PaymentStatus.FAILED)).toBe(false);
    });

    it('rejects pending → permanently_failed', () => {
      expect(isValidTransition(PaymentStatus.PENDING, PaymentStatus.PERMANENTLY_FAILED)).toBe(false);
    });

    it('rejects processing → pending', () => {
      expect(isValidTransition(PaymentStatus.PROCESSING, PaymentStatus.PENDING)).toBe(false);
    });

    it('rejects success → processing', () => {
      expect(isValidTransition(PaymentStatus.SUCCESS, PaymentStatus.PROCESSING)).toBe(false);
    });

    it('rejects success → failed', () => {
      expect(isValidTransition(PaymentStatus.SUCCESS, PaymentStatus.FAILED)).toBe(false);
    });

    it('rejects success → pending', () => {
      expect(isValidTransition(PaymentStatus.SUCCESS, PaymentStatus.PENDING)).toBe(false);
    });

    it('rejects permanently_failed → pending', () => {
      expect(isValidTransition(PaymentStatus.PERMANENTLY_FAILED, PaymentStatus.PENDING)).toBe(false);
    });

    it('rejects permanently_failed → processing', () => {
      expect(isValidTransition(PaymentStatus.PERMANENTLY_FAILED, PaymentStatus.PROCESSING)).toBe(false);
    });

    it('rejects permanently_failed → failed', () => {
      expect(isValidTransition(PaymentStatus.PERMANENTLY_FAILED, PaymentStatus.FAILED)).toBe(false);
    });

    it('rejects permanently_failed → success', () => {
      expect(isValidTransition(PaymentStatus.PERMANENTLY_FAILED, PaymentStatus.SUCCESS)).toBe(false);
    });

    it('rejects refunded → pending', () => {
      expect(isValidTransition(PaymentStatus.REFUNDED, PaymentStatus.PENDING)).toBe(false);
    });

    it('rejects refunded → processing', () => {
      expect(isValidTransition(PaymentStatus.REFUNDED, PaymentStatus.PROCESSING)).toBe(false);
    });

    it('rejects refunded → success', () => {
      expect(isValidTransition(PaymentStatus.REFUNDED, PaymentStatus.SUCCESS)).toBe(false);
    });

    it('rejects refunded → failed', () => {
      expect(isValidTransition(PaymentStatus.REFUNDED, PaymentStatus.FAILED)).toBe(false);
    });

    it('rejects refunded → permanently_failed', () => {
      expect(isValidTransition(PaymentStatus.REFUNDED, PaymentStatus.PERMANENTLY_FAILED)).toBe(false);
    });
  });
});