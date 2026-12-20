import { Request, Response, NextFunction } from 'express';
import { PaymentService, StripeEventPayload } from '../services/payment.service.js';
import { STRIPE_EVENT_TYPES } from '../../../shared/types.js';
import { HttpError } from '../../../shared/http-error.js';
import { sendProblem } from '../lib/problem.js';
import { verifyStripeSignature } from '../lib/stripeSignature.js';
import { expectObject, optionalPositiveInteger, optionalString, rejectUnknownKeys, requireString } from '../lib/validate.js';
import crypto from 'node:crypto';

const SIMULATABLE_EVENT_TYPES = new Set<string>(STRIPE_EVENT_TYPES);
const MAX_AMOUNT_CENTS = 100_000_000;

export interface WebhookSettings {
  secret: string | undefined;
  toleranceSeconds: number;
}

// Stripe sends null for fields that are not set, so null counts as absent.
function optionalText(source: Record<string, unknown>, name: string, max: number): string | undefined {
  const value = source[name];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string' || value.length > max) throw new HttpError(400, `Invalid Stripe webhook payload: ${name} must be a string of at most ${max} characters`);
  return value;
}

/** Checks the fields reconciliation reads. Other fields in a real Stripe event are ignored, not rejected. */
export function parseStripeEvent(value: unknown): StripeEventPayload {
  const event = expectObject(value, 'Stripe webhook payload');
  const missing = 'Invalid Stripe webhook payload: missing id or type';
  const id = requireString(event, 'id', { max: 255, required: missing });
  const type = requireString(event, 'type', { max: 100, required: missing });

  let object: Record<string, unknown> = {};
  if (event.data !== undefined && event.data !== null) {
    const data = expectObject(event.data, 'Stripe webhook data');
    if (data.object !== undefined && data.object !== null) object = expectObject(data.object, 'Stripe webhook data.object');
  }

  const amount = object.amount;
  if (amount !== undefined && amount !== null && (typeof amount !== 'number' || !Number.isFinite(amount))) {
    throw new HttpError(400, 'Invalid Stripe webhook payload: amount must be a number');
  }

  return {
    id,
    type,
    data: {
      object: {
        id: optionalText(object, 'id', 255),
        customer: optionalText(object, 'customer', 255),
        amount: typeof amount === 'number' ? amount : undefined,
        currency: optionalText(object, 'currency', 10),
        customer_email: optionalText(object, 'customer_email', 320),
        invoice: optionalText(object, 'invoice', 255),
      },
    },
  };
}

export class PaymentController {
  constructor(
    private paymentService: PaymentService,
    private webhook: WebhookSettings = { secret: undefined, toleranceSeconds: 300 }
  ) {}

  /**
   * Expects the raw request body (a Buffer), because the signature covers the exact bytes Stripe sent. The
   * payload and the signing secret are never logged; only the event id, type and outcome are.
   */
  handleWebhook = (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!this.webhook.secret) {
        sendProblem(req, res, 503, 'Webhook signature verification is not configured. Set STRIPE_WEBHOOK_SECRET on the server.', {
          error: 'Webhook endpoint is not configured',
        });
        return;
      }
      if (req.is('application/json') === false) {
        sendProblem(req, res, 415, 'Content-Type must be application/json.');
        return;
      }

      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const verdict = verifyStripeSignature(rawBody, req.get('stripe-signature'), this.webhook.secret, this.webhook.toleranceSeconds);
      if (!verdict.ok) {
        req.log?.warn({ reason: verdict.reason, ip: req.ip }, 'webhook signature rejected');
        sendProblem(req, res, 400, 'The webhook signature could not be verified. Check the signing secret and send the body exactly as signed.', {
          error: 'Invalid webhook signature',
        });
        return;
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(rawBody.toString('utf8'));
      } catch {
        throw new HttpError(400, 'Webhook payload is not valid JSON');
      }
      const event = parseStripeEvent(parsed);

      const result = this.paymentService.processStripeWebhook(event);
      req.log?.info({ eventId: event.id, eventType: event.type, outcome: result.status }, 'webhook processed');

      if (result.status === 'duplicate') {
        res.status(200).json({
          success: true,
          reconciled: false,
          duplicate: true,
          message: `Stripe event ${event.id} was previously reconciled. Idempotent skip.`,
        });
        return;
      }

      res.status(200).json({
        success: true,
        reconciled: result.status === 'reconciled',
        ledger: result.ledgerEntry,
      });
    } catch (err) {
      next(err);
    }
  };

  simulateWebhook = (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = expectObject(req.body);
      rejectUnknownKeys(body, ['event_type', 'customer_id', 'amount_cents', 'idempotency_key']);

      const customerId = requireString(body, 'customer_id', { max: 100, required: 'customer_id is required' });
      const eventType = body.event_type;
      if (eventType !== undefined && (typeof eventType !== 'string' || !SIMULATABLE_EVENT_TYPES.has(eventType))) {
        throw new HttpError(400, `event_type must be one of: ${Array.from(SIMULATABLE_EVENT_TYPES).join(', ')}`);
      }
      const amountCents = optionalPositiveInteger(body, 'amount_cents', MAX_AMOUNT_CENTS);
      // An empty event id still means "make one up", as before.
      const key = body.idempotency_key === '' ? undefined : optionalString(body, 'idempotency_key', { max: 255 });

      const eventId = key || `evt_sim_${crypto.randomBytes(6).toString('hex')}`;
      const mockEvent = {
        id: eventId,
        type: eventType || 'payment_intent.succeeded',
        data: {
          object: {
            id: `pi_${crypto.randomBytes(6).toString('hex')}`,
            customer: customerId,
            amount: amountCents ?? 9900,
            currency: 'EUR',
            invoice: `in_${crypto.randomBytes(4).toString('hex')}`,
          },
        },
      };

      const result = this.paymentService.processStripeWebhook(mockEvent);
      res.json({
        success: true,
        eventId,
        reconciled: result.status === 'reconciled',
        duplicate: result.status === 'duplicate',
        ledger: result.ledgerEntry,
      });
    } catch (err) {
      next(err);
    }
  };

  listLedger = (_req: Request, res: Response, next: NextFunction) => {
    try {
      const entries = this.paymentService.listLedger();
      res.json({ success: true, data: entries });
    } catch (err) {
      next(err);
    }
  };

  getGrowthMetrics = (_req: Request, res: Response, next: NextFunction) => {
    try {
      const metrics = this.paymentService.getMetrics();
      res.json({ success: true, data: metrics });
    } catch (err) {
      next(err);
    }
  };
}
