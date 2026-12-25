/**
 * CyntrolX Analytics for CyntrolX Sign (site "sign", identified tier). Server only.
 *
 * Environment (all optional; without the first two no tag is rendered):
 *   NEXT_PRIVATE_CX_ANALYTICS_ORIGIN     the collector origin
 *   NEXT_PRIVATE_CX_ANALYTICS_SITE_KEY   the site key of "sign"
 *   NEXT_PRIVATE_CX_ANALYTICS_IDENT_KEY  the site's identity key (signed-in areas only)
 * None of these may be renamed to NEXT_PUBLIC_*: those are shipped to every browser.
 */
import { createHmac } from 'node:crypto';

import { env } from '@documenso/lib/utils/env';

export type CxAnalytics = { src: string; siteKey: string; identity: string | null };

const b64url = (v: string | Buffer) => Buffer.from(v).toString('base64url');

/** base64url(JSON{ u, r, exp }) + "." + base64url(HMAC-SHA256(key, "ident\n" + body)). Ten minutes. */
export const signCxIdentity = (
  key: string,
  user: { id: number; roles?: readonly string[] },
  now = Date.now(),
): string => {
  const role = user.roles?.includes('ADMIN') ? 'admin' : 'user';
  const body = b64url(JSON.stringify({ u: `sign-${user.id}`, r: role, exp: Math.floor(now / 1000) + 600 }));
  return `${body}.${createHmac('sha256', key).update(`ident\n${body}`).digest('base64url')}`;
};

/** Embedded signing (framed on customer sites) and the internal PDF renderer never load the tracker. */
const EXCLUDED = /^\/(?:embed|__htmltopdf)(?:\/|$)/;

export const getCxAnalytics = (
  request: Request,
  user: { id: number; roles?: readonly string[] } | null,
): CxAnalytics | null => {
  const origin = (env('NEXT_PRIVATE_CX_ANALYTICS_ORIGIN') ?? '').replace(/\/+$/, '');
  const siteKey = env('NEXT_PRIVATE_CX_ANALYTICS_SITE_KEY') ?? '';
  if (!/^https:\/\/[a-z0-9.-]+$/.test(origin) || !/^[A-Za-z0-9_-]{8,64}$/.test(siteKey)) {
    return null;
  }
  if (EXCLUDED.test(new URL(request.url).pathname)) {
    return null;
  }
  const identKey = env('NEXT_PRIVATE_CX_ANALYTICS_IDENT_KEY');
  return { src: `${origin}/a.js`, siteKey, identity: user && identKey ? signCxIdentity(identKey, user) : null };
};
