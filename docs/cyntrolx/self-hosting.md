# Self-hosting CyntrolX Sign

One Node 24 process serves the web app, the API (`/api/v1`, `/api/v2`), webhooks and the
in-process background jobs on port 3000. It needs PostgreSQL, an SMTP relay, document
storage (S3 or the database) and a signing certificate. AWS deployment:
[deploy/aws/README.md](../../deploy/aws/README.md).

## Build

Requires Node.js 24 (`engines` in package.json). Node 26 fails in `prisma generate`
(`zod-prisma-types` calls a removed `fs` option).

Container image (upstream's production Dockerfile; what Sign changes in it, and why, is in
[image-findings.md](image-findings.md)):

```sh
docker build -f docker/Dockerfile --platform linux/amd64 -t cyntrolx-sign:<version> .
```

Without Docker:

```sh
npm ci
npm run build -- --filter=@documenso/remix...     # prisma generate, lingui extract+compile, vite, rollup
cd apps/remix && NODE_ENV=production node build/server/main.js
```

The build output is `apps/remix/build`. Brand check after any build:
`node scripts/cyntrolx/check-branding.mjs`.

## Start, migrations, health

The image entrypoint is `docker/start.sh`. It:

1. builds `NEXT_PRIVATE_DATABASE_URL` from `CYNTROLX_SIGN_DB_*` when the URL itself is not set
   (so no URL containing the password is stored anywhere);
2. reports which signing certificate source it found;
3. runs migrations with the Prisma CLI (the image has no npm or npx):
   `node ../../node_modules/prisma/build/index.js migrate deploy --schema ../../packages/prisma/schema.prisma`;
4. `exec`s the server.

A separate migrate task runs the same command from `/app/apps/remix`. By hand, from the
repository root:

```sh
CHECKPOINT_DISABLE=1 NEXT_PRIVATE_DATABASE_URL=... NEXT_PRIVATE_DIRECT_DATABASE_URL=... \
  node node_modules/prisma/build/index.js migrate deploy --schema packages/prisma/schema.prisma
```

`CHECKPOINT_DISABLE=1` (set in the image) stops the Prisma CLI from reporting to
`checkpoint.prisma.io`.

Migrations are forward-only; take a database snapshot before upgrading. This fork adds one
migration, `20261114000000_cyntrolx_oidc_tenant` (table `OidcTenant`).

| Path | Use |
| --- | --- |
| `GET /api/health` | Load balancer check. 200 with `{"status":"ok"}`, or `"warning"` when the database is fine but the signing certificate is missing; 500 when the database is unreachable. |
| `GET /api/certificate-status` | Whether the signing certificate loads. |
| `GET /api/v2/openapi.json` | API v2 OpenAPI document (title "CyntrolX Sign v2 API"). |

## Environment reference

Upstream variables are documented in [.env.example](../../.env.example); the CyntrolX Sign
ones are at its end. `NEXT_PUBLIC_*` variables are read at runtime (injected into the page),
not baked into the build.

Required:

| Variable | Notes |
| --- | --- |
| `NEXT_PUBLIC_WEBAPP_URL` | Public origin, e.g. `https://sign.cyntrolx.com`. Used in links, e-mails, the OIDC redirect URI and the signature location. |
| `NEXT_PRIVATE_INTERNAL_WEBAPP_URL` | How the process reaches itself (background jobs, fonts): `http://localhost:3000`. |
| `NEXT_PRIVATE_DATABASE_URL` (or `CYNTROLX_SIGN_DB_HOST`, `_PORT`, `_NAME`, `_USER`, `_PASSWORD`, `_SSLMODE`) | PostgreSQL; checked with 16 (same major as the AWS template). |
| `NEXTAUTH_SECRET` | Session signing secret. Random, 32+ characters. |
| `NEXT_PRIVATE_ENCRYPTION_KEY`, `NEXT_PRIVATE_ENCRYPTION_SECONDARY_KEY` | Random, 32+ characters each. Encrypt data at rest in the database; losing them makes that data unreadable. Never rotate by replacing. |
| `NEXT_PRIVATE_SMTP_TRANSPORT=smtp-auth`, `NEXT_PRIVATE_SMTP_HOST`, `_PORT`, `_USERNAME`, `_PASSWORD`, `NEXT_PRIVATE_SMTP_FROM_ADDRESS`, `NEXT_PRIVATE_SMTP_FROM_NAME` | SES SMTP: `email-smtp.eu-central-1.amazonaws.com:587` (STARTTLS). From name default "CyntrolX Sign". |
| Signing certificate | `NEXT_PRIVATE_SIGNING_LOCAL_FILE_CONTENTS` + `NEXT_PRIVATE_SIGNING_PASSPHRASE`; see [signing.md](signing.md). |
| OIDC | `NEXT_PRIVATE_OIDC_*` and the sign-in flags; see [identity-oidc.md](identity-oidc.md). |

