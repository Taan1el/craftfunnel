import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../services/api';

function reply(body: string, status: number, contentType: string) {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, { status, headers: { 'Content-Type': contentType } }));
}

afterEach(() => vi.restoreAllMocks());

describe('API error parsing', () => {
  it('reads application/problem+json as JSON and shows the server wording', async () => {
    reply(JSON.stringify({ type: 'about:blank', title: 'Not Found', status: 404, detail: 'Customer not found', instance: 'urn:request:abc', success: false, error: 'Customer not found' }), 404, 'application/problem+json; charset=utf-8');
    await expect(api.getCustomerTimeline('cus_missing')).rejects.toThrow('Customer not found');
  });

  it('falls back to detail, then title, when a problem response has no error field', async () => {
    reply(JSON.stringify({ title: 'Too Many Requests', status: 429, detail: 'Too many requests. Wait 30 seconds and try again.' }), 429, 'application/problem+json');
    await expect(api.getLedger()).rejects.toThrow('Too many requests. Wait 30 seconds and try again.');
    reply(JSON.stringify({ title: 'Service Unavailable', status: 503 }), 503, 'application/problem+json');
    await expect(api.getLedger()).rejects.toThrow('Service Unavailable');
  });

  it('still reads plain application/json successes', async () => {
    reply(JSON.stringify({ success: true, data: [{ id: 'cus_1' }] }), 200, 'application/json; charset=utf-8');
    await expect(api.getCustomers()).resolves.toEqual([{ id: 'cus_1' }]);
  });

  it('reports the status, not a JSON syntax error, when a proxy answers with HTML', async () => {
    reply('<html><body>Bad gateway</body></html>', 502, 'text/html');
    await expect(api.getMetrics()).rejects.toThrow('The server answered 502');
  });

  it('surfaces a rejected simulation from a problem response', async () => {
    reply(JSON.stringify({ status: 400, detail: 'amount_cents must be a positive whole number of at most 100000000.', success: false, error: 'amount_cents must be a positive whole number of at most 100000000.' }), 400, 'application/problem+json');
    await expect(api.simulateWebhook({ event_type: 'charge.refunded', customer_id: 'c', amount_cents: -1 })).rejects.toThrow('amount_cents must be');
  });
});
