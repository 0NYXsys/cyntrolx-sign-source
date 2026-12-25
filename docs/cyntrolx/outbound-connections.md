# Outbound connections

CyntrolX Sign contacts no upstream or vendor service. Every connection the server or the
browser makes goes to the operator's own infrastructure or to a service the operator
configured. Setting an upstream variable by mistake (`NEXT_PRIVATE_DOCUMENSO_LICENSE_KEY`,
`NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PRIVATE_PLAIN_API_KEY`, `NEXT_PRIVATE_STRIPE_API_KEY`)
re-enables nothing.

## Server

Always:

| Destination | When | Port |
| --- | --- | --- |
| PostgreSQL | always | 5432 |
| Itself, at `NEXT_PRIVATE_INTERNAL_WEBAPP_URL` | background jobs (`local` provider), fonts for PDF rendering | 3000 |
| Itself, at `NEXT_PUBLIC_WEBAPP_URL` (through the load balancer) | fonts for the share-link Open Graph image | 443 |

Configured by the operator:

| Destination | Variable | When |
| --- | --- | --- |
| SMTP relay (SES SMTP on AWS) | `NEXT_PRIVATE_SMTP_*` | e-mails |
| S3 bucket and the ECS credential endpoint | `NEXT_PUBLIC_UPLOAD_TRANSPORT=s3`, `NEXT_PRIVATE_UPLOAD_*` | document storage |
| OIDC provider: discovery document, token and JWKS endpoints | `NEXT_PRIVATE_OIDC_*` | each sign-in |
| RFC 3161 timestamp authorities, plus OCSP, CRL and AIA URLs in the TSA and signing chains | `NEXT_PRIVATE_SIGNING_TIMESTAMP_AUTHORITY` | each seal |
| AIA URLs in the signing certificate | signing certificate | first seal, only when the chain is incomplete |
| Webhook URLs registered by users | per team | on events; private and loopback addresses are blocked unless listed in `NEXT_PRIVATE_WEBHOOK_SSRF_BYPASS_HOSTS` |
| Gotenberg | `NEXT_PRIVATE_DOCUMENT_CONVERSION_URL` | DOCX upload |
| Google Vertex AI | `GOOGLE_VERTEX_PROJECT_ID` and `GOOGLE_VERTEX_API_KEY` | AI field and recipient detection |
| Cloudflare Turnstile | `NEXT_PRIVATE_TURNSTILE_SECRET_KEY` | sign-up and sign-in |
| Resend or MailChannels | `NEXT_PRIVATE_SMTP_TRANSPORT` | e-mails, instead of SMTP |
| Google or Microsoft sign-in | `NEXT_PRIVATE_GOOGLE_*`, `NEXT_PRIVATE_MICROSOFT_*` | each sign-in |
| Redis, Inngest | `NEXT_PRIVATE_JOBS_PROVIDER=bullmq` or `inngest` | background jobs |
| Google Cloud KMS | `NEXT_PRIVATE_SIGNING_TRANSPORT=gcloud-hsm` | each seal |
| PostHog host chosen by the operator | `CYNTROLX_SIGN_ENABLE_TELEMETRY=true` and `NEXT_PRIVATE_TELEMETRY_KEY` and `NEXT_PRIVATE_TELEMETRY_HOST` | start-up and hourly; the image can no longer carry a key or host from build arguments |

The migration step (`start.sh` and the migrate task) runs the Prisma CLI with
`CHECKPOINT_DISABLE=1` (set in the image), so it does not report to `checkpoint.prisma.io`.

## Browser

