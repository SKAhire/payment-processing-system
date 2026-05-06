import { Request, Response } from "express";
import { webhookService } from "../../services/webhookService";
import { ValidationError } from "../../utils/errors";

export const handleGatewayWebhook = async (req: Request, res: Response): Promise<void> => {
  const signature = req.headers["x-webhook-signature"] as string;

  if (!signature) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "X-Webhook-Signature header is required",
      },
    });
    return;
  }

  const rawBody = req.body.toString("utf8");
  let payload: Record<string, unknown>;

  try {
    payload = JSON.parse(rawBody);
  } catch (err) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Invalid JSON payload",
      },
    });
    return;
  }

  try {
    const result = await webhookService.ingestWebhook(payload, signature, rawBody);
    res.status(200).json({
      received: true,
      duplicate: result.duplicate,
    });
  } catch (err) {
    // Only return 400 for validation errors, 200 for everything else
    if (err instanceof ValidationError) {
      res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: err.message,
        },
      });
    } else {
      res.status(200).json({
        received: true,
        duplicate: false,
      });
    }
  }
};