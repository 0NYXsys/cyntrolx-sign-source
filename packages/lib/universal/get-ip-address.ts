import { env } from '../utils/env';

/**
 * The address of the visitor, for audit logs, recipient records and rate limits.
 *
 * CyntrolX Sign runs behind an ALB, usually behind Cloudflare as well. Each proxy adds the address of the peer it
 * saw to the END of `X-Forwarded-For`; everything to the left of that is whatever the previous hop (or the visitor)
 * sent, so the first entry can be forged by anyone. The entries that can be trusted are the ones the proxies we run
 * wrote, counted from the right:
 *
 *   NEXT_PRIVATE_TRUSTED_PROXY_COUNT  how many proxies sit in FRONT of the load balancer, and so appear in the list
 *                                     (0 = the ALB is the edge: the last entry is the visitor; 1 = Cloudflare in front:
 *                                     the last entry is Cloudflare, the one before it the visitor). Default 0.
 *   NEXT_PRIVATE_TRUST_CF_CONNECTING_IP  "true" = Cloudflare is in front and the origin only accepts Cloudflare, so
 *                                     `CF-Connecting-IP` is the visitor and wins over the list. Default off: with
 *                                     the load balancer open to the internet anyone could send that header.
 *
 * `X-Real-IP` (set by a single trusted reverse proxy such as nginx) is the fallback when there is no list. The other
 * client-controlled headers (`X-Client-IP`, `True-Client-IP`) are never read: nothing in our path sets them.
 */
const trustedProxyCount = (): number => {
  const n = Number(env('NEXT_PRIVATE_TRUSTED_PROXY_COUNT') ?? 0);

  return Number.isInteger(n) && n >= 0 && n <= 10 ? n : 0;
};

export const getIpAddress = (req: Request) => {
  if (env('NEXT_PRIVATE_TRUST_CF_CONNECTING_IP') === 'true') {
    const cfConnectingIp = req.headers.get('cf-connecting-ip')?.trim();

    if (cfConnectingIp) {
      return cfConnectingIp;
    }
  }

  const forwarded = req.headers.get('x-forwarded-for');

  if (forwarded) {
    const hops = forwarded
      .split(',')
      .map((hop) => hop.trim())
      .filter(Boolean);

    if (hops.length > 0) {
      // Past the trusted proxies, counted from the right; a list shorter than that means the visitor is its first entry.
      return hops[Math.max(0, hops.length - 1 - trustedProxyCount())];
    }
  }

  const realIp = req.headers.get('x-real-ip')?.trim();

  if (realIp) {
    return realIp;
  }

  throw new Error('No IP address found');
};
