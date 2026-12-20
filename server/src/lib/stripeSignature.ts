import { createHmac, timingSafeEqual } from 'node:crypto';

export type SignatureResult =
  | { ok: true }
  | { ok: false; reason: 'missing_header' | 'malformed_header' | 'timestamp_outside_tolerance' | 'no_matching_signature' };

const MAX_HEADER_LENGTH = 1024;

/** Signature Stripe puts in the Stripe-Signature header: HMAC-SHA256 over `${timestamp}.${raw body}`. */
export function computeStripeSignature(secret: string, timestamp: number, rawBody: Buffer): string {
  return createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest('hex');
}

/** Builds a header value the way Stripe does. Used by tests and by anyone replaying an event locally. */
export function signStripePayload(secret: string, rawBody: Buffer | string, timestamp = Math.floor(Date.now() / 1000)): string {
  const body = typeof rawBody === 'string' ? Buffer.from(rawBody) : rawBody;
  return `t=${timestamp},v1=${computeStripeSignature(secret, timestamp, body)}`;
}

/**
 * Verifies a Stripe-Signature header against the exact bytes that were received. The body must be the raw
 * request body, not a parsed and re-serialized copy, or the digest will not match.
 */
export function verifyStripeSignature(
  rawBody: Buffer,
  header: string | undefined,
  secret: string,
  toleranceSeconds: number,
  nowSeconds = Math.floor(Date.now() / 1000)
): SignatureResult {
  if (!header) return { ok: false, reason: 'missing_header' };
  if (header.length > MAX_HEADER_LENGTH) return { ok: false, reason: 'malformed_header' };

  let timestamp: number | undefined;
  const candidates: Buffer[] = [];
  for (const part of header.split(',')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (key === 't' && /^\d{1,12}$/.test(value)) timestamp = Number(value);
    else if (key === 'v1' && /^[0-9a-fA-F]{64}$/.test(value)) candidates.push(Buffer.from(value, 'hex'));
  }
  if (timestamp === undefined || candidates.length === 0) return { ok: false, reason: 'malformed_header' };
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) return { ok: false, reason: 'timestamp_outside_tolerance' };

  const expected = Buffer.from(computeStripeSignature(secret, timestamp, rawBody), 'hex');
  const matches = candidates.some((candidate) => candidate.length === expected.length && timingSafeEqual(candidate, expected));
  return matches ? { ok: true } : { ok: false, reason: 'no_matching_signature' };
}
