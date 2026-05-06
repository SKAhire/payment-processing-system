import express from 'express';
import paymentsRouter from '../../src/api/routes/payments';
import webhooksRouter from '../../src/api/routes/webhooks';
import healthRouter from '../../src/api/routes/health';
import { requestLoggerMiddleware } from '../../src/api/middlewares/requestLogger';
import { errorHandler } from '../../src/api/middlewares/errorHandler';

export function createTestApp() {
  const app = express();

  // Raw body ONLY for webhook route — must be registered before express.json()
  app.use('/webhooks', express.raw({ type: 'application/json' }));

  // JSON for everything else
  app.use(express.json());

  // Request logging on all routes
  app.use(requestLoggerMiddleware);

  // Routes without rate limiter for tests
  app.use('/api/v1', paymentsRouter);
  app.use('/webhooks', webhooksRouter);
  app.use('/health', healthRouter);

  // Error handler must always be last middleware
  app.use(errorHandler);

  return app;
}