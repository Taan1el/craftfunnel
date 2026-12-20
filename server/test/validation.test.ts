import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp, AppContext } from '../src/app.js';
import { testConfig } from './helpers.js';

describe('input validation', () => {
  let ctx: AppContext;
  let customerId: string;

  beforeEach(async () => {
    ctx = createApp(':memory:', true, { config: testConfig() });
    customerId = (await request(ctx.app).get('/api/customers')).body.data[0].id;
  });

  const rejected = (res: request.Response, status = 400) => {
    expect(res.status).toBe(status);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body).toMatchObject({ success: false, status });
    expect(typeof res.body.error).toBe('string');
  };

  describe('body shape', () => {
    it('rejects a body that is not an object', async () => {
      rejected(await request(ctx.app).post('/api/experiments/evaluate').set('Content-Type', 'application/json').send('[1,2]'));
      rejected(await request(ctx.app).post('/api/funnel/track').set('Content-Type', 'application/json').send('null'));
    });

    it('rejects fields the route does not take instead of ignoring them', async () => {
      const res = await request(ctx.app).post('/api/experiments/evaluate').send({ experiment_key: 'onboarding_flow_v2', user_id: 'u1', is_admin: true });
      rejected(res);
      expect(res.body.error).toContain('is_admin');
      rejected(await request(ctx.app).post('/api/funnel/track').send({ customer_id: customerId, stage: 'visited', extra: 1 }));
      rejected(await request(ctx.app).post('/api/payments/simulate').send({ customer_id: customerId, status: 'paid' }));
    });
  });

  describe('lengths and characters', () => {
    it('caps identifiers and rejects control characters', async () => {
      rejected(await request(ctx.app).post('/api/experiments/evaluate').send({ experiment_key: 'onboarding_flow_v2', user_id: 'u'.repeat(201) }));
      rejected(await request(ctx.app).post('/api/experiments/evaluate').send({ experiment_key: 'k'.repeat(101), user_id: 'u1' }));
      rejected(await request(ctx.app).post('/api/experiments/evaluate').send({ experiment_key: 'onboarding_flow_v2', user_id: 'line\nbreak' }));
      rejected(await request(ctx.app).post('/api/funnel/track').send({ customer_id: 'c'.repeat(101), stage: 'visited' }));
    });

    it('still accepts values at the limit', async () => {
      const res = await request(ctx.app).post('/api/experiments/evaluate').send({ experiment_key: 'onboarding_flow_v2', user_id: 'u'.repeat(200) });
      expect(res.status).toBe(200);
    });
  });

  describe('funnel metadata', () => {
    it('accepts a small object', async () => {
      const res = await request(ctx.app).post('/api/funnel/track').send({ customer_id: customerId, stage: 'activated', metadata: { feature: 'export', nested: { a: 1 } } });
      expect(res.status).toBe(201);
    });

    it('rejects non-objects, deep nesting and too many keys', async () => {
      rejected(await request(ctx.app).post('/api/funnel/track').send({ customer_id: customerId, stage: 'activated', metadata: 'text' }));
      rejected(await request(ctx.app).post('/api/funnel/track').send({ customer_id: customerId, stage: 'activated', metadata: { a: { b: { c: { d: {} } } } } }));
      const many = Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`k${i}`, i]));
      rejected(await request(ctx.app).post('/api/funnel/track').send({ customer_id: customerId, stage: 'activated', metadata: many }));
    });

    it('answers 404, not a server error, for a customer that does not exist', async () => {
      const res = await request(ctx.app).post('/api/funnel/track').send({ customer_id: 'cus_missing', stage: 'visited' });
      rejected(res, 404);
      expect(res.body.error).toBe('Customer not found');
    });
  });

  describe('simulate', () => {
    it('requires whole-number cents within a ceiling', async () => {
      rejected(await request(ctx.app).post('/api/payments/simulate').send({ customer_id: customerId, amount_cents: 99.5 }));
      rejected(await request(ctx.app).post('/api/payments/simulate').send({ customer_id: customerId, amount_cents: 1e12 }));
      rejected(await request(ctx.app).post('/api/payments/simulate').send({ customer_id: customerId, amount_cents: '500' }));
    });

    it('rejects an event id that is not a string, but still generates one when it is empty', async () => {
      rejected(await request(ctx.app).post('/api/payments/simulate').send({ customer_id: customerId, idempotency_key: { a: 1 } }));
      rejected(await request(ctx.app).post('/api/payments/simulate').send({ customer_id: customerId, idempotency_key: 'k'.repeat(256) }));
      const res = await request(ctx.app).post('/api/payments/simulate').send({ customer_id: customerId, idempotency_key: '' });
      expect(res.status).toBe(200);
      expect(res.body.eventId).toMatch(/^evt_sim_/);
    });
  });

  describe('params and query', () => {
    it('rejects an id that is too long or has characters outside the allowlist', async () => {
      rejected(await request(ctx.app).get('/api/customers/' + 'x'.repeat(101)));
      rejected(await request(ctx.app).get("/api/customers/x'%20OR%201=1--"));
      rejected(await request(ctx.app).get('/api/customers/a%20b/timeline'));
    });

    it('rejects a malformed escape in the path instead of failing with a server error', async () => {
      const res = await request(ctx.app).get('/api/customers/%E0%A4%A');
      expect(res.status).toBe(400);
      expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    });

    it('still answers 404 for a well-formed id that does not exist', async () => {
      rejected(await request(ctx.app).get('/api/customers/cus_does_not_exist'), 404);
    });

    it('rejects query parameters on routes that take none', async () => {
      for (const url of ['/api/customers?limit=5', '/api/funnel/metrics?x=1', '/api/payments/ledger?page=2', '/api/health?probe=1']) {
        rejected(await request(ctx.app).get(url));
      }
    });
  });

  describe('webhook payload fields', () => {
    it('rejects a signed event whose fields have the wrong types', async () => {
      const { postSignedWebhook } = await import('./helpers.js');
      rejected(await postSignedWebhook(ctx.app, { id: 'evt_t1', type: 'charge.refunded', data: { object: { customer: customerId, amount: '4900' } } }));
      rejected(await postSignedWebhook(ctx.app, { id: 'evt_t2', type: 'charge.refunded', data: { object: { customer: { id: 'x' } } } }));
      rejected(await postSignedWebhook(ctx.app, { id: 'e'.repeat(300), type: 'charge.refunded' }));
      rejected(await postSignedWebhook(ctx.app, []));
    });

    it('accepts Stripe nulls and extra fields it does not read', async () => {
      const { postSignedWebhook } = await import('./helpers.js');
      const res = await postSignedWebhook(ctx.app, { id: 'evt_t3', object: 'event', livemode: false, type: 'payment_intent.succeeded', data: { object: { customer: customerId, amount: 700, invoice: null, metadata: { a: 'b' } } } });
      expect(res.status).toBe(200);
      expect(res.body.reconciled).toBe(true);
    });
  });
});
