import request from 'supertest';
import type { Express } from 'express';
import { loadConfig, type ServerConfig } from '../src/lib/config.js';
import { signStripePayload } from '../src/lib/stripeSignature.js';

export const WEBHOOK_SECRET = 'whsec_synthetic_test_secret';

/** Defaults with a quiet logger and a webhook secret, plus whatever a test wants to change. */
export function testConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  return { ...loadConfig({ NODE_ENV: 'test' }), webhookSecret: WEBHOOK_SECRET, ...overrides };
}

/** Posts an event to the webhook route, signed the way Stripe signs it. */
export function postSignedWebhook(app: Express, payload: unknown, secret = WEBHOOK_SECRET) {
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
  return request(app)
    .post('/api/payments/webhook')
    .set('Content-Type', 'application/json')
    .set('Stripe-Signature', signStripePayload(secret, body))
    .send(body);
}
