import config from "../config";
import { CircuitState } from "../types";
import { CircuitOpenError } from "../utils/errors";

interface CircuitMetrics {
  state: CircuitState;
  failureCount: number;
  successCount: number;
  lastFailureTime: Date | undefined;
}

/**
 * In-memory circuit breaker. In multi-instance production deployments,
 * this state should be stored in Redis to coordinate across instances.
 */
export class CircuitBreaker {
  private state: CircuitState = CircuitState.CLOSED;
  private failureCount = 0;
  private successCount = 0;
  private lastFailureTime: Date | undefined;

  private readonly circuitName: string;
  private readonly failureThreshold: number;
  private readonly successThreshold: number;
  private readonly timeoutMs: number;

  constructor(circuitName: string) {
    this.circuitName = circuitName;
    this.failureThreshold = config.circuitBreaker.failureThreshold;
    this.successThreshold = config.circuitBreaker.successThreshold;
    this.timeoutMs = config.circuitBreaker.timeoutMs;
  }

  get currentState(): CircuitState {
    if (this.state === CircuitState.OPEN) {
      const now = Date.now();
      const lastFailure = this.lastFailureTime?.getTime() || 0;
      if (now - lastFailure >= this.timeoutMs) {
        this.state = CircuitState.HALF_OPEN;
      }
    }
    return this.state;
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    const state = this.currentState;

    if (state === CircuitState.OPEN) {
      throw new CircuitOpenError(this.circuitName);
    }

    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (error) {
      this.onFailure();
      throw error;
    }
  }

  private onSuccess(): void {
    if (this.state === CircuitState.HALF_OPEN) {
      this.successCount++;
      if (this.successCount >= this.successThreshold) {
        this.reset();
      }
    } else if (this.state === CircuitState.CLOSED) {
      this.failureCount = 0;
    }
  }

  private onFailure(): void {
    this.lastFailureTime = new Date();

    if (this.state === CircuitState.CLOSED) {
      this.failureCount++;
      if (this.failureCount >= this.failureThreshold) {
        this.state = CircuitState.OPEN;
      }
    } else if (this.state === CircuitState.HALF_OPEN) {
      this.state = CircuitState.OPEN;
    }
  }

  private reset(): void {
    this.state = CircuitState.CLOSED;
    this.failureCount = 0;
    this.successCount = 0;
    this.lastFailureTime = undefined;
  }

  getMetrics(): CircuitMetrics {
    return {
      state: this.currentState,
      failureCount: this.failureCount,
      successCount: this.successCount,
      lastFailureTime: this.lastFailureTime,
    };
  }
}

export const gatewayCircuitBreaker = new CircuitBreaker("payment-gateway");
