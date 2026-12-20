import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Writable } from 'node:stream';
import request from 'supertest';
import { createApp, AppContext } from '../src/app.js';
import { createLogger } from '../src/lib/logger.js';
import { signStripePayload } from '../src/lib/stripeSignature.js';
import { CustomerRepository } from '../src/repositories/customer.repository.js';
import { postSignedWebhook, testConfig, WEBHOOK_SECRET } from './helpers.js';

function logSink() {
  const lines: string[] = [];
  const stream = new Writable({ write(chunk, _encoding, done) { lines.push(chunk.toString()); done(); } });
  return { stream, text: () => lines.join('') };
}

describe('Stripe webhook route', () => {
  let ctx: AppContext;
  let customerId: string;

  beforeEach(async () => {
    ctx = createApp(':memory:', true, { config: testConfig() });
    customerId = (await request(ctx.app).get('/api/customers')).body.data[0].id;
  });
  afterEach(() => vi.restoreAllMocks());

  const event = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    type: 'payment_intent.succeeded',
    data: { object: { id: 'pi_1', customer: customerId, amount: 1500, currency: 'eur', ...extra } },
  });
  const ledgerFor = async (eventId: string) =>
    ((await request(ctx.app).get('/api/payments/ledger')).body.data as { stripe_event_id: string }[]).filter((entry) => entry.stripe_event_id === eventId);

  describe('signature verification', () => {
    it('refuses an unsigned request and records nothing', async () => {
      const res = await request(ctx.app).post('/api/payments/webhook').set('Content-Type', 'application/json').send(JSON.stringify(event('evt_unsigned')));
      expect(res.status).toBe(400);
      expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(res.body.error).toBe('Invalid webhook signature');
      expect(await ledgerFor('evt_unsigned')).toHaveLength(0);
    });

    it('refuses a signature made with a different secret', async () => {
      const res = await postSignedWebhook(ctx.app, event('evt_wrong_secret'), 'whsec_someone_else');
      expect(res.status).toBe(400);
      expect(await ledgerFor('evt_wrong_secret')).toHaveLength(0);
    });

    it('refuses a body that was altered after signing', async () => {
      const signed = JSON.stringify(event('evt_tamper', { amount: 100 }));
      const altered = signed.replace('"amount":100', '"amount":999999');
      const res = await request(ctx.app).post('/api/payments/webhook').set('Content-Type', 'application/json').set('Stripe-Signature', signStripePayload(WEBHOOK_SECRET, signed)).send(altered);
      expect(res.status).toBe(400);
      expect(await ledgerFor('evt_tamper')).toHaveLength(0);
    });

    it('checks the exact bytes received, so a re-serialized copy of the same JSON does not verify', async () => {
      const compact = JSON.stringify(event('evt_bytes'));
      const spaced = JSON.stringify(event('evt_bytes'), null, 2);
      const res = await request(ctx.app).post('/api/payments/webhook').set('Content-Type', 'application/json').set('Stripe-Signature', signStripePayload(WEBHOOK_SECRET, compact)).send(spaced);
      expect(res.status).toBe(400);
    });

    it('refuses a correctly signed request whose timestamp is outside the tolerance', async () => {
      const body = JSON.stringify(event('evt_old'));
      const stale = Math.floor(Date.now() / 1000) - 3600;
      const res = await request(ctx.app).post('/api/payments/webhook').set('Content-Type', 'application/json').set('Stripe-Signature', signStripePayload(WEBHOOK_SECRET, body, stale)).send(body);
      expect(res.status).toBe(400);
      expect(await ledgerFor('evt_old')).toHaveLength(0);
    });

    it('refuses everything with a 503 when no signing secret is configured', async () => {
      const open = createApp(':memory:', true, { config: testConfig({ webhookSecret: undefined }) });
      const res = await postSignedWebhook(open.app, event('evt_no_secret'));
      expect(res.status).toBe(503);
      expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    });

    it('answers 415 for a body that is not JSON', async () => {
      const res = await request(ctx.app).post('/api/payments/webhook').set('Content-Type', 'text/plain').set('Stripe-Signature', 't=1,v1=00').send('hello');
      expect(res.status).toBe(415);
    });
  });

  describe('own body limit', () => {
    it('accepts a signed event larger than the 16 KiB limit of the other JSON routes', async () => {
      const res = await postSignedWebhook(ctx.app, event('evt_big', { description: 'x'.repeat(40_000) }));
      expect(res.status).toBe(200);
      expect(res.body.reconciled).toBe(true);
    });

    it('answers 413 above the webhook limit, before any signature work', async () => {
      const res = await postSignedWebhook(ctx.app, event('evt_huge', { description: 'x'.repeat(300_000) }));
      expect(res.status).toBe(413);
      expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    });

    it('keeps the raw parser on this route only', async () => {
      const res = await request(ctx.app).post('/api/experiments/evaluate').send({ experiment_key: 'onboarding_flow_v2', user_id: 'usr_raw_check' });
      expect(res.status).toBe(200);
      expect(res.body.data.variant).toBeDefined();
    });
  });

  describe('idempotency by event id', () => {
    it('applies a retried event once, however many times it is delivered', async () => {
      const before = (await request(ctx.app).get(`/api/customers/${customerId}`)).body.data.mrr_cents;
      const payload = event('evt_retry');

      const replies = await Promise.all([1, 2, 3].map(() => postSignedWebhook(ctx.app, payload)));

      expect(replies.filter((reply) => reply.body.reconciled === true)).toHaveLength(1);
      expect(replies.filter((reply) => reply.body.duplicate === true)).toHaveLength(2);
      expect(await ledgerFor('evt_retry')).toHaveLength(1);
      expect((await request(ctx.app).get(`/api/customers/${customerId}`)).body.data.mrr_cents).toBe(before + 1500);
    });

    it('rolls back every write when a step fails, so the retry of the same event succeeds', async () => {
      const failure = vi.spyOn(CustomerRepository.prototype, 'updateStatus').mockImplementationOnce(() => { throw new Error('disk full'); });
      const payload = event('evt_atomic');

      const first = await postSignedWebhook(ctx.app, payload);
      expect(first.status).toBe(500);
      expect(await ledgerFor('evt_atomic')).toHaveLength(0);

      const retry = await postSignedWebhook(ctx.app, payload);
      expect(failure).toHaveBeenCalledTimes(2);
      expect(retry.status).toBe(200);
      expect(retry.body.reconciled).toBe(true);
      expect(await ledgerFor('evt_atomic')).toHaveLength(1);
    });
  });

  describe('logging', () => {
    it('never writes the payload, the signature header or the signing secret to the log', async () => {
      const sink = logSink();
      const logged = createApp(':memory:', true, { config: testConfig({ logLevel: 'debug' }), logger: createLogger('debug', sink.stream) });
      const id = (await request(logged.app).get('/api/customers')).body.data[0].id;
      const payload = { id: 'evt_log_ok', type: 'payment_intent.succeeded', data: { object: { customer: id, amount: 1500, customer_email: 'private-person@example.test', description: 'marker-payload-text' } } };

      const accepted = await postSignedWebhook(logged.app, payload);
      const rejected = await postSignedWebhook(logged.app, { ...payload, id: 'evt_log_bad' }, 'whsec_someone_else');
      const malformed = await request(logged.app).post('/api/payments/webhook').set('Content-Type', 'application/json').set('Stripe-Signature', 'v1=secret-looking-signature-value').send('{"card":"4242424242424242",');
      expect([accepted.status, rejected.status, malformed.status]).toEqual([200, 400, 400]);

      const text = sink.text();
      expect(text).toContain('evt_log_ok');
      expect(text).toContain('webhook signature rejected');
      for (const secret of [WEBHOOK_SECRET, 'whsec_someone_else', 'private-person@example.test', 'marker-payload-text', 'secret-looking-signature-value', '4242424242424242', 'v1=']) {
        expect(text, secret).not.toContain(secret);
      }
    });
  });
});
