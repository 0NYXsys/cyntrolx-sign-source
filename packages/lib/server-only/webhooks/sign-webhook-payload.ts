import { createHmac, randomUUID } from 'node:crypto';

/**
 * CyntrolX: an HMAC signature on every webhook delivery.
 *
 * The upstream header `X-Documenso-Secret` carries the secret itself, so anyone who sees one delivery can forge the
 * next. This header proves the body instead:
 *
 *   X-CyntrolX-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>
 *   X-CyntrolX-Delivery:  <uuid>, new for every attempt
 *
 * A receiver recomputes the HMAC over the exact bytes it received, compares in constant time, refuses a timestamp
 * more than five minutes away and accepts each delivery id (and signature) once. The old header is still sent so
 * existing receivers keep working.
 */
export const SIGNATURE_HEADER = 'X-CyntrolX-Signature';
export const DELIVERY_HEADER = 'X-CyntrolX-Delivery';

export const signWebhookPayload = (options: { secret: string; rawBody: string; timestamp: number }): string => {
  const { secret, rawBody, timestamp } = options;
  const t = Math.floor(timestamp);
  const v1 = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');

  return `t=${t},v1=${v1}`;
};

/** The headers of one delivery. Without a secret there is nothing to sign with: only the delivery id is sent. */
export const webhookSignatureHeaders = (options: {
  secret: string | null;
  rawBody: string;
  now?: Date;
}): Record<string, string> => {
  const headers: Record<string, string> = { [DELIVERY_HEADER]: randomUUID() };

  if (options.secret) {
    headers[SIGNATURE_HEADER] = signWebhookPayload({
      secret: options.secret,
      rawBody: options.rawBody,
      timestamp: (options.now ?? new Date()).getTime() / 1000,
    });
  }

  return headers;
};
