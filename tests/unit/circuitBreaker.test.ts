import { CircuitBreaker, gatewayCircuitBreaker } from '../../src/utils/circuitBreaker';
import { CircuitState } from '../../src/types';
import { CircuitOpenError } from '../../src/utils/errors';
import config from '../../src/config';

describe('CircuitBreaker', () => {
  let circuitBreaker: CircuitBreaker;

  beforeEach(() => {
    jest.useFakeTimers();
    circuitBreaker = new CircuitBreaker(`test-circuit-${Math.random()}`);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('starts in CLOSED state', () => {
    expect(circuitBreaker.currentState).toBe(CircuitState.CLOSED);
  });

  it('stays CLOSED after failureThreshold - 1 failures', async () => {
    const failureThreshold = config.circuitBreaker.failureThreshold;

    for (let i = 0; i < failureThreshold - 1; i++) {
      await expect(circuitBreaker.execute(async () => {
        throw new Error('Test failure');
      })).rejects.toThrow('Test failure');
      expect(circuitBreaker.currentState).toBe(CircuitState.CLOSED);
    }
  });

  it('opens after exactly failureThreshold consecutive failures', async () => {
    const failureThreshold = config.circuitBreaker.failureThreshold;

    for (let i = 0; i < failureThreshold; i++) {
      try {
        await circuitBreaker.execute(async () => {
          throw new Error('Test failure');
        });
        fail('Expected error to be thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toBe('Test failure');
      }
    }

    expect(circuitBreaker.currentState).toBe(CircuitState.OPEN);
  });

  it('throws CircuitOpenError when OPEN', async () => {
    const failureThreshold = config.circuitBreaker.failureThreshold;

    // Open the circuit
    for (let i = 0; i < failureThreshold; i++) {
      await expect(circuitBreaker.execute(async () => {
        throw new Error('Test failure');
      })).rejects.toThrow('Test failure');
    }

    // Now it should be open
    const fn = jest.fn();
    await expect(circuitBreaker.execute(fn)).rejects.toThrow(CircuitOpenError);
    expect(fn).not.toHaveBeenCalled();
  });

  it('function passed to execute() is NEVER called when circuit is OPEN', async () => {
    const failureThreshold = config.circuitBreaker.failureThreshold;

    // Open the circuit
    for (let i = 0; i < failureThreshold; i++) {
      await expect(circuitBreaker.execute(async () => {
        throw new Error('Test failure');
      })).rejects.toThrow('Test failure');
    }

    // Try to execute again
    const fn = jest.fn();
    await expect(circuitBreaker.execute(fn)).rejects.toThrow(CircuitOpenError);
    expect(fn).not.toHaveBeenCalled();
  });

  it('after timeoutMs transitions to HALF_OPEN', async () => {
    const failureThreshold = config.circuitBreaker.failureThreshold;
    const timeoutMs = config.circuitBreaker.timeoutMs;

    // Open the circuit
    for (let i = 0; i < failureThreshold; i++) {
      await expect(circuitBreaker.execute(async () => {
        throw new Error('Test failure');
      })).rejects.toThrow('Test failure');
    }

    expect(circuitBreaker.currentState).toBe(CircuitState.OPEN);

    // Advance time beyond timeout
    jest.advanceTimersByTime(timeoutMs + 1);

    expect(circuitBreaker.currentState).toBe(CircuitState.HALF_OPEN);
  });

  it('returns to CLOSED after successThreshold successes in HALF_OPEN', async () => {
    const failureThreshold = config.circuitBreaker.failureThreshold;
    const successThreshold = config.circuitBreaker.successThreshold;
    const timeoutMs = config.circuitBreaker.timeoutMs;

    // Open the circuit
    for (let i = 0; i < failureThreshold; i++) {
      await expect(circuitBreaker.execute(async () => {
        throw new Error('Test failure');
      })).rejects.toThrow('Test failure');
    }

    expect(circuitBreaker.currentState).toBe(CircuitState.OPEN);

    // Advance to HALF_OPEN
    jest.advanceTimersByTime(timeoutMs + 1);
    expect(circuitBreaker.currentState).toBe(CircuitState.HALF_OPEN);

    // Execute successThreshold successful operations
    for (let i = 0; i < successThreshold; i++) {
      const result = await circuitBreaker.execute(async () => 'success');
      expect(result).toBe('success');
    }

    expect(circuitBreaker.currentState).toBe(CircuitState.CLOSED);
  });

  it('returns to OPEN if probe request fails in HALF_OPEN', async () => {
    const failureThreshold = config.circuitBreaker.failureThreshold;
    const timeoutMs = config.circuitBreaker.timeoutMs;

    // Open the circuit
    for (let i = 0; i < failureThreshold; i++) {
      try {
        await circuitBreaker.execute(async () => {
          throw new Error('Test failure');
        });
        fail('Expected error to be thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toBe('Test failure');
      }
    }

    expect(circuitBreaker.currentState).toBe(CircuitState.OPEN);

    // Advance to HALF_OPEN
    jest.advanceTimersByTime(timeoutMs + 1);
    expect(circuitBreaker.currentState).toBe(CircuitState.HALF_OPEN);

    // Execute a failing operation
    try {
      await circuitBreaker.execute(async () => {
        throw new Error('Probe failure');
      });
      fail('Expected error to be thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe('Probe failure');
    }

    expect(circuitBreaker.currentState).toBe(CircuitState.OPEN);
  });

   it('getMetrics() returns correct snapshot of current state', async () => {
     const initialMetrics = circuitBreaker.getMetrics();
     expect(initialMetrics.state).toBe(CircuitState.CLOSED);
     expect(initialMetrics.failureCount).toBe(0);
     expect(initialMetrics.successCount).toBe(0);
     expect(initialMetrics.lastFailureTime).toBeUndefined();

     // Simulate failures
     const failureThreshold = config.circuitBreaker.failureThreshold;
     for (let i = 0; i < failureThreshold - 1; i++) {
       try {
         await circuitBreaker.execute(async () => {
           throw new Error('Test failure');
         });
       } catch {}
     }

     const afterFailureMetrics = circuitBreaker.getMetrics();
     expect(afterFailureMetrics.failureCount).toBe(failureThreshold - 1);
     expect(afterFailureMetrics.lastFailureTime).toBeDefined();
   });
});