import { describe, it, expect } from 'vitest';
import { loadConfig } from '../src/lib/config.js';

describe('loadConfig', () => {
  it('has safe defaults: no proxy trust, CORS off, no webhook secret', () => {
    const config = loadConfig({});
    expect(config.port).toBe(4000);
    expect(config.trustProxyHops).toBe(0);
    expect(config.corsOrigins).toEqual([]);
    expect(config.webhookSecret).toBeUndefined();
    expect(config.logLevel).toBe('info');
  });

  it('is silent under test unless a level is asked for', () => {
    expect(loadConfig({ NODE_ENV: 'test' }).logLevel).toBe('silent');
    expect(loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'debug' }).logLevel).toBe('debug');
  });

  it('takes TRUST_PROXY as a hop count and refuses true', () => {
    expect(loadConfig({ TRUST_PROXY: '2' }).trustProxyHops).toBe(2);
    expect(() => loadConfig({ TRUST_PROXY: 'true' })).toThrow('hops, not true');
  });

  it('accepts an explicit origin list and refuses wildcards, null and paths', () => {
    expect(loadConfig({ CORS_ORIGINS: 'https://app.example.com, http://localhost:5173' }).corsOrigins).toEqual(['https://app.example.com', 'http://localhost:5173']);
    expect(() => loadConfig({ CORS_ORIGINS: '*' })).toThrow('CORS_ORIGINS');
    expect(() => loadConfig({ CORS_ORIGINS: 'null' })).toThrow('CORS_ORIGINS');
    expect(() => loadConfig({ CORS_ORIGINS: 'https://app.example.com/path' })).toThrow('without a path');
  });

  it('rejects values that are not whole numbers or are out of range', () => {
    expect(() => loadConfig({ PORT: 'abc' })).toThrow('PORT must be a whole number');
    expect(() => loadConfig({ PORT: '70000' })).toThrow('PORT must be between');
    expect(() => loadConfig({ LOG_LEVEL: 'loud' })).toThrow('LOG_LEVEL');
    expect(loadConfig({ RATE_LIMIT_INGEST_PER_MINUTE: '0' }).rateLimits.ingestPerMinute).toBe(0);
  });
});
