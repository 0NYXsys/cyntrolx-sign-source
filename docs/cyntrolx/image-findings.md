# Container image findings

Decisions on the ECR (Amazon Inspector) findings for the Sign image, so the next scan can be
read against them. Earlier decisions are in the body of commit e0ccd8463.

## Scan of `cyntrolx-sign:633dd1287cbb-20261114180949`

| Severity | Finding | Decision |
| --- | --- | --- |
| HIGH | zod 3.25.76, GHSA-mrhx-c7xc-m3w5 (fixed in 4.6.6) | Not fixed: zod 4 is a migration, not a bump (below). The input guard bounds the exposure. |
| MEDIUM | @hono/node-server 1.19.19, CVE-2026-118663 (serveStatic double decode, fixed in 2.1.3) | Fixed: 2.1.6, everywhere in the tree (root `overrides`). |
| MEDIUM | ts-deepmerge 6.2.1, CVE-2026-12644 (fixed in 8.0.0) | Fixed: 8.0.0 (root `overrides`), with a one-line patch to @anatine/zod-openapi. |
| MEDIUM | minimatch 10.2.5 and glob 13.0.6 in the npm CLI (`/usr/local/lib/node_modules/npm`) | Fixed: npm, npx, corepack and yarn are removed from the runtime stage. |
| MEDIUM | minimatch 9.0.9 under `node_modules/@hono/vite-dev-server` | Fixed: the package is stripped from the runtime stage. |
| LOW | express 4.22.3, GHSA-pj86-cfqh-vqx6 | Not changed: the advisory was withdrawn (rejected, not a vulnerability). express comes with `@react-router/serve`, which the server does not use (`build/server/main.js` serves through Hono). |
| UNTRIAGED x5 | OpenSSL 3.5.9 bundled in Node 24 (fixed in 3.5.10) | Not fixable yet: no Node 24 release bundles 3.5.10 (the latest, 24.22.3 of 2026-11-10, has 3.5.9 per nodejs.org/dist/index.json). The image stays on `node:24-alpine3.23`; rebuild when a Node 24 release with 3.5.10 is out. |

### @hono/node-server 2.x

2.0 dropped Node 18 and the `@hono/node-server/vercel` adapter; the release notes state that
the public API is otherwise unchanged. Sign uses `serve()` and `serveStatic({ root,
rewriteRequestPath, onFound })` (`apps/remix/server/main.js`) and `serveStatic` for the
bull-board assets (`packages/lib/jobs/client/bullmq.ts`); both are unchanged. Behaviour changes
in 2.x that reach Sign: `serveStatic` serves only GET and HEAD (2.1.5) and a raw backslash in the
request path is a 400 (2.1.6). `@hono/vite-dev-server` (dev server only) declares `^1.12.0`; it
gets 2.1.6 through the override and uses only `getRequestListener`, whose signature is the same.

2.1.6 is the newest release allowed by the npm `min-release-age = 7` policy on the build
machine. 2.1.7 (GHSA-fj57-4f93-cfw6, a bypass only with `allowPercentInPath: true`, which Sign
does not set) and 2.1.8 (streaming fixes) are newer; take them once they are a week old.

### ts-deepmerge 8

ts-deepmerge 7 and later have only a named `merge` export. @anatine/zod-openapi 1.14.2 (from
`@ts-rest/open-api`, which builds the API v1 OpenAPI document) calls `require("ts-deepmerge").default`,
so `patches/@anatine+zod-openapi+1.14.2.patch` maps `default` to `merge`; `patch-package` applies
it on every `npm ci`, including the runtime stage. `GET /api/v1/openapi.json` and
`GET /api/v2/openapi.json` were byte-identical before and after (SHA-256 `0fe1faf2...4776` and
`b1c06e3c...39ad` on a local build).

### npm out of the runtime image

`docker/start.sh` and the ECS migrate task run the Prisma CLI with node:

```sh
# from /app/apps/remix
node ../../node_modules/prisma/build/index.js migrate deploy --schema ../../packages/prisma/schema.prisma
```

The runtime stage generates the Prisma client the same way, then removes
`/usr/local/lib/node_modules/{npm,corepack}`, `/usr/local/bin/{npm,npx,corepack,yarn,yarnpkg}`
and `/opt/yarn-v*`. The base stage keeps the npm 11.21.2 upgrade for the build stages.

## zod 4: not in this round

Sign imports zod in 489 files with about 3,600 `z.*` calls, including 161 `z.nativeEnum`, 37
reads of `ZodError.errors`, 9 `errorMap`s and 17 `z.preprocess` (all changed or removed in
zod 4). The blockers are the libraries that read zod 3 internals and declare zod 3 peers:

| Library (installed) | Used for | zod peer | zod 4 path |
| --- | --- | --- | --- |
| `@ts-rest/core`, `@ts-rest/open-api`, `@ts-rest/serverless` 3.52.1 | API v1 (deprecated) and its OpenAPI document | `^3.22.3` | none: 3.52.1 is the latest release |
| `@anatine/zod-openapi` 1.14.2 | API v1 OpenAPI schemas (via ts-rest) | `^3.20.0` | none |
| `trpc-to-openapi` 2.1.5 with `zod-openapi` 4.2.4 | API v2 routes and `/api/v2/openapi.json` | `^3.23.8`, `^3.21.4` | trpc-to-openapi 3.x, zod-openapi 6.x: new majors, and the v2 OpenAPI document must be re-verified |
| `@hookform/resolvers` 3.10 | every form | (none declared) | 5.x or later |
| `zod-form-data` 2.0.8 | multipart API v2 inputs | `>= 3.11.0` | 3.x |

`zod-prisma-types` (build-time generator), `ai` and `@ai-sdk/google-vertex` already accept
zod 4. API v1 has no zod 4 path at all short of replacing ts-rest, so the move needs that,
three new majors and the schema changes above. That is a project of its own.

Why the risk is bounded meanwhile: the advisory is zod 3 doing work and allocating one issue per
invalid element. Since 633dd1287 every `/api/*` JSON or URL-encoded body, the tRPC query input
and the JSON parts of multipart uploads pass the input guard before zod sees them (depth 32,
1,000 items per array, 1,000 keys per object, 10,000 values per input, 64 KiB per string with
named exceptions), and validation errors are cut to 10 issues before anything logs or returns
them. Measured on that build with the heap capped at 1 GiB: the largest inputs the guard accepts
peak at +74 MB heap with 50 requests in parallel.
