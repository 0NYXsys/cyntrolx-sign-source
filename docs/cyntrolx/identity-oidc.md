# Sign-in: one external OIDC provider

Workspace users (people who send documents) sign in only through the instance-wide OpenID
Connect provider. Recipients never sign in: they open the signing link e-mailed to them (a
per-recipient token), optionally with an extra access check set by the sender.

## Configuration

Turn every other method off with the existing upstream flags and point the instance at the
provider:

```sh
NEXT_PRIVATE_OIDC_WELL_KNOWN=https://idp.example.com/.well-known/openid-configuration
NEXT_PRIVATE_OIDC_CLIENT_ID=cyntrolx-sign
NEXT_PRIVATE_OIDC_CLIENT_SECRET=...          # secret
NEXT_PRIVATE_OIDC_PROVIDER_LABEL=CyntrolX    # button text
NEXT_PRIVATE_OIDC_SKIP_VERIFY=false          # keep false; see email_verified below
NEXT_PRIVATE_OIDC_PROMPT=login               # sent as prompt=; none|login|consent|select_account, "" to omit

NEXT_PUBLIC_DISABLE_EMAIL_PASSWORD_SIGNIN=true   # also closes /forgot-password and /reset-password
NEXT_PUBLIC_DISABLE_EMAIL_PASSWORD_SIGNUP=true
NEXT_PUBLIC_DISABLE_GOOGLE_SIGNIN=true
NEXT_PUBLIC_DISABLE_GOOGLE_SIGNUP=true
NEXT_PUBLIC_DISABLE_MICROSOFT_SIGNIN=true
NEXT_PUBLIC_DISABLE_MICROSOFT_SIGNUP=true
NEXT_PUBLIC_DISABLE_PASSKEY_SIGNIN=true          # CyntrolX Sign addition, see below

# Tenant provisioning (CyntrolX Sign addition)
NEXT_PRIVATE_OIDC_TENANT_CLAIM=tenant
NEXT_PRIVATE_OIDC_TENANT_NAME_CLAIM=tenant_name  # default
NEXT_PRIVATE_OIDC_TENANT_ROLE_CLAIM=tenant_role  # optional
NEXT_PRIVATE_OIDC_TENANT_REQUIRED=true
```

Google and Microsoft are also off simply by not setting their client IDs. With OIDC as the
only method, `/signin` forwards straight to the provider (set
`NEXT_PUBLIC_DISABLE_OIDC_AUTO_REDIRECT=true` to show the page with a single button instead)
and `/signup` redirects to `/signin`; the first OIDC sign-in creates the account.

Passkeys: upstream lets any signed-in user register a passkey and later sign in with it,
which would bypass the identity provider (a user disabled there could still get in).
`NEXT_PUBLIC_DISABLE_PASSKEY_SIGNIN=true` hides the button and rejects
`POST /api/auth/passkey/authorize`.

Recipients: the sender can require an access check per document. "Require account" means the
recipient must be signed in with an account for that e-mail address, which on an OIDC-only
instance means an identity at your provider, so use it only for internal recipients. The
e-mailed two-factor code works for anyone. Re-authentication before signing (passkey, 2FA,
password per action) is an enterprise feature (`cfr21`) and stays off.

## What the identity provider must supply

Register a confidential client:

| Item | Value |
| --- | --- |
| Redirect URI | `https://<hostname>/api/auth/callback/oidc` (exact; `<hostname>` from `NEXT_PUBLIC_WEBAPP_URL`) |
| Grant / response type | Authorization code, `response_type=code` |
| PKCE | S256 (always sent) |
| Client authentication at the token endpoint | `client_secret_basic` (HTTP Basic with client ID and secret) |
| Scopes requested | `openid email profile` (fixed). The discovery document must list all three in `scopes_supported`, or sign-in fails before redirecting. |
| Discovery document | Reachable from the app over HTTPS; must contain `authorization_endpoint`, `token_endpoint` and `scopes_supported`. |
| Token response | Must contain `id_token`, `access_token` and a numeric `expires_in`. |
| Logout | No RP-initiated logout is performed; signing out ends only the CyntrolX Sign session. |

ID token claims (released for the scopes above, i.e. by default without extra scopes):

