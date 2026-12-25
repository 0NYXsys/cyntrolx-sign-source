# CyntrolX Sign

CyntrolX Sign is a rebranded, self-hosted fork of Documenso v2.22.0 (AGPL-3.0). This folder
documents what the fork changes and how to run it.

| Document | For |
| --- | --- |
| [self-hosting.md](self-hosting.md) | Build, container image, migrations, health check, response headers, environment reference, telemetry |
| [outbound-connections.md](outbound-connections.md) | Every connection the server and browser make; the upstream vendor paths that were removed |
| [image-findings.md](image-findings.md) | Container scan findings and the decision on each (zod 4, npm, OpenSSL, ...) |
| [identity-oidc.md](identity-oidc.md) | OIDC as the only sign-in, what the identity provider must send, tenant provisioning |
| [access-control.md](access-control.md) | Only platform administrators author and send; everyone else is a recipient. Claim sync, enforcement points, route classification |
| [signing.md](signing.md) | Signing certificate (.p12 from a base64 secret), staging certificate, RFC 3161 timestamps, what a signature is |
| [console-integration.md](console-integration.md) | API v2 calls and webhooks the CyntrolX console uses |
| [enterprise-features.md](enterprise-features.md) | `packages/ee` licence boundary and how every enterprise feature stays off |
| [../../deploy/aws/README.md](../../deploy/aws/README.md) | CloudFormation stack for AWS (Fargate, ALB, RDS, S3, Secrets Manager) |

Licence and attribution: [LICENSE](../../LICENSE) (AGPL-3.0), [NOTICE](../../NOTICE),
[CHANGES.md](../../CHANGES.md). Every running instance links to its source from the footer
and the signing page (`NEXT_PUBLIC_SOURCE_URL`).

## How the rebrand is built (and how to keep upstream merges cheap)

The rule: change values, not structure. Upstream file layout, component names, package names
(`@documenso/*`), env variable names, CSS class names (`text-documenso-700`) and database
identifiers stay as they are, so most upstream changes merge without touching the rebrand.

| Layer | Where | How |
| --- | --- | --- |
| Colours, radius, dark default | `packages/ui/styles/cyntrolx-theme.css`, imported by `apps/remix/app/app.css` after upstream `theme.css` | Overrides the shadcn tokens (`--primary`, `--background`, ...). Upstream `theme.css` is untouched. |
| Palette and fonts in Tailwind | `packages/tailwind-config/index.cjs` | The `documenso` colour key is kept and given the violet scale; `mint` added; `text-primary` resolves to a contrast-safe violet per theme. |
| E-mail colours and radii | `packages/lib/constants/theme.ts` (`DEFAULT_BRAND_COLORS`), `packages/email/render.tsx` | E-mails cannot use CSS variables, so the light tokens are mirrored as hex. |
| Logos, favicons, OG images, tinted illustrations | `scripts/cyntrolx/generate-brand-assets.mjs` | Regenerates every asset from the tokens and General Sans; text is outlined. |
| Product name in strings and catalogues | `scripts/cyntrolx/rebrand.mjs` | Rewrites "Documenso" in user-visible strings (source and all `.po` files, including compounds such as "Documenso-Konto"). Leaves comments, identifiers, header names and URLs alone. Idempotent. |
| Leftover check | `scripts/cyntrolx/check-branding.mjs` | Fails if the upstream name is left in a catalogue, in `apps/remix/public` or in any string token of the built app. |
| Vendor check | `scripts/cyntrolx/check-outbound.mjs` | Fails if the built app names a removed vendor service again (licence server, PostHog, Plain); see outbound-connections.md. |
| Licence notice | `/articles/open-source` | The only page that names the upstream project; required by AGPL-3.0 sections 5 and 13. |

Functional changes to core are listed in [CHANGES.md](../../CHANGES.md) and kept small and
separate: tenant provisioning (`packages/lib/server-only/oidc-tenant/`), a passkey sign-in
switch, opt-in telemetry, the source link and the two notice pages.

### Merging an upstream release

```sh
git fetch upstream --tags
git switch cyntrolx
git merge vX.Y.Z
# Catalogues: take upstream's, then re-apply the rebrand and re-extract.
git checkout --theirs packages/lib/translations
node scripts/cyntrolx/rebrand.mjs
npm run translate:extract
# Only when upstream changed a logo, favicon or illustration:
UPSTREAM_REF=vX.Y.Z node scripts/cyntrolx/generate-brand-assets.mjs
npm run build -- --filter=@documenso/remix...
node scripts/cyntrolx/check-branding.mjs
node scripts/cyntrolx/check-outbound.mjs
npm run lint && npm run typecheck -w @documenso/remix && npm run test -w @documenso/lib
```

New upstream strings that name the product are caught by `check-branding.mjs`; fix them by
re-running `rebrand.mjs`, or in the source when the name is part of a URL or sentence the
script deliberately skips.

Note: the upstream v2.22.0 catalogues were not in sync with the source (the build runs
`lingui extract` itself). The committed catalogues here are extracted, so they also contain
about 140 upstream strings that have no translation yet and render in English.
