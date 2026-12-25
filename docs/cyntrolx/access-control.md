# Access control: administrators author, everyone else signs

In CyntrolX Sign only CyntrolX platform administrators create and send documents. Every
other signed-in user is a recipient: they open the documents sent to them, sign, approve or
view them, download their copies, and manage their own profile and account security.
Recipients who sign through a token link without an account are not affected.

## Who is an administrator

The console's ID token (and `/oidc/userinfo`) always carries the boolean claim
`cx_platform_admin`: `true` only for a CyntrolX platform administrator with a second factor,
`false` for every workspace member, workspace owners included.

On every sign-in through the instance OIDC provider Sign sets the user's instance role from
that claim (`packages/lib/server-only/oidc-tenant/sync-platform-admin-role.ts`, called from
`packages/auth/server/lib/utils/handle-oauth-callback-url.ts`):

| Claim | Instance roles after sign-in |
| --- | --- |
| `true` (boolean) | `USER`, `ADMIN` |
| `false`, missing, or anything that is not the boolean `true` (`"true"`, `1`, ...) | `USER` |

Workspace roles (`tenant_role`, `roles`, organisation or team roles in Sign) never grant
administrator powers. A promotion or demotion is logged as
`cyntrolx.platform_admin.promoted` / `cyntrolx.platform_admin.demoted` with the user ID and
the new roles (no e-mail address). If the role update fails, the sign-in fails rather than
keep a stale role.

A change made in the console takes effect at the user's next Sign sign-in. Roles are read
from the database on every request, so the next sign-in changes all of the user's sessions
at once; until then a demoted administrator's existing Sign session (30 days at most) keeps
administrator rights. To cut that short, sign the user out of Sign from `/admin` or delete
their sessions.

Break-glass: the infra runbook's `promote-sign-admin-sub <OIDC subject>` sets `ADMIN` by
hand when the console cannot. It lasts until that user's next sign-in, which applies the
claim again.

## Where it is enforced (server side)

| Surface | Rule | Code |
| --- | --- | --- |
| tRPC (`/api/trpc`, and `/api/v2`, `/api/v2-beta`, which run the same procedures) | A signed-in non-admin may call only the 28 procedures in `NON_ADMIN_TRPC_PROCEDURES`; every other procedure answers 403 `FORBIDDEN` before its input is read. Anonymous and embed-session calls keep the procedure's own checks (recipient tokens, presign tokens). | `packages/lib/constants/cyntrolx-access.ts`, `assertCyntrolxAccess` in `packages/trpc/server/trpc.ts` |
| API tokens (API v1, v2 and v2-beta, v2 downloads, Zapier, presign token minting) | The token's owner must be an administrator, or the request gets 403. A token of a demoted administrator stops working without being deleted. | `packages/lib/server-only/public-api/get-api-token-by-token.ts` |
| Presign tokens (embedded authoring, file upload with a presign token) | Act with the API token owner's authority, so the owner must be an administrator. | `packages/lib/server-only/embedding-presign/verify-embedding-presign-token.ts` |
| `POST /api/files/upload-pdf`, `/api/ai/*` | 403 for a signed-in non-admin. | `apps/remix/server/cyntrolx-access.ts`, `apps/remix/server/router.ts` |
| Pages under the signed-in area | A non-admin may open `/inbox`, `/settings/profile` and `/settings/security/*`; every other page redirects to `/inbox` before its loaders run. | `apps/remix/app/middleware/authenticated.ts`, `apps/remix/app/routes/_index.tsx` |

Recipient pages (`/sign/:token`, `/d/:token`, embeds, direct-template links) are outside the
signed-in area and unchanged.

### Classification of the tRPC router

The app router has 289 procedures. 28 are open to non-admins, 261 are admin-only. The
non-admin list, with the reason for each entry:

- Signing as a recipient (16): `envelope.field.sign`, `envelope.signingStatus`,
  `envelope.item.getManyByToken`, `envelope.attachment.find`, `envelope.recipient.report`,
  `field.signFieldWithToken`, `field.removeSignedFieldWithToken`,
  `recipient.completeDocumentWithToken`, `recipient.rejectDocumentWithToken`,
  `document.accessAuth.request2FAEmail`, `document.share` (the signing card on the
  completion page), `enterprise.csc.signEnvelope`, `embeddingPresign.getMultiSignDocument`,
  `embeddingPresign.persistEmbedSignature`, `template.createDocumentFromDirectTemplate`
  (signing through a direct link an administrator published), `auth.getAuthMethods`.
