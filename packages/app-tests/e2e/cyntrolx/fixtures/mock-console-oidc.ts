import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';

import { SignJWT } from 'jose';

/**
 * A stand-in for the CyntrolX console's OpenID provider, for e2e tests only.
 * It implements discovery, the authorization-code flow with PKCE and
 * client_secret_basic, and signs the ID token. There is no login page: the
 * test decides who "is signed in at the console" with `setIdentity`, and the
 * authorize endpoint redirects straight back to Sign with a code.
 */
export type ConsoleIdentity = {
  sub: string;
  email: string;
  name: string;
  tenant: string;
  tenant_name?: string;
  /** Omit to test a console that does not send the claim (counts as false). */
  cx_platform_admin?: unknown;
  tenant_role?: string;
  roles?: string[];
};

type MockConsoleOidcOptions = {
  port: number;
  clientId: string;
  clientSecret: string;
};

type PendingCode = {
  identity: ConsoleIdentity;
  redirectUri: string;
  codeChallenge: string;
};

const base64Url = (buffer: Buffer) => buffer.toString('base64url');

export const startMockConsoleOidc = async ({ port, clientId, clientSecret }: MockConsoleOidcOptions) => {
  const issuer = `http://127.0.0.1:${port}`;
  const signingKey = new TextEncoder().encode(randomBytes(32).toString('hex'));
  const codes = new Map<string, PendingCode>();

  let identity: ConsoleIdentity | null = null;

  const readBody = async (req: AsyncIterable<Buffer>) => {
    const chunks: Buffer[] = [];

    for await (const chunk of req) {
      chunks.push(chunk);
    }

    return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
  };

  const isClientAuthenticated = (authorization: string | undefined, form: URLSearchParams) => {
    if (authorization?.startsWith('Basic ')) {
      const [id, secret] = Buffer.from(authorization.slice(6), 'base64')
        .toString('utf8')
        .split(':')
        .map((part) => decodeURIComponent(part));

      return id === clientId && secret === clientSecret;
    }

    return form.get('client_id') === clientId && form.get('client_secret') === clientSecret;
  };

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', issuer);

    const json = (status: number, body: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };

    void (async () => {
      if (url.pathname === '/.well-known/openid-configuration') {
        return json(200, {
          issuer,
          authorization_endpoint: `${issuer}/authorize`,
          token_endpoint: `${issuer}/token`,
          response_types_supported: ['code'],
          subject_types_supported: ['public'],
          id_token_signing_alg_values_supported: ['HS256'],
          scopes_supported: ['openid', 'email', 'profile'],
          token_endpoint_auth_methods_supported: ['client_secret_basic'],
          code_challenge_methods_supported: ['S256'],
          claims_supported: ['sub', 'email', 'email_verified', 'name', 'tenant', 'tenant_name', 'cx_platform_admin'],
        });
      }

      if (url.pathname === '/authorize' && req.method === 'GET') {
        const redirectUri = url.searchParams.get('redirect_uri');
        const codeChallenge = url.searchParams.get('code_challenge');

        if (url.searchParams.get('client_id') !== clientId || !redirectUri || !codeChallenge) {
          return json(400, { error: 'invalid_request' });
        }

        if (!identity) {
          return json(400, { error: 'login_required' });
        }

        const code = base64Url(randomBytes(24));

        codes.set(code, { identity: { ...identity }, redirectUri, codeChallenge });

        const target = new URL(redirectUri);
        target.searchParams.set('code', code);
        target.searchParams.set('state', url.searchParams.get('state') ?? '');

        res.writeHead(302, { Location: target.toString() });

        return res.end();
      }

      if (url.pathname === '/token' && req.method === 'POST') {
        const form = await readBody(req);

        if (!isClientAuthenticated(req.headers.authorization, form)) {
          return json(401, { error: 'invalid_client' });
        }

        const pending = codes.get(form.get('code') ?? '');
        codes.delete(form.get('code') ?? '');

        const verifier = form.get('code_verifier') ?? '';
        const challenge = base64Url(createHash('sha256').update(verifier).digest());

        if (!pending || pending.redirectUri !== form.get('redirect_uri') || pending.codeChallenge !== challenge) {
          return json(400, { error: 'invalid_grant' });
        }

        const { identity: user } = pending;

        const idToken = await new SignJWT({
          email: user.email,
          email_verified: true,
          name: user.name,
          tenant: user.tenant,
          tenant_name: user.tenant_name ?? user.tenant,
          ...(user.cx_platform_admin !== undefined && { cx_platform_admin: user.cx_platform_admin }),
          ...(user.tenant_role !== undefined && { tenant_role: user.tenant_role }),
          ...(user.roles !== undefined && { roles: user.roles }),
        })
          .setProtectedHeader({ alg: 'HS256' })
          .setIssuer(issuer)
          .setAudience(clientId)
          .setSubject(user.sub)
          .setIssuedAt()
          .setExpirationTime('5m')
          .sign(signingKey);

        return json(200, {
          access_token: base64Url(randomBytes(24)),
          token_type: 'Bearer',
          expires_in: 300,
          id_token: idToken,
        });
      }

      return json(404, { error: 'not_found' });
    })().catch(() => json(500, { error: 'server_error' }));
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });

  return {
    setIdentity: (next: ConsoleIdentity) => {
      identity = next;
    },
    close: async () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
};