Everything comes from the app origin: scripts, styles, the PDF.js worker, fonts (General
Sans, Inter, Caveat, Noto are self-hosted) and images. The exceptions are presigned S3 URLs
(only for API v1 document creation and the deprecated v2 `create/beta` routes), the
Turnstile widget from `challenges.cloudflare.com` when a Turnstile site key is configured,
and CyntrolX Analytics, the operator's own first-party analytics, when
`NEXT_PRIVATE_CX_ANALYTICS_ORIGIN` and `NEXT_PRIVATE_CX_ANALYTICS_SITE_KEY` are set: every page
except `/embed/*` and `/__htmltopdf/*` loads `<origin>/a.js` (with the request's CSP nonce) and
posts batches to `<origin>/api/event` (text/plain, no cookies). For a signed-in user the tag
carries a ten-minute identity token (`sign-<user id>`, role) signed with
`NEXT_PRIVATE_CX_ANALYTICS_IDENT_KEY`; the server itself makes no request to the collector.
Code: `apps/remix/app/utils/cx-analytics.server.ts`, `apps/remix/app/root.tsx`.

Links that open other sites only when a user clicks them: "share on X" after signing
(twitter.com intent), Stripe dashboard links in the admin area (billing is off, the links
are shown only for organisations that have a Stripe customer), and the Documenso Cloud
terms, privacy and enterprise links, which render only with `NEXT_PUBLIC_IS_DOCUMENSO_CLOUD=true`
or billing on.

## Removed or disabled

| Upstream path | What it did | Now |
| --- | --- | --- |
| Licence client (`packages/lib/server-only/license/license-client.ts`) | Posted the licence key to `license.documenso.com` (or `INTERNAL_OVERRIDE_LICENSE_SERVER_URL`) on every start and every admin "resync", and cached the answer in `.documenso-license.json` | No network code. The status is derived from the database: `NOT_FOUND`, or `UNAUTHORIZED` when billing or an enterprise claim flag is in use. One log line per start: `[License] No licence server contacted; status derived locally: NOT_FOUND`. The admin card shows "No License Configured" and its resync button re-derives the status. |
| `assertLicensedFor` | Let a licensed feature through when `NEXT_PRIVATE_DOCUMENSO_LICENSE_KEY` was set but no claim could be verified | Denies every licensed feature, whatever the variable says. |
| `/ingest/*` route | Open reverse proxy to `eu.i.posthog.com`: any visitor could make the server send requests to PostHog, forwarding their cookies | Removed; `/ingest/*` is a 404 page. |
| Browser analytics (`entry.client.tsx`, `useAnalytics`) | Loaded `posthog-js` and sent page views, events and exceptions when `NEXT_PUBLIC_POSTHOG_KEY` was set | `posthog-js` removed; `useAnalytics()` keeps its shape and does nothing. |
| Server analytics (`captureServerEvent`) | Sent events to `https://eu.i.posthog.com` when `NEXT_PUBLIC_POSTHOG_KEY` was set | Does nothing; the call sites stay so upstream merges stay small. |
| Support tickets (`profile.submitSupportTicket`) | Sent the ticket with the user's name and e-mail to Plain (`core-api.uk.plain.com`), even without `NEXT_PRIVATE_PLAIN_API_KEY`, for any signed-in user calling the route | Returns `NOT_SETUP`; the Plain SDK is removed. Support is by e-mail. |
| Stripe client (`packages/lib/server-only/stripe`) | Called `api.stripe.com` from admin actions that are not gated by the billing flag, with or without an API key | Every request fails inside the client; nothing leaves the server. |
| Telemetry build arguments (`docker/Dockerfile`, `docker/build*.sh`) | Baked `NEXT_PRIVATE_TELEMETRY_KEY`/`_HOST` from the build environment into the image | Removed; telemetry stays opt-in at runtime only. |
| Prisma CLI checkpoint | `prisma migrate deploy` and `prisma generate` reported to `checkpoint.prisma.io` | `CHECKPOINT_DISABLE=1` in the image. Run by hand, set it yourself. |
| npm in the runtime image | `npx prisma` and npm's update notifier could contact the npm registry at start | npm, npx, corepack and yarn are removed from the runtime image. |

Not found anywhere in the server or browser code: version or update checks, GitHub API calls,
feature-flag fetches, Google Fonts or other CDNs, Crisp, Intercom, Sentry, or OpenTelemetry
exporters (`@opentelemetry/instrumentation-http` comes with `inngest` and is loaded only by
`inngest/experimental`, which Sign does not use).

## Keeping it that way

- `node scripts/cyntrolx/check-outbound.mjs` (after a build) fails when a string in the built
  server or browser bundle names the licence server, PostHog Cloud, `posthog-js`, the
  `/ingest` route or Plain. Run it after every upstream merge.
- `scripts/cyntrolx/check-branding.mjs` no longer allows the licence server URL.
- Tests: `packages/lib/server-only/license/assert-licensed-for.test.ts`;
  `packages/app-tests/e2e/api/security-headers.spec.ts` (`/ingest` is a 404);
  `packages/app-tests/e2e/cyntrolx/licence-offline.spec.ts` (admin licence card and resync).
