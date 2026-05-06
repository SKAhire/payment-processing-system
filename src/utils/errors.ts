import { ErrorCode } from "../types";

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;
  public readonly isOperational: boolean;
  public readonly details?: unknown;

  constructor(
    code: ErrorCode,
    statusCode: number,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
    this.isOperational = true;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
    Error.captureStackTrace(this, this.constructor);
  }
}

export class ValidationError extends AppError {
  constructor(message: string = "Validation failed") {
    super(ErrorCode.VALIDATION_ERROR, 400, message);
    Object.setPrototypeOf(this, ValidationError.prototype);
  }
}

export class NotFoundError extends AppError {
  constructor(message: string = "Resource not found") {
    super(ErrorCode.RESOURCE_NOT_FOUND, 404, message);
    Object.setPrototypeOf(this, NotFoundError.prototype);
  }
}

export class ConflictError extends AppError {
  constructor(message: string = "Resource conflict") {
    super(ErrorCode.CONFLICT, 409, message);
    Object.setPrototypeOf(this, ConflictError.prototype);
  }
}

export class GatewayTimeoutError extends AppError {
  constructor(message: string = "Gateway timeout") {
    super(ErrorCode.GATEWAY_TIMEOUT, 504, message);
    Object.setPrototypeOf(this, GatewayTimeoutError.prototype);
  }
}

export class GatewayError extends AppError {
  constructor(message: string = "Gateway error") {
    super(ErrorCode.GATEWAY_ERROR, 502, message);
    Object.setPrototypeOf(this, GatewayError.prototype);
  }
}