- Inbox (2): `document.inbox.find`, `document.inbox.getCount`.
- Own account (10): `profile.updateProfile` (name and saved signature),
  `profile.setProfileImage`, `profile.findUserSecurityAuditLogs`, `auth.passkey.find`,
  `create`, `createRegistrationOptions`, `createAuthenticationOptions` (also passkey
  re-authentication to sign), `update`, `delete`, and
  `organisation.internal.getOrganisationSession` (the session shell reads the user's own
  memberships; read-only).

Everything else, explicitly listed in `ADMIN_ONLY_TRPC_PROCEDURES`: creating, uploading,
editing, duplicating, sending, resending and cancelling documents, envelopes and templates;
recipients and fields; direct links and bulk send; folders; embedded authoring; API tokens;
webhooks; organisations, teams, members, invites, groups, branding, e-mail settings,
analytics and billing; account deletion and support tickets; the instance admin area.

The list is default-deny: a procedure added by an upstream merge is refused for non-admins
until it is classified, and `packages/trpc/server/cyntrolx-access.test.ts` fails until it is
(every procedure classified exactly once, no stale names, every procedure built on a base
middleware that enforces the rule, no instance-admin procedure opened).

## User interface for non-admins

- After sign-in they land on `/inbox`, titled "Documents to sign". When empty it says that
  documents are sent to them by CyntrolX.
- The header has the logo, "Documents to sign" with the unread count, and a menu with
  Profile, Security and Sign out. No organisation or team switcher, search, documents,
  templates or settings beyond their own account.
- Settings shows Profile and Security only; account deletion and team e-mail are hidden.
- Completed documents in the inbox have a Download button (by the recipient token).

Administrators keep the full upstream interface and can send to anyone.

## Switching it off

`CYNTROLX_SIGN_ADMIN_ONLY_AUTHORING=false` restores upstream behaviour (every user can
author). It exists for the upstream regression suites, whose fixtures author documents as
ordinary users; production leaves it unset. The browser gets the derived
`NEXT_PUBLIC_CYNTROLX_ADMIN_ONLY_AUTHORING`, so the interface cannot disagree with the server.

## Tests

- `packages/lib/constants/cyntrolx-access.test.ts` (Vitest): claim to role mapping, the
  page allow-list, prototype keys, the switch.
- `packages/trpc/server/cyntrolx-access.test.ts` (Vitest): the router classification above.
- `packages/app-tests/e2e/cyntrolx/admin-only-authoring.spec.ts` (Playwright, real server
  and database, with a mock of the console's OpenID provider in
  `packages/app-tests/e2e/cyntrolx/fixtures/mock-console-oidc.ts`): a member is a plain user
  even with workspace admin roles, sees only the inbox, gets 403 on 27 authoring procedures,
  upload, AI, API v1 and v2 (with a token minted for them in the database); an administrator
  creates an API token and sends a document to the member; the member signs it from the
  inbox and sees it completed with a Download button; the administrator demoted in the
  console loses admin at the next sign-in and their API token stops working; a recipient
  without an account signs through the token link as before.

  Start the server with the rule on and the OIDC provider pointed at the mock, and give
  Playwright the same environment:

  ```sh
  NEXT_PRIVATE_OIDC_WELL_KNOWN=http://127.0.0.1:59210/.well-known/openid-configuration
  NEXT_PRIVATE_OIDC_CLIENT_ID=cyntrolx-sign-e2e
  NEXT_PRIVATE_OIDC_CLIENT_SECRET=<any local value>
  NEXT_PRIVATE_OIDC_PROVIDER_LABEL=CyntrolX
  NEXT_PRIVATE_OIDC_PROMPT=
  NEXT_PRIVATE_OIDC_TENANT_CLAIM=tenant
  NEXT_PRIVATE_OIDC_TENANT_REQUIRED=true
  npx playwright test --project=ui e2e/cyntrolx/admin-only-authoring.spec.ts
  ```

  The spec skips itself when the rule is off or OIDC does not point at a local mock.