| Claim | Required | Notes |
| --- | --- | --- |
| `sub` | yes | Stable user ID; the account is linked by provider + `sub`. |
| `email` | yes | Lower-cased and used to match an existing user on first sign-in. |
| `email_verified` | yes, `true` | Boolean `true`. A string `"true"` is rejected. Only `NEXT_PRIVATE_OIDC_SKIP_VERIFY=true` relaxes this; do not set it unless the provider only ever issues verified addresses. |
| `name` | yes | Display name. Sign-in fails without it (upstream behaviour). |
| `tenant` (name set by `NEXT_PRIVATE_OIDC_TENANT_CLAIM`) | yes when `NEXT_PRIVATE_OIDC_TENANT_REQUIRED=true` | One string, at most 128 characters, stable for the life of the tenant (an ID, not a display name). A one-element array is accepted; several distinct values are rejected. |
| `tenant_name` | no | Display name for the organisation and team when the tenant is first created. Falls back to the tenant value. |
| `tenant_role` (name set by `NEXT_PRIVATE_OIDC_TENANT_ROLE_CLAIM`) | no | `admin`, `manager` or `member` (case-insensitive; a list takes the highest). Anything else means member. Applied only when the user joins. |
| `cx_platform_admin` | yes (the CyntrolX console always sends it) | Boolean. `true` makes the user an instance administrator at this sign-in, anything else (including a missing claim) makes them a plain user. The only source of the `ADMIN` role; see [access-control.md](access-control.md). |

The ID token is taken from the token endpoint response over TLS and decoded, not
signature-checked (upstream behaviour, allowed by OIDC Core 3.1.3.7 for tokens received
directly from the token endpoint). The token endpoint must therefore be HTTPS in production.

Sign-in errors are shown on `/signin`: `OIDC_TENANT_MISSING` (no tenant claim while
required), `OIDC_TENANT_INVALID` (claim present but unusable), `OIDC_TENANT_PROVISIONING_FAILED`
(database error; signing in again retries, since provisioning is idempotent).

## Tenant provisioning

Code: `packages/lib/server-only/oidc-tenant/` (AGPL core, no enterprise code). Wired into the
instance-wide OIDC callback only (`packages/auth/server/lib/utils/handle-oauth-callback-url.ts`);
Google, Microsoft and the per-organisation SSO portal are unaffected. Without
`NEXT_PRIVATE_OIDC_TENANT_CLAIM` the upstream behaviour is unchanged (every new user gets a
personal organisation).

On every OIDC sign-in that carries a tenant claim:

1. Look up the tenant in the `OidcTenant` table (tenant value -> organisation and team).
2. Not found (the tenant's first user): create an organisation of type `ORGANISATION`
   named after `tenant_name`, owned by this user (organisation admin), with the free
   subscription claim, and one team with inherited membership, so every later member of the
   organisation can work in it. Record the link.
3. Found: if the user is not yet a member, add them with the role from the role claim
   (default member). Existing members are left as they are; role changes are made in the app.
4. If the tenant's team was deleted, create a new one and update the link.
5. A new user who has a tenant gets no personal organisation.

Properties that matter:

- The link is stored by tenant value, never derived from the organisation URL. An
  organisation admin who renames their URL to another tenant's slug does not capture that
  tenant's users. URLs are derived from the tenant value (`acme` -> `/o/acme`, `/t/acme`) and
  get a random suffix when taken.
- Simultaneous first sign-ins of one tenant end in one organisation: the losing request
  deletes the organisation it created and joins the winner's.
- Removing a user from the organisation in the app does not stick while the provider still
  sends them the tenant claim: the next sign-in adds them again. Remove access at the provider.
- A user moved to another tenant at the provider joins the new tenant's organisation and
  keeps the old membership until an admin removes it.
- Instance administrators (the `/admin` area, and the only users who may author and send)
  come from the `cx_platform_admin` claim at every sign-in, never from tenant or workspace
  roles. See [access-control.md](access-control.md).

Tests: `packages/lib/server-only/oidc-tenant/oidc-tenant-claims.test.ts` (claim parsing,
Vitest) and `packages/app-tests/e2e/cyntrolx/oidc-tenant-provisioning.spec.ts` (provisioning
against a real database: first user, joiners, idempotence, URL squatting, team re-creation,
concurrent first sign-ins).

## Local development provider

`scripts/cyntrolx/dev-oidc-provider.mjs` is a throwaway provider (HTTP on 127.0.0.1, signs
in whoever clicks a button, never deploy it) with users in two tenants. Its header comment
lists the matching app settings. It is how the end-to-end sign-in was checked locally.
