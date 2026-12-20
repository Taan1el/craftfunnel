import { Router } from 'express';
import { PaymentController } from '../controllers/payment.controller.js';

// POST /payments/webhook is registered in app.ts, ahead of the JSON body parser, because it needs the raw body.
export function createPaymentRoutes(controller: PaymentController): Router {
  const router = Router();
  router.post('/payments/simulate', controller.simulateWebhook);
  router.get('/payments/ledger', controller.listLedger);
  router.get('/payments/metrics', controller.getGrowthMetrics);
  return router;
}
