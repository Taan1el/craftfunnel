import { describe, it, expect } from 'vitest';
import { Writable } from 'node:stream';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createLogger, requestIdFrom } from '../src/lib/logger.js';
import { testConfig } from './helpers.js';

function logSink() {
  const lines: string[] = [];
  const stream = new Writable({ write(chunk, _encoding, done) { lines.push(chunk.toString()); done(); } });
  return { stream, entries: () => lines.join('').split('\n').filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>), text: () => lines.join('') };
}

describe('structured logging', () => {
  it('writes one JSON object per line with a level label and service name', () => {
    const sink = logSink();
    createLogger('info', sink.stream).info({ port: 4000 }, 'server listening');
    expect(sink.entries()[0]).toMatchObject({ level: 'info', service: 'craftfunnel-api', msg: 'server listening', port: 4000 });
  });

  it('redacts authorization headers, cookies, signatures, passwords, tokens and secrets', () => {
    const sink = logSink();
    createLogger('info', sink.stream).info({
      req: { headers: { authorization: 'Bearer abc123', cookie: 'sid=cookie-value', 'stripe-signature': 't=1,v1=sig-value', 'x-api-key': 'key-value' } },
      password: 'hunter2-value',
      body: { token: 'token-value', password: 'other-password' },
      config: { webhookSecret: 'whsec_value' },
    }, 'check');

    const text = sink.text();
    for (const secret of ['abc123', 'cookie-value', 'sig-value', 'key-value', 'hunter2-value', 'token-value', 'other-password', 'whsec_value']) {
      expect(text, secret).not.toContain(secret);
    }
    expect(text).toContain('[redacted]');
  });

  it('puts a request id on every response and log line, accepting a well-formed incoming one', async () => {
    const sink = logSink();
    const { app } = createApp(':memory:', true, { config: testConfig({ logLevel: 'info' }), logger: createLogger('info', sink.stream) });

    const generated = await request(app).get('/api/customers');
    expect(generated.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);

    const echoed = await request(app).get('/api/customers').set('X-Request-Id', 'trace-abc-12345');
    expect(echoed.headers['x-request-id']).toBe('trace-abc-12345');

    const replaced = await request(app).get('/api/customers').set('X-Request-Id', 'bad id\twith spaces');
    expect(replaced.headers['x-request-id']).not.toContain('bad');

    const access = sink.entries().filter((entry) => entry.msg === 'request completed');
    expect(access.length).toBe(3);
    expect(access[1]).toMatchObject({ req: { id: 'trace-abc-12345', method: 'GET', path: '/api/customers' }, res: { statusCode: 200 } });
  });

  it('does not log query strings or bodies in the access log', async () => {
    const sink = logSink();
    const { app } = createApp(':memory:', true, { config: testConfig({ logLevel: 'info' }), logger: createLogger('info', sink.stream) });

    await request(app).get('/api/customers?token=query-secret-value');
    await request(app).post('/api/experiments/evaluate').send({ experiment_key: 'onboarding_flow_v2', user_id: 'body-secret-user' });

    expect(sink.text()).not.toContain('query-secret-value');
    expect(sink.text()).not.toContain('body-secret-user');
  });

  it('logs a startup warning when the webhook secret is missing and logs rejected requests', async () => {
    const sink = logSink();
    const { app } = createApp(':memory:', true, { config: testConfig({ webhookSecret: undefined, logLevel: 'info' }), logger: createLogger('info', sink.stream) });
    await request(app).get('/api/customers/' + 'x'.repeat(150));

    const messages = sink.entries().map((entry) => entry.msg);
    expect(messages).toContain('STRIPE_WEBHOOK_SECRET is not set, so POST /api/payments/webhook refuses every request');
    expect(messages).toContain('request rejected');
  });

  it('stays silent in tests unless a level is asked for', async () => {
    const config = testConfig();
    expect(config.logLevel).toBe('silent');
  });

  it('only accepts a request id of letters, digits, dots, dashes and underscores', () => {
    expect(requestIdFrom('abcdefgh-1234')).toBe('abcdefgh-1234');
    expect(requestIdFrom('short')).not.toBe('short');
    expect(requestIdFrom('x'.repeat(65))).not.toContain('xxxx');
    expect(requestIdFrom(undefined)).toMatch(/^[0-9a-f-]{36}$/);
  });
});
