import fs from 'node:fs';
import path from 'node:path';
import { NEXT_PUBLIC_WEBAPP_URL } from '@documenso/lib/constants/app';
import { prisma } from '@documenso/prisma';
import { expect, test } from '@playwright/test';

import { apiCreateTestContext, apiSeedDraftDocument } from '../fixtures/api-seeds';

const WEBAPP_BASE_URL = NEXT_PUBLIC_WEBAPP_URL();

const CLIENT_ASSETS_DIR = path.join(__dirname, '../../../../apps/remix/build/client/assets');

const PERMISSIONS_POLICY = 'camera=(), microphone=(), geolocation=(), payment=()';

test.describe.configure({
  mode: 'parallel',
});

// One path per class in apps/remix/server/security-headers.ts. COOP must stay `unsafe-none`
// wherever a customer's page frames or opens us; the embed popup auth flow needs `window.opener`.
const PAGE_CLASSES = [
  { path: '/signin', frameAncestors: "frame-ancestors 'self'", coop: 'same-origin-allow-popups' },
  { path: '/embed/sign/not-a-token', frameAncestors: 'frame-ancestors *', coop: 'unsafe-none' },
  { path: '/embed/direct/not-a-token', frameAncestors: 'frame-ancestors *', coop: 'unsafe-none' },
  { path: '/embed/auth/popup?provider=account', frameAncestors: "frame-ancestors 'none'", coop: 'unsafe-none' },
  { path: '/embed/auth/complete?status=ok', frameAncestors: "frame-ancestors 'none'", coop: 'unsafe-none' },
  { path: '/sign/not-a-token', frameAncestors: 'frame-ancestors *', coop: 'unsafe-none' },
  { path: '/d/not-a-token', frameAncestors: 'frame-ancestors *', coop: 'unsafe-none' },
];

for (const { path: pagePath, frameAncestors, coop } of PAGE_CLASSES) {
  test(`[SECURITY HEADERS]: ${pagePath} gets the page headers of its class`, async ({ request }) => {
    const response = await request.get(`${WEBAPP_BASE_URL}${pagePath}`, { maxRedirects: 0 });
    const headers = response.headers();

    expect(headers['content-type']).toContain('text/html');
    expect(headers['content-security-policy']).toContain(frameAncestors);
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['permissions-policy']).toBe(PERMISSIONS_POLICY);
    expect(headers['cross-origin-opener-policy']).toBe(coop);
  });
}

test('[SECURITY HEADERS]: API responses carry no page headers', async ({ request }) => {
  const response = await request.get(`${WEBAPP_BASE_URL}/api/health`);
  const headers = response.headers();

  expect(headers['content-type']).toContain('application/json');
  expect(headers['content-security-policy']).toBeUndefined();
  expect(headers['cross-origin-opener-policy']).toBeUndefined();
});

// The load balancer adds `X-Content-Type-Options: nosniff` to every response, so every script,
// worker, style and font must be served with its real type or the browser refuses it.
test('[SECURITY HEADERS]: static assets are served with their real Content-Type', async ({ request }) => {
  const assets = fs.readdirSync(CLIENT_ASSETS_DIR);

  const findAsset = (pattern: RegExp) => {
    const asset = assets.find((name) => pattern.test(name));

    expect(asset, `no asset matching ${pattern}`).toBeDefined();

    return `/assets/${asset}`;
  };

  const expectations = [
    { path: findAsset(/^entry\.client-.*\.js$/), contentType: 'text/javascript' },
    { path: findAsset(/^pdf\.worker-.*\.mjs$/), contentType: 'text/javascript' },
    { path: findAsset(/\.css$/), contentType: 'text/css' },
    { path: '/fonts/general-sans-400.woff2', contentType: 'font/woff2' },
    { path: '/fonts/caveat-regular.ttf', contentType: 'font/ttf' },
    { path: '/site.webmanifest', contentType: 'application/manifest+json' },
  ];

  for (const { path: assetPath, contentType } of expectations) {
    const response = await request.get(`${WEBAPP_BASE_URL}${assetPath}`);

    expect(response.status(), assetPath).toBe(200);
    expect(response.headers()['content-type'], assetPath).toContain(contentType);
  }
});

test('[SECURITY HEADERS]: document downloads are served as PDF', async ({ request }) => {
  // Authoring through the API needs an administrator while the CyntrolX access rule is on.
  const context = await apiCreateTestContext('e2e-headers');
  await prisma.user.update({ where: { id: context.user.id }, data: { roles: ['USER', 'ADMIN'] } });

  const { envelope, token } = await apiSeedDraftDocument(request, { context });

  const response = await request.get(
    `${WEBAPP_BASE_URL}/api/v2/envelope/item/${envelope.envelopeItems[0].id}/download?version=original`,
    { headers: { Authorization: `Bearer ${token}` } },
  );

  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toBe('application/pdf');
  expect((await response.body()).subarray(0, 5).toString()).toBe('%PDF-');
});

// The PostHog reverse proxy let any visitor make the server call PostHog (with their cookies).
test('[OUTBOUND]: /ingest is not proxied anywhere', async ({ request }) => {
  for (const method of ['GET', 'POST'] as const) {
    const response = await request.fetch(`${WEBAPP_BASE_URL}/ingest/e/?ip=1`, {
      method,
      data: method === 'POST' ? '{}' : undefined,
    });

    expect(response.status(), method).toBe(404);
    expect(response.headers()['content-type'], method).toContain('text/html');
  }
});
