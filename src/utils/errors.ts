import { ErrorCode } from "../types";

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;
  public readonly isOperational: boolean;

  constructor(code: ErrorCode, statusCode: number, message: string) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
    this.isOperational = true;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class PaymentNotFoundError extends AppError {
  constructor(paymentId: string) {
    super(ErrorCode.PAYMENT_NOT_FOUND, 404, `Payment not found: ${paymentId}`);
    Object.setPrototypeOf(this, PaymentNotFoundError.prototype);
  }
}

export class InvalidTransitionError extends AppError {
  constructor(from: string, to: string) {
    super(
      ErrorCode.INVALID_TRANSITION,
      409,
      `Invalid state transition from ${from} to ${to}`,
    );
    Object.setPrototypeOf(this, InvalidTransitionError.prototype);
  }
}

export class IdempotencyConflictError extends AppError {
  constructor(idempotencyKey: string) {
    super(
      ErrorCode.IDEMPOTENCY_CONFLICT,
      409,
      `Idempotency key already exists: ${idempotencyKey}`,
    );
    Object.setPrototypeOf(this, IdempotencyConflictError.prototype);
  }
}

export interface ValidationErrorDetails {
  field: string;
  message: string;
  value?: unknown;
}

export class ValidationError extends AppError {
  public readonly details: ValidationErrorDetails[];

  constructor(details: ValidationErrorDetails[] = []) {
    super(
      ErrorCode.VALIDATION_ERROR,
      400,
      details.length > 0
        ? details.map((d) => `${d.field}: ${d.message}`).join("; ")
        : "Validation failed",
    );
    this.details = details;
    Object.setPrototypeOf(this, ValidationError.prototype);
  }
}

export class LockAcquisitionError extends AppError {
  constructor(paymentId: string) {
    super(
      ErrorCode.LOCK_ACQUISITION_FAILED,
      409,
      `Failed to acquire lock for payment: ${paymentId}`,
    );
    Object.setPrototypeOf(this, LockAcquisitionError.prototype);
  }
}

export class GatewayTimeoutError extends AppError {
  constructor(details?: string) {
    super(ErrorCode.GATEWAY_TIMEOUT, 504, details || "Payment gateway timeout");
    Object.setPrototypeOf(this, GatewayTimeoutError.prototype);
  }
}

export class GatewayError extends AppError {
  constructor(message: string = "Payment gateway error") {
    super(ErrorCode.GATEWAY_ERROR, 502, message);
    Object.setPrototypeOf(this, GatewayError.prototype);
  }
}

export class CircuitOpenError extends AppError {
  constructor(circuitName: string) {
    super(
      ErrorCode.CIRCUIT_OPEN,
      503,
      `Circuit breaker ${circuitName} is open`,
    );
    Object.setPrototypeOf(this, CircuitOpenError.prototype);
  }
}
