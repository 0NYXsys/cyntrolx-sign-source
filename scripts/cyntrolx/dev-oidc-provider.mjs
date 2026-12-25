#!/usr/bin/env node
/**
 * Development-only OpenID Connect provider for trying the OIDC sign-in and tenant
 * provisioning locally. Never deploy it: it signs anyone in who clicks a button.
 *
 *   node scripts/cyntrolx/dev-oidc-provider.mjs            # http://127.0.0.1:9400
 *   OIDC_DEV_PORT=9500 node scripts/cyntrolx/dev-oidc-provider.mjs
 *
 * App settings that match it:
 *   NEXT_PRIVATE_OIDC_WELL_KNOWN=http://127.0.0.1:9400/.well-known/openid-configuration
 *   NEXT_PRIVATE_OIDC_CLIENT_ID=cyntrolx-sign-dev
 *   NEXT_PRIVATE_OIDC_CLIENT_SECRET=dev-secret
 *   NEXT_PRIVATE_OIDC_TENANT_CLAIM=tenant
 *   NEXT_PRIVATE_OIDC_TENANT_ROLE_CLAIM=tenant_role
 *
 * The sign-in page lists the users below; add more with OIDC_DEV_USERS (a JSON array of
 * objects with sub, email, name, tenant, tenant_name and tenant_role).
 */
import crypto from 'node:crypto';
import http from 'node:http';

const PORT = Number(process.env.OIDC_DEV_PORT || 9400);
const ISSUER = `http://127.0.0.1:${PORT}`;
const CLIENT_ID = process.env.OIDC_DEV_CLIENT_ID || 'cyntrolx-sign-dev';
const CLIENT_SECRET = process.env.OIDC_DEV_CLIENT_SECRET || 'dev-secret';

const USERS = [
  {
    sub: 'u-ada',
    email: 'ada@acme.example',
    name: 'Ada Lovelace',
    tenant: 'acme',
    tenant_name: 'Acme Ltd',
    tenant_role: 'admin',
  },
  {
    sub: 'u-alan',
    email: 'alan@acme.example',
    name: 'Alan Turing',
    tenant: 'acme',
    tenant_name: 'Acme Ltd',
    tenant_role: 'member',
  },
  {
    sub: 'u-grace',
    email: 'grace@globex.example',
    name: 'Grace Hopper',
    tenant: 'globex',
    tenant_name: 'Globex Corporation',
    tenant_role: 'admin',
  },
  { sub: 'u-nobody', email: 'nobody@example.org', name: 'No Tenant' },
  ...JSON.parse(process.env.OIDC_DEV_USERS || '[]'),
];

// code -> { user, redirectUri, codeChallenge }
const codes = new Map();

const base64url = (input) => Buffer.from(input).toString('base64url');

const signIdToken = (claims) => {
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64url(JSON.stringify(claims));
  const signature = crypto.createHmac('sha256', CLIENT_SECRET).update(`${header}.${payload}`).digest('base64url');

  return `${header}.${payload}.${signature}`;
};

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const send = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'cache-control': 'no-store', ...headers });
  res.end(body);
};

const json = (res, status, body) => send(res, status, JSON.stringify(body), { 'content-type': 'application/json' });

const readForm = async (req) => {
  let raw = '';

  for await (const chunk of req) {
    raw += chunk;
  }

  return new URLSearchParams(raw);
};

const discovery = {
  issuer: ISSUER,
  authorization_endpoint: `${ISSUER}/authorize`,
  token_endpoint: `${ISSUER}/token`,
  response_types_supported: ['code'],
  grant_types_supported: ['authorization_code'],
  subject_types_supported: ['public'],
  id_token_signing_alg_values_supported: ['HS256'],
  scopes_supported: ['openid', 'email', 'profile'],
  token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
  code_challenge_methods_supported: ['S256'],
  claims_supported: ['sub', 'email', 'email_verified', 'name', 'tenant', 'tenant_name', 'tenant_role'],
};

