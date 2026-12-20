import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { LOCAL_CSP } from '../../client/localBuild.js';
import { testConfig } from './helpers.js';

const folders: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const folder of folders.splice(0)) fs.rmSync(folder, { recursive: true, force: true });
});

function clientDistWithIndex(): string {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'craftfunnel-dist-'));
  folders.push(folder);
  fs.writeFileSync(path.join(folder, 'index.html'), '<!doctype html><div id="root"></div>');
  return folder;
}

function directives(policy: string): Map<string, string> {
  return new Map(policy.split(';').map((part) => part.trim()).filter(Boolean).map((part) => {
    const [name, ...values] = part.split(/\s+/);
    return [name, values.join(' ')] as [string, string];
  }));
}

describe('response headers', () => {
  const { app } = createApp(':memory:', true, { config: testConfig(), clientDist: path.join(os.tmpdir(), 'craftfunnel-no-such-dist') });

  it('sends the security headers on API responses and hides the framework', async () => {
    const res = await request(app).get('/api/health');

    expect(res.headers['strict-transport-security']).toMatch(/max-age=\d+/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(res.headers['permissions-policy']).toBe('camera=(), microphone=(), geolocation=()');
    expect(res.headers['cross-origin-opener-policy']).toBe('same-origin');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('marks every API response, errors and 404s included, as not cacheable', async () => {
    for (const url of ['/api/health', '/api/customers', '/api/does-not-exist']) {
      const res = await request(app).get(url);
      expect(res.headers['cache-control'], url).toBe('no-store');
    }
    const rejected = await request(app).post('/api/funnel/track').set('Content-Type', 'text/plain').send('x');
    expect(rejected.headers['cache-control']).toBe('no-store');
  });

  it('serves the client HTML with a CSP that carries every directive of the Pages build policy', async () => {
    const served = createApp(':memory:', false, { config: testConfig(), clientDist: clientDistWithIndex() });
    const res = await request(served.app).get('/');

    expect(res.status).toBe(200);
    expect(res.headers['content-security-policy']).toBeDefined();
    const served_ = directives(res.headers['content-security-policy']);
    for (const [name, value] of directives(LOCAL_CSP)) expect(served_.get(name), name).toBe(value);
    expect(served_.get('object-src')).toBe("'none'");
    expect(served_.get('frame-ancestors')).toBe("'none'");
    expect(served_.get('script-src')).not.toContain('unsafe');
    // The HTML itself may be cached by the browser; only API responses are no-store.
    expect(res.headers['cache-control']).not.toBe('no-store');
  });

  it('answers an unknown path outside /api with a problem response, not a framework page', async () => {
    const served = createApp(':memory:', false, { config: testConfig(), clientDist: clientDistWithIndex() });
    for (const app_ of [app, served.app]) {
      const res = await request(app_).post('/nothing/here').send({});
      expect(res.status).toBe(404);
      expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(JSON.stringify(res.body)).not.toContain('Cannot POST');
    }
  });
});

describe('CORS', () => {
  it('is off by default: no cross-origin headers, even for a hostile origin', async () => {
    const { app } = createApp(':memory:', true, { config: testConfig() });
    const res = await request(app).get('/api/health').set('Origin', 'https://evil.test');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('allows only the listed origins, and never reflects another one or null', async () => {
    const { app } = createApp(':memory:', true, { config: testConfig({ corsOrigins: ['https://app.example.com'] }) });

    const allowed = await request(app).get('/api/health').set('Origin', 'https://app.example.com');
    expect(allowed.headers['access-control-allow-origin']).toBe('https://app.example.com');

    for (const origin of ['https://evil.test', 'null', 'https://app.example.com.evil.test']) {
      const res = await request(app).get('/api/health').set('Origin', origin);
      expect(res.headers['access-control-allow-origin'], origin).toBeUndefined();
    }
  });
});

describe('request bodies', () => {
  const { app } = createApp(':memory:', true, { config: testConfig() });

  it('answers 415 as a problem response when a JSON route gets another content type', async () => {
    const res = await request(app).post('/api/experiments/evaluate').set('Content-Type', 'text/plain').send('experiment_key=a&user_id=b');
    expect(res.status).toBe(415);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body).toMatchObject({ status: 415, success: false });
  });

  it('answers 413 when a JSON body is over the limit', async () => {
    const res = await request(app).post('/api/funnel/track').set('Content-Type', 'application/json').send(JSON.stringify({ customer_id: 'c', stage: 'visited', metadata: { note: 'x'.repeat(20_000) } }));
    expect(res.status).toBe(413);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body.status).toBe(413);
  });

  it('answers 400 for malformed JSON without echoing it', async () => {
    const res = await request(app).post('/api/experiments/evaluate').set('Content-Type', 'application/json').send('{"user_id": "marker-123",');
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toContain('marker-123');
  });
});

describe('errors', () => {
  it('answers a forced server failure with a generic problem response', async () => {
    const { app, db } = createApp(':memory:', true, { config: testConfig() });
    db.close();

    const res = await request(app).get('/api/customers');

    expect(res.status).toBe(500);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body).toMatchObject({ type: 'about:blank', title: 'Internal Server Error', status: 500, success: false, error: 'Internal Server Error' });
    const text = JSON.stringify(res.body);
    expect(text).not.toMatch(/sqlite|SELECT|node:|\.ts|stack|database is not open/i);
  });

  it('gives each problem response an instance that names the request id', async () => {
    const { app } = createApp(':memory:', true, { config: testConfig() });
    const res = await request(app).get('/api/nope').set('X-Request-Id', 'client-id-12345');
    expect(res.headers['x-request-id']).toBe('client-id-12345');
    expect(res.body.instance).toBe('urn:request:client-id-12345');
  });
});

describe('probes and shutdown state', () => {
  it('answers /livez without touching the database and /readyz after pinging it', async () => {
    const { app } = createApp(':memory:', true, { config: testConfig() });
    expect((await request(app).get('/livez')).body).toEqual({ status: 'ok' });
    expect((await request(app).get('/readyz')).body).toEqual({ status: 'ready' });
    expect((await request(app).get('/api/health')).body.status).toBe('healthy');
  });

  it('reports not ready, but still alive, when the database stops answering', async () => {
    const { app, db } = createApp(':memory:', true, { config: testConfig() });
    db.close();
    expect((await request(app).get('/livez')).status).toBe(200);
    const ready = await request(app).get('/readyz');
    expect(ready.status).toBe(503);
    expect(ready.headers['content-type']).toMatch(/^application\/problem\+json/);
  });

  it('reports 503 on /readyz once shutdown starts and asks clients to close their connections', async () => {
    const { app, lifecycle } = createApp(':memory:', true, { config: testConfig() });
    lifecycle.beginShutdown();
    expect((await request(app).get('/readyz')).status).toBe(503);
    expect((await request(app).get('/livez')).headers.connection).toBe('close');
  });
});

describe('rate limits and proxies', () => {
  it('limits event ingestion per client with a 429 problem response and Retry-After', async () => {
    const config = testConfig({ rateLimits: { ingestPerMinute: 3, webhookPerMinute: 0 } });
    const { app } = createApp(':memory:', true, { config });
    const send = () => request(app).post('/api/experiments/evaluate').send({ experiment_key: 'onboarding_flow_v2', user_id: 'usr_limit' });

    for (let i = 0; i < 3; i += 1) expect((await send()).status).toBe(200);
    const limited = await send();

    expect(limited.status).toBe(429);
    expect(limited.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect(limited.body).toMatchObject({ status: 429, success: false });
    // Reads are not limited by the ingestion limit.
    expect((await request(app).get('/api/customers')).status).toBe(200);
  });

  it('limits the webhook route on its own, counting unsigned attempts', async () => {
    const config = testConfig({ rateLimits: { ingestPerMinute: 0, webhookPerMinute: 2 } });
    const { app } = createApp(':memory:', true, { config });
    const attempt = () => request(app).post('/api/payments/webhook').set('Content-Type', 'application/json').send('{}');

    expect((await attempt()).status).toBe(400);
    expect((await attempt()).status).toBe(400);
    const limited = await attempt();
    expect(limited.status).toBe(429);
    expect(limited.headers['retry-after']).toBeDefined();
  });

  it('does not let a client pick its own address with X-Forwarded-For unless proxies are trusted', async () => {
    const config = testConfig({ rateLimits: { ingestPerMinute: 2, webhookPerMinute: 0 } });
    const { app } = createApp(':memory:', true, { config });
    expect(app.get('trust proxy')).toBe(false);
    // The rate limiter warns once, on the console, when it sees X-Forwarded-For without a proxy setting.
    const warning = vi.spyOn(console, 'error').mockImplementation(() => {});

    const send = (forwarded: string) => request(app).post('/api/experiments/evaluate').set('X-Forwarded-For', forwarded).send({ experiment_key: 'onboarding_flow_v2', user_id: 'usr_xff' });
    await send('10.0.0.1');
    await send('10.0.0.2');
    expect((await send('10.0.0.3')).status).toBe(429);
    expect(warning).toHaveBeenCalled();
  });

  it('takes the proxy count from the configuration and never trusts every hop', () => {
    expect(createApp(':memory:', false, { config: testConfig({ trustProxyHops: 1 }) }).app.get('trust proxy')).toBe(1);
    expect(createApp(':memory:', false, { config: testConfig({ trustProxyHops: 0 }) }).app.get('trust proxy')).not.toBe(true);
  });
});