Storage: `NEXT_PUBLIC_UPLOAD_TRANSPORT=s3`, `NEXT_PRIVATE_UPLOAD_BUCKET`,
`NEXT_PRIVATE_UPLOAD_REGION`. Leave `NEXT_PRIVATE_UPLOAD_ACCESS_KEY_ID`/`_SECRET_ACCESS_KEY`
unset to use the task role. Browser and API v2 uploads go through the app server, which
normalises each PDF and writes it to the bucket; files are also served back through the app.
Only API v1 document and template creation and the deprecated v2 `document/create/beta` and
`template/create/beta` routes hand the client a presigned upload URL instead; the bucket
needs a CORS rule for the app origin only if a browser uses those URLs. (`database` storage
also works, for small installs.)

Request size limits: every `/api/*` request body is capped before anything reads it, and a
larger body gets HTTP 413. The default is 1 MiB. Upload routes take one maximum-size file
(`NEXT_PUBLIC_DOCUMENT_SIZE_UPLOAD_LIMIT` MiB, default 50) plus 1 MiB 64 KiB per request, the
bulk send CSV routes 5 MiB. The table is in `packages/lib/server-only/body-limit/body-limits.ts`.
A proxy in front of the app needs to allow at least the upload limit.

CyntrolX Sign additions:

| Variable | Default | Effect |
| --- | --- | --- |
| `NEXT_PUBLIC_SOURCE_URL` | unset | Target of the "Source" link in the footer and on the signing page (AGPL-3.0 section 13). Unset: `https://github.com/0NYXsys/cyntrolx-sign-source`. Set it when the deployed build differs from that repository. |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | `contact@cyntrolx.com` | Support address in the app. |
| `NEXT_PUBLIC_DOCS_URL` | unset | Base of help links; unset falls back to the support address. |
| `NEXT_PRIVATE_EMAIL_FOOTER_ADDRESS` | unset | Postal address under e-mails. |
| `NEXT_PRIVATE_SIGNING_REASON` | `Signed with CyntrolX Sign` | Reason in the PDF seal. |
| `NEXT_PUBLIC_DISABLE_PASSKEY_SIGNIN` | unset | `true` removes passkey sign-in. |
| `NEXT_PRIVATE_OIDC_TENANT_CLAIM`, `_TENANT_NAME_CLAIM`, `_TENANT_ROLE_CLAIM`, `_TENANT_REQUIRED` | off | Tenant provisioning; see identity-oidc.md. |
| `CYNTROLX_SIGN_ENABLE_TELEMETRY` | unset | Telemetry stays off unless `true` and a key and host are given. |

Theme: the app is dark by default (`apps/remix/app/root.tsx`). Choosing light or dark (command
menu, Ctrl/Cmd+K, or the mobile menu) is stored in a cookie and wins. "System" clears that
cookie, so it falls back to the dark default rather than following the operating system.

## Response headers

`apps/remix/server/security-headers.ts` sets these on every page (not on `/api/*`, `/assets/*`,
`/__manifest`, favicons):

| Path class | `frame-ancestors` (CSP) | `Cross-Origin-Opener-Policy` | Also |
| --- | --- | --- | --- |
| Default (sign-in, dashboard, settings, admin, ...) | `'self'` | `same-origin-allow-popups` | |
| `/embed/*` | `*` | `unsafe-none` | `X-Content-Type-Options: nosniff` |
| `/embed/auth/*` (popup sign-in) | `'none'` | `unsafe-none` | `X-Content-Type-Options: nosniff` |
| `/sign/:token`, `/d/:token` | `*` | `unsafe-none` | |

All of them: `Referrer-Policy: strict-origin-when-cross-origin` and
`Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`. The CSP otherwise has
a per-request nonce for scripts and styles.

COOP stays `unsafe-none` wherever a customer's page frames or opens Sign: the embed popup
sign-in swaps its nonce with the embed through `window.opener`, and any other COOP value would
cut that link (and the customer's handle on a window they opened). COOP has no effect inside an
iframe, so embeds lose nothing.

The load balancer adds `Strict-Transport-Security` and `X-Content-Type-Options: nosniff` to every
response; the app does not send HSTS. Static files are served with their real types
(`text/javascript` for `.js` and the PDF.js worker `.mjs`, `text/css`, `font/woff2`, `font/ttf`,
`application/manifest+json`), API responses as `application/json` and document downloads as
`application/pdf`, so `nosniff` blocks nothing.

## Telemetry, licence check and outbound connections

Sign contacts no upstream or vendor service: no licence server, no product analytics, no
support desk, no Stripe. Every connection the server and the browser can make, and what was
removed, is listed in [outbound-connections.md](outbound-connections.md).

Self-hoster telemetry (PostHog, upstream `TelemetryClient`) stays off unless
`CYNTROLX_SIGN_ENABLE_TELEMETRY=true` and `NEXT_PRIVATE_TELEMETRY_KEY` and
`NEXT_PRIVATE_TELEMETRY_HOST` are set at runtime; the image no longer takes them as build
arguments. `DOCUMENSO_DISABLE_TELEMETRY=true` still works.

## Background jobs

`NEXT_PRIVATE_JOBS_PROVIDER=local` (default) runs jobs inside the web process, triggered over
HTTP to `NEXT_PRIVATE_INTERNAL_WEBAPP_URL` and recorded in the database. Sealing a document
is a job, so a task must be running for documents to complete. Upstream also offers `bullmq`
(Redis) and `inngest`; neither is needed for one Fargate service.
