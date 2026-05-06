import { Request, Response } from "express";
import { paymentService } from "../../services/paymentService";
import { PaymentResponse } from "../../types";

export const createPayment = async (req: Request, res: Response): Promise<void> => {
  const request = {
    ...req.body,
    idempotencyKey: res.locals.idempotencyKey,
  };

  const payment = await paymentService.initiatePayment(request);

  const response: PaymentResponse = {
    id: payment.id,
    idempotencyKey: payment.idempotencyKey,
    amount: payment.amount,
    currency: payment.currency,
    status: payment.status,
    gatewayReference: payment.gatewayReference,
    retryCount: payment.retryCount,
    lastError: payment.lastError,
    metadata: payment.metadata,
    createdAt: payment.createdAt,
    updatedAt: payment.updatedAt,
  };

  // Filter out null values to match test expectations
  const filteredResponse = Object.fromEntries(
    Object.entries(response).filter(([, value]) => value !== null)
  );

  res.status(201).json(filteredResponse);
};

export const getPayment = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params as { id: string };

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Invalid payment ID format",
      },
    });
    return;
  }

  const payment = await paymentService.getPayment(id);

  const response: PaymentResponse = {
    id: payment.id,
    idempotencyKey: payment.idempotencyKey,
    amount: payment.amount,
    currency: payment.currency,
    status: payment.status,
    gatewayReference: payment.gatewayReference,
    retryCount: payment.retryCount,
    lastError: payment.lastError,
    metadata: payment.metadata,
    createdAt: payment.createdAt,
    updatedAt: payment.updatedAt,
  };

  // Filter out null values to match test expectations
  const filteredResponse = Object.fromEntries(
    Object.entries(response).filter(([, value]) => value !== null)
  );

  res.status(200).json(filteredResponse);
};

export const getPaymentEvents = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params as { id: string };

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Invalid payment ID format",
      },
    });
    return;
  }

  const events = await paymentService.getPaymentEvents(id);

  res.status(200).json(events);
};