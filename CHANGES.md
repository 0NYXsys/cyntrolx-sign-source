# Changes made in CyntrolX Sign

CyntrolX Sign is a modified version of [Documenso](https://github.com/documenso/documenso).
This file states, as required by section 5(a) of the AGPL-3.0, that the work has been
modified and when. The authoritative, line-level record is the git history of the
`cyntrolx` branch (`git log v2.22.0..cyntrolx`).

| Date       | Base            | Change |
| ---------- | --------------- | ------ |
| 2026-11-14 | upstream v2.22.0 | Fork created. Rebranded to CyntrolX Sign: name in UI strings, e-mails and all locale catalogues; logos, icons, Open Graph images; colours, radius and typography through theme tokens; dark theme by default. |
| 2026-11-14 | upstream v2.22.0 | Added an env-driven "Source" link (`NEXT_PUBLIC_SOURCE_URL`) to the application footer and the recipient signing pages, an open-source notice page and an "About signatures" page. |
| 2026-11-14 | upstream v2.22.0 | Added tenant provisioning on OIDC sign-in (`NEXT_PRIVATE_OIDC_TENANT_*`, table `OidcTenant`) and a switch to disable passkey sign-in (`NEXT_PUBLIC_DISABLE_PASSKEY_SIGNIN`). With OIDC as the only method, `/signup` redirects to `/signin`. |
| 2026-11-14 | upstream v2.22.0 | Telemetry made opt-in (`CYNTROLX_SIGN_ENABLE_TELEMETRY`); default signing reason changed to "Signed with CyntrolX Sign"; default support address changed. |
| 2026-11-14 | upstream v2.22.0 | Removed every upstream vendor connection: the licence server client (status now derived locally; licensed features always denied), PostHog product analytics in the browser and server and the `/ingest` proxy, Plain support tickets; Stripe requests are refused. Added `Referrer-Policy`, `Permissions-Policy` and `Cross-Origin-Opener-Policy` to every page. The container runs without npm. |
| 2026-11-14 | upstream v2.22.0 | Added self-hosting material: container entrypoint changes, `deploy/aws/` CloudFormation template, `docs/cyntrolx/`, scripts in `scripts/cyntrolx/` (rebrand, brand assets, branding check, development OIDC provider). |
| 2026-11-14 | upstream v2.22.0 | Access control: the instance role follows the console's `cx_platform_admin` claim at every OIDC sign-in; only administrators author and send (tRPC allow-list, API and presign tokens, upload, AI routes, signed-in pages), everyone else gets a recipient-only inbox (`docs/cyntrolx/access-control.md`, switch `CYNTROLX_SIGN_ADMIN_ONLY_AUTHORING`). |
| 2026-12-23 | upstream v2.22.0 | Dependency security updates: react-router and `@react-router/*` 7.18.4, papaparse 5.7.1, an npm override for effect 3.22 (Prisma config), and lockfile updates of cross-spawn, engine.io, socket.io-adapter, ws, protobufjs, fast-xml-parser, hono, minimatch and vite. |

No file under `packages/ee` has been modified.
