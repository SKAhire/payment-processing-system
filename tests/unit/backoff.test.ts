import { calculateBackoffMs, withTimeout } from '../../src/utils/backoff';

describe('calculateBackoffMs', () => {
  it('returns values in [0, cap] for various attempts', () => {
    const attempts = [0, 1, 2, 3, 5, 10];
    const iterations = 1000;
    const cap = 60000;

    attempts.forEach(attempt => {
      for (let i = 0; i < iterations; i++) {
        const result = calculateBackoffMs(attempt);
        expect(result).toBeGreaterThanOrEqual(0);
        expect(result).toBeLessThanOrEqual(cap);
      }
    });
  });

  it('cap of 60000ms is never exceeded regardless of attempt number', () => {
    const largeAttempts = [100, 1000];
    const iterations = 1000;
    const cap = 60000;

    largeAttempts.forEach(attempt => {
      for (let i = 0; i < iterations; i++) {
        const result = calculateBackoffMs(attempt);
        expect(result).toBeGreaterThanOrEqual(0);
        expect(result).toBeLessThanOrEqual(cap);
      }
    });
  });
});

describe('withTimeout', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('resolves correctly when promise settles before timeout', async () => {
    const promise = Promise.resolve('success');
    const onTimeout = jest.fn();

    const result = await withTimeout(promise, 1000, onTimeout);

    expect(result).toBe('success');
    expect(onTimeout).not.toHaveBeenCalled();
  });

  it('calls onTimeout and rejects with timeout error when timeout fires', async () => {
    const promise = new Promise(() => {}); // Never resolves
    const onTimeout = jest.fn();

    const timeoutPromise = withTimeout(promise, 1000, onTimeout);

    // Advance timers to trigger timeout
    jest.advanceTimersByTime(1001);

    await expect(timeoutPromise).rejects.toThrow('Operation timed out after 1000ms');
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });
});