export enum PaymentStatus {
  PENDING = "pending",
  PROCESSING = "processing",
  SUCCESS = "success",
  FAILED = "failed",
  PERMANENTLY_FAILED = "permanently_failed",
  REFUNDED = "refunded",
}

export const VALID_TRANSITIONS: Record<PaymentStatus, PaymentStatus[]> = {
  [PaymentStatus.PENDING]: [PaymentStatus.PROCESSING],
  [PaymentStatus.PROCESSING]: [PaymentStatus.SUCCESS, PaymentStatus.FAILED],
  [PaymentStatus.FAILED]: [
    PaymentStatus.PROCESSING,
    PaymentStatus.PERMANENTLY_FAILED,
  ],
  [PaymentStatus.SUCCESS]: [PaymentStatus.REFUNDED],
  [PaymentStatus.PERMANENTLY_FAILED]: [],
  [PaymentStatus.REFUNDED]: [],
};

export function isValidTransition(
  from: PaymentStatus,
  to: PaymentStatus,
): boolean {
  return VALID_TRANSITIONS[from]?.includes(to) ?? false;
}

export interface Payment {
  id: string;
  idempotencyKey: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  gatewayReference?: string | null;
  retryCount: number;
  maxRetries: number;
  nextRetryAt?: Date | null;
  lockedAt?: Date | null;
  lockedBy?: string | null;
  lastError?: string | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaymentEvent {
  id: string;
  paymentId: string;
  fromStatus?: PaymentStatus | null;
  toStatus: PaymentStatus;
  actor: string;
  reason?: string | null;
  metadata: Record<string, unknown>;
  occurredAt: Date;
}

export interface WebhookEvent {
  id: string;
  paymentId?: string | null;
  gatewayEventId: string;
  rawPayload: Record<string, unknown>;
  processed: boolean;
  receivedAt: Date;
}

export interface CreatePaymentRequest {
  amount: number;
  currency: string;
  idempotencyKey: string;
  metadata?: Record<string, unknown>;
}

export interface PaymentResponse {
  id: string;
  idempotencyKey: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  gatewayReference?: string | null;
  retryCount: number;
  maxRetries: number;
  nextRetryAt?: Date | null;
  lastError?: string | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

export enum GatewayOutcome {
  SUCCESS = "success",
  FAILURE = "failure",
  TIMEOUT = "timeout",
}

export interface GatewayChargeRequest {
  paymentId: string;
  amount: number;
  currency: string;
  metadata?: Record<string, unknown>;
}

export interface GatewayChargeResult {
  outcome: GatewayOutcome;
  gatewayReference?: string | null;
  errorMessage?: string | null;
  rawResponse?: Record<string, unknown> | null;
}

export interface RetryJobData {
  paymentId: string;
  attempt: number;
}

export interface WebhookJobData {
  webhookEventId: string;
  paymentId: string;
  gatewayEventId: string;
  payload: Record<string, unknown>;
}

export enum CircuitState {
  CLOSED = "closed",
  OPEN = "open",
  HALF_OPEN = "half_open",
}

export enum ErrorCode {
  PAYMENT_NOT_FOUND = "PAYMENT_NOT_FOUND",
  INVALID_TRANSITION = "INVALID_TRANSITION",
  IDEMPOTENCY_CONFLICT = "IDEMPOTENCY_CONFLICT",
  VALIDATION_ERROR = "VALIDATION_ERROR",
  LOCK_ACQUISITION_FAILED = "LOCK_ACQUISITION_FAILED",
  GATEWAY_TIMEOUT = "GATEWAY_TIMEOUT",
  GATEWAY_ERROR = "GATEWAY_ERROR",
  CIRCUIT_OPEN = "CIRCUIT_OPEN",
  INTERNAL_ERROR = "INTERNAL_ERROR",
}
