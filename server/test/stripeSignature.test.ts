import { describe, it, expect } from 'vitest';
import { signStripePayload, verifyStripeSignature } from '../src/lib/stripeSignature.js';

const SECRET = 'whsec_synthetic_unit_secret';
const NOW = 1_800_000_000;
const body = Buffer.from('{"id":"evt_1","type":"charge.refunded"}');

describe('verifyStripeSignature', () => {
  it('accepts a header signed over the exact body within the tolerance', () => {
    expect(verifyStripeSignature(body, signStripePayload(SECRET, body, NOW), SECRET, 300, NOW + 299)).toEqual({ ok: true });
  });

  it('rejects a body that changed by one byte', () => {
    const header = signStripePayload(SECRET, body, NOW);
    const result = verifyStripeSignature(Buffer.from('{"id":"evt_2","type":"charge.refunded"}'), header, SECRET, 300, NOW);
    expect(result).toEqual({ ok: false, reason: 'no_matching_signature' });
  });

  it('rejects the wrong secret, an old timestamp and a missing or garbled header', () => {
    const header = signStripePayload(SECRET, body, NOW);
    expect(verifyStripeSignature(body, header, 'whsec_other', 300, NOW)).toMatchObject({ ok: false, reason: 'no_matching_signature' });
    expect(verifyStripeSignature(body, header, SECRET, 300, NOW + 301)).toMatchObject({ ok: false, reason: 'timestamp_outside_tolerance' });
    expect(verifyStripeSignature(body, undefined, SECRET, 300, NOW)).toMatchObject({ ok: false, reason: 'missing_header' });
    expect(verifyStripeSignature(body, 't=abc,v1=zz', SECRET, 300, NOW)).toMatchObject({ ok: false, reason: 'malformed_header' });
    expect(verifyStripeSignature(body, 'x'.repeat(2000), SECRET, 300, NOW)).toMatchObject({ ok: false, reason: 'malformed_header' });
  });

  it('accepts any one matching v1 signature when several are present', () => {
    const real = signStripePayload(SECRET, body, NOW).split(',')[1];
    const header = `t=${NOW},v1=${'0'.repeat(64)},${real},v0=ignored`;
    expect(verifyStripeSignature(body, header, SECRET, 300, NOW)).toEqual({ ok: true });
  });
});