const renderSignIn = (params) => {
  const hidden = [...params.entries()]
    .map(([key, value]) => `<input type="hidden" name="${escapeHtml(key)}" value="${escapeHtml(value)}">`)
    .join('');

  const buttons = USERS.map(
    (user) =>
      `<button name="sub" value="${escapeHtml(user.sub)}">${escapeHtml(user.name)} <small>${escapeHtml(user.email)} · ${escapeHtml(user.tenant ?? 'no tenant')}${user.tenant_role ? ` · ${escapeHtml(user.tenant_role)}` : ''}</small></button>`,
  ).join('');

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Development identity provider</title>
<style>body{font:15px/1.6 system-ui,sans-serif;background:#100e19;color:#f1edf9;display:grid;place-items:center;min-height:100vh;margin:0}
main{width:min(440px,90vw)}h1{font-weight:500;font-size:22px}p{color:#b2a9c5}
button{display:block;width:100%;text-align:left;margin:8px 0;padding:12px 14px;border:1px solid #ffffff20;border-radius:7px;background:#191523;color:inherit;font:inherit;cursor:pointer}
button:hover{border-color:#713dff}small{display:block;color:#b2a9c5}</style></head>
<body><main><h1>Development identity provider</h1><p>Not for production. Choose who to sign in as.</p>
<form method="post" action="/authorize">${hidden}${buttons}</form></main></body></html>`;
};

const handleAuthorize = async (req, res, url) => {
  const params = req.method === 'POST' ? await readForm(req) : url.searchParams;

  if (params.get('client_id') !== CLIENT_ID) {
    return send(res, 400, 'unknown client_id');
  }

  if (params.get('code_challenge_method') !== 'S256' || !params.get('code_challenge')) {
    return send(res, 400, 'PKCE with S256 is required');
  }

  const sub = params.get('sub');

  if (!sub) {
    return send(res, 200, renderSignIn(params), { 'content-type': 'text/html; charset=utf-8' });
  }

  const user = USERS.find((candidate) => candidate.sub === sub);

  if (!user) {
    return send(res, 400, 'unknown user');
  }

  const code = crypto.randomBytes(24).toString('base64url');

  codes.set(code, {
    user,
    redirectUri: params.get('redirect_uri'),
    codeChallenge: params.get('code_challenge'),
    expiresAt: Date.now() + 60_000,
  });

  const redirect = new URL(params.get('redirect_uri'));

  redirect.searchParams.set('code', code);
  redirect.searchParams.set('state', params.get('state') ?? '');

  return send(res, 302, '', { location: redirect.toString() });
};

const readClientCredentials = (req, form) => {
  const header = req.headers.authorization ?? '';

  if (header.startsWith('Basic ')) {
    const [id, secret] = Buffer.from(header.slice(6), 'base64').toString().split(':').map(decodeURIComponent);

    return { id, secret };
  }

  return { id: form.get('client_id'), secret: form.get('client_secret') };
};

const handleToken = async (req, res) => {
  const form = await readForm(req);
  const client = readClientCredentials(req, form);

  if (client.id !== CLIENT_ID || client.secret !== CLIENT_SECRET) {
    return json(res, 401, { error: 'invalid_client' });
  }

  const grant = codes.get(form.get('code') ?? '');

  codes.delete(form.get('code') ?? '');

  if (!grant || grant.expiresAt < Date.now() || grant.redirectUri !== form.get('redirect_uri')) {
    return json(res, 400, { error: 'invalid_grant' });
  }

  const challenge = crypto
    .createHash('sha256')
    .update(form.get('code_verifier') ?? '')
    .digest('base64url');

  if (challenge !== grant.codeChallenge) {
    return json(res, 400, { error: 'invalid_grant', error_description: 'PKCE verification failed' });
  }

  const now = Math.floor(Date.now() / 1000);
  const { user } = grant;

  const claims = Object.fromEntries(
    Object.entries({
      iss: ISSUER,
      aud: CLIENT_ID,
      iat: now,
      exp: now + 300,
      sub: user.sub,
      email: user.email,
      email_verified: true,
      name: user.name,
      tenant: user.tenant,
      tenant_name: user.tenant_name,
      tenant_role: user.tenant_role,
    }).filter(([, value]) => value !== undefined),
  );

  return json(res, 200, {
    access_token: crypto.randomBytes(24).toString('base64url'),
    token_type: 'Bearer',
    expires_in: 3600,
    id_token: signIdToken(claims),
  });
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', ISSUER);

  Promise.resolve()
    .then(async () => {
      if (url.pathname === '/.well-known/openid-configuration') {
        return json(res, 200, discovery);
      }

      if (url.pathname === '/authorize') {
        return handleAuthorize(req, res, url);
      }

      if (url.pathname === '/token' && req.method === 'POST') {
        return handleToken(req, res);
      }

      return send(res, 404, 'not found');
    })
    .catch((err) => {
      console.error(err);
      send(res, 500, 'error');
    });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`dev OIDC provider: ${ISSUER}/.well-known/openid-configuration (client ${CLIENT_ID})`);
});
