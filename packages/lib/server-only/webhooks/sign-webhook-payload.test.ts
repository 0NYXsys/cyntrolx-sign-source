import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { DELIVERY_HEADER, SIGNATURE_HEADER, signWebhookPayload, webhookSignatureHeaders } from './sign-webhook-payload';

const secret = 'whsec-0123456789abcdef0123456789abcdef';
const rawBody = JSON.stringify({
  event: 'DOCUMENT_COMPLETED',
  payload: { envelopeId: 'envelope_abc', externalId: 'lar_0000000000000001' },
});

describe('signWebhookPayload', () => {
  it('signs "<t>.<raw body>" with HMAC-SHA256 and the secret', () => {
    const header = signWebhookPayload({ secret, rawBody, timestamp: 1800000000 });

    expect(header).toBe(
      `t=1800000000,v1=${createHmac('sha256', secret).update(`1800000000.${rawBody}`).digest('hex')}`,
    );
  });

  it('drops fractions of a second from the timestamp', () => {
    expect(signWebhookPayload({ secret, rawBody, timestamp: 1800000000.987 })).toBe(
      signWebhookPayload({ secret, rawBody, timestamp: 1800000000 }),
    );
  });

  it('changes when the body, the timestamp or the secret changes', () => {
    const base = signWebhookPayload({ secret, rawBody, timestamp: 1800000000 });

    expect(
      signWebhookPayload({ secret, rawBody: rawBody.replace('COMPLETED', 'REJECTED'), timestamp: 1800000000 }),
    ).not.toBe(base);
    expect(signWebhookPayload({ secret, rawBody, timestamp: 1800000001 })).not.toBe(base);
    expect(signWebhookPayload({ secret: `${secret}x`, rawBody, timestamp: 1800000000 })).not.toBe(base);
  });
});

describe('webhookSignatureHeaders', () => {
  it('sends a signature and a new delivery id for every call', () => {
    const now = new Date('2027-01-15T08:00:00Z');
    const a = webhookSignatureHeaders({ secret, rawBody, now });
    const b = webhookSignatureHeaders({ secret, rawBody, now });

    expect(a[SIGNATURE_HEADER]).toBe(signWebhookPayload({ secret, rawBody, timestamp: now.getTime() / 1000 }));
    expect(a[DELIVERY_HEADER]).toMatch(/^[0-9a-f-]{36}$/);
    expect(a[DELIVERY_HEADER]).not.toBe(b[DELIVERY_HEADER]);
  });

  it('sends no signature without a secret', () => {
    const h = webhookSignatureHeaders({ secret: null, rawBody });

    expect(h[SIGNATURE_HEADER]).toBeUndefined();
    expect(h[DELIVERY_HEADER]).toBeDefined();
  });
});
