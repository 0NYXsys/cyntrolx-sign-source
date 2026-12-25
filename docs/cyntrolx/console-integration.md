# Console integration reference

How the CyntrolX console talks to CyntrolX Sign over HTTP: the public API v2 calls for the
send-for-signature flow, and the webhook contract.

Everything here was read from the source of this repository at upstream tag `v2.22.0`. Nothing
proprietary is described; these are the endpoints and behaviours the open-source code already
ships. File paths for every claim are listed in the [appendix](#appendix-verified-against-source).
Header names, environment variables and package paths keep the upstream name where the code does
(for example `X-Documenso-Secret`, `@documenso/lib`).

Placeholders used in examples: base URL `https://sign.example.com`, API token `api_xxx`.

## Contents

1. [API basics](#1-api-basics)
2. [The flow](#2-the-flow)
3. [Status and enum tables](#3-status-and-enum-tables)
4. [Webhooks](#4-webhooks)
5. [Licensed and enterprise-gated features](#5-licensed-and-enterprise-gated-features)
6. [Not available and caveats](#6-not-available-and-caveats)
7. [API v1](#7-api-v1)
8. [Appendix: verified against source](#appendix-verified-against-source)

## 1. API basics

### Base path

| Item | Value |
| --- | --- |
| Base path | `https://sign.example.com/api/v2` |
| Alias | `/api/v2-beta` is mounted with the same router and the same OpenAPI document |
| OpenAPI JSON | `GET /api/v2/openapi.json` (no authentication) |
| Docs UI | None is served by the app for v2. Only the JSON document is exposed; load it into your own viewer |
| Sub-path hosting | If `NEXT_PUBLIC_BASE_PATH` is set, every path is prefixed with it |

The v2 API is the tRPC router exposed through `trpc-to-openapi`. Each public route carries an
`openapi` meta block (`method`, `path`) in its `*.types.ts` file; the path is relative to
`/api/v2`. The base URL in the OpenAPI document is built from `NEXT_PUBLIC_WEBAPP_URL`.

Three binary download paths are served by a plain Hono router that is mounted *before* the tRPC
handler and shadows the tRPC definitions, because `trpc-to-openapi` cannot return binary bodies.
Those three have a different error body shape (see below).

### Authentication

| Item | Value |
| --- | --- |
| Header | `Authorization` |
| Accepted forms | `Authorization: Bearer api_xxx` or `Authorization: api_xxx` |
| Token format | `api_` followed by 16 characters (`api_${alphaid(16)}`) |
| Storage | Only the SHA-512 hex digest is stored; the plain token is shown once at creation |
| Scope | Exactly one team (`ApiToken.teamId` is required). All calls act inside that team |
| Expiry | Optional, chosen at creation. Expired tokens are rejected |

Notes confirmed in code:

- The scheme prefix is matched with a case-sensitive `split('Bearer ')`. Send `Bearer` with a
  capital B and one space, or omit the scheme entirely.
- Tokens are created in the web UI at `/t/{teamUrl}/settings/tokens`, or through the internal
  session-authenticated tRPC route `apiToken.create`. There is no public v2 endpoint to mint a
  token. Creating one requires the `MANAGE_TEAM` permission on the team.
- A token acts as the user who created it. If that user is gone, it acts as the organisation
  owner. Audit log entries made through a team token record the team name as the actor.
- Requests are rejected if the token's user or the organisation owner is disabled.
- Requests that carry an API `Authorization` header are exempt from the CSRF origin check that
  is mounted on `/api/v2/*`.

### Rate limits

Two independent layers apply:

1. Per IP address, on `/api/v2/*` and `/api/v2-beta/*`: 1000 requests per minute
   (`apiV2RateLimit`). Every response carries `X-RateLimit-Limit`, `X-RateLimit-Remaining` and
   `X-RateLimit-Reset` (Unix seconds). When limited: HTTP 429, a `Retry-After` header and body
   `{"error":"Too many requests, please try again later."}`.
2. Per organisation, checked on every token lookup: the organisation claim's `apiRateLimits`
   windows and monthly `apiQuota`. Failure is `TOO_MANY_REQUESTS` (HTTP 429). The built-in
   `free` claim, which self-hosted organisations get, defines no rates or quotas.
   `DANGEROUS_BYPASS_RATE_LIMITS=true` disables this layer.

Because layer 1 is keyed on IP address, a console that makes all calls from one address shares a
single 1000 per minute budget across all teams.

### Request body limits

Every `/api/*` request body is checked against a size limit before anything parses it. A larger
body gets HTTP 413 with body `{"error":"Payload Too Large","message":"...","maxSize":<bytes>,
"statusCode":413}`. The limit comes from the `Content-Length` header; a chunked body is read up to
the limit and rejected when it goes over.

- Default, including every JSON body: 1 MiB (1,048,576 bytes).
- `multipart/form-data` on `envelope/create`, `envelope/use`, `envelope/item/create-many`,
  `document/create` and `template/create`: one maximum-size file plus 1 MiB 64 KiB, see step a.
  A JSON body on these routes still gets the 1 MiB default.

### Error body shape

For tRPC-backed routes (everything except the three downloads):

```json
{
  "message": "Envelope not found",
  "code": "NOT_FOUND",
  "data": {
    "code": "NOT_FOUND",
    "httpStatus": 404,
    "path": "envelope.get",
    "appError": { "code": "NOT_FOUND", "message": "Envelope not found" }
  }
}
```

- Top-level `code` is the tRPC error code string. `data.appError.code` is the application code
  (`AppErrorCode`, or a free-form string such as `RECIPIENT_LIMIT_EXCEEDED`). Branch on
  `data.appError.code` when it is present.
- Input validation failures return HTTP 400 with `message: "Input validation failed"` and an
  `issues` array of Zod issues.
- The HTTP status for an application error is taken from a fixed code-to-status map and falls
  back to 400. The per-error `statusCode` is not used for the HTTP status on these routes. Two
  consequences worth handling: an expired token (`EXPIRED_CODE`) comes back as HTTP 400, not
  401; and several send-time checks throw a plain `Error` (for example "Document has no
  recipients") and therefore come back as HTTP 500 with code `INTERNAL_SERVER_ERROR`.

For the three download routes the body is `{"error": "<message>", "code": "<AppErrorCode>"}`
(`code` is only present for application errors), with 404 for missing resources and 500
`{"error":"Internal server error"}` otherwise.

## 2. The flow

The current resource is the **envelope**. An envelope has a string ID (`envelope_...`), one or
more **envelope items** (the PDFs, `envelope_item_...`), recipients (numeric IDs) and fields
(numeric IDs). The older `/document/*`, `/document/recipient/*`, `/document/field/*` and
`/template/*` v2 routes still exist but are all flagged `deprecated: true` in their route meta;
do not build on them.

| Step | Method and path | Content type |
| --- | --- | --- |
| a. Create envelope | `POST /api/v2/envelope/create` | `multipart/form-data` |
| b. Add recipients | `POST /api/v2/envelope/recipient/create-many` | `application/json` |
| c. Add fields | `POST /api/v2/envelope/field/create-many` | `application/json` |
| d. Distribute | `POST /api/v2/envelope/distribute` | `application/json` |
| e. Get status | `GET /api/v2/envelope/{envelopeId}` | none |
| f. Download signed PDF | `GET /api/v2/envelope/item/{envelopeItemId}/download` | none |
| f. Download audit log PDF | `GET /api/v2/envelope/{envelopeId}/audit-log/download` | none |
| f. Download certificate PDF | `GET /api/v2/envelope/{envelopeId}/certificate/download` | none |
| f. Audit log as JSON | `GET /api/v2/envelope/{envelopeId}/audit-log` | none |
| g. List envelopes | `GET /api/v2/envelope` | none |

Supporting calls that exist with the same authentication: `POST /envelope/redistribute`,
`POST /envelope/cancel`, `POST /envelope/update`, `POST /envelope/delete`,
`POST /envelope/get-many`, `GET /envelope/recipient/{recipientId}`,
`POST /envelope/recipient/update-many`, `POST /envelope/recipient/delete`,
`GET /envelope/field/{fieldId}`, `POST /envelope/field/update-many`,
`POST /envelope/field/delete`, `POST /envelope/item/create-many`.

**One-shot creation exists.** `POST /envelope/create` accepts recipients, and fields nested under
each recipient, in the same request. Steps b and c are then unnecessary and the whole flow is
create, distribute, wait, download. This is the recommended path for the console.

### a. Create an envelope from a PDF

`POST /api/v2/envelope/create`, `multipart/form-data`. Route `envelope.create`
(`createEnvelopeRoute`), schema `ZCreateEnvelopeRequestSchema`.

The upload is a direct multipart upload. There is no presigned-URL step on this route.

Form parts:

| Part | Required | Description |
| --- | --- | --- |
| `payload` | yes | A JSON string (`ZCreateEnvelopePayloadSchema`) |
| `files` | yes | One or more files. Repeat the part for several. `files[]` is also accepted |

Files must be sent with MIME type `application/pdf`. A Word document
(`application/vnd.openxmlformats-officedocument.wordprocessingml.document`) is accepted only if a
conversion service is configured; any other type fails with `UNSUPPORTED_FILE_TYPE`. Maximum size
per file is `NEXT_PUBLIC_DOCUMENT_SIZE_UPLOAD_LIMIT` megabytes, default 50. The number of files
per envelope is capped by the organisation claim's `envelopeItemCount`.

The whole request is capped as well: one maximum-size file plus 1 MiB 64 KiB for the `payload`
part and multipart framing (53,542,912 bytes with the default of 50). Files that together exceed
that go in more than one request: create the envelope with some of them, then add the rest with
`POST /api/v2/envelope/item/create-many`, which has the same cap. The `payload` part may be at most
1,048,576 characters and a request at most 1000 parts.

`payload` fields:

| Field | Required | Notes |
| --- | --- | --- |
| `title` | yes | 1 to 255 characters |
| `type` | yes | `DOCUMENT` or `TEMPLATE`. Use `DOCUMENT` |
| `externalId` | no | Up to 255 characters. Put the console's own record ID here; it is echoed in API responses and webhook payloads |
| `recipients` | no | Array, see step b for the recipient shape. Each recipient may carry a `fields` array |
| `recipients[].fields[]` | no | Field shape from step c, without `recipientId`/`envelopeItemId`, plus optional `identifier`: the file name or zero-based index of the uploaded file the field belongs to (default: first file) |
| `meta` | no | `ZDocumentMetaCreateSchema`: `subject`, `message`, `timezone`, `dateFormat`, `distributionMethod` (`EMAIL` or `NONE`), `signingOrder` (`PARALLEL` or `SEQUENTIAL`), `allowDictateNextSigner`, `redirectUrl`, `language`, `typedSignatureEnabled`, `uploadSignatureEnabled`, `drawSignatureEnabled`, `emailId`, `emailReplyTo`, `emailSettings`, `envelopeExpirationPeriod`, `reminderSettings` |
| `visibility` | no | `EVERYONE`, `MANAGER_AND_ABOVE` or `ADMIN` |
| `folderId` | no | Folder to create the envelope in |
| `formValues` | no | Values for PDF form fields |
| `attachments` | no | Array of `{ label, data (URL), type }` links |
| `delegatedDocumentOwner` | no | E-mail of the user who will own the document |
| `globalAccessAuth` | no | `ACCOUNT`, `TWO_FACTOR_AUTH` |
| `globalActionAuth` | no | Licensed, see [section 5](#5-licensed-and-enterprise-gated-features). Leave unset |

Response: `{ "id": "envelope_..." }`. Only the ID is returned. To learn recipient IDs, tokens and
envelope item IDs, call `GET /envelope/{envelopeId}`.

On upload the server normalises the PDF, flattens its form fields and removes `{{...}}`
placeholder text it recognises.

One-shot example, one signer with a signature field, console delivers the link itself:

```bash
curl -sS -X POST "https://sign.example.com/api/v2/envelope/create" \
  -H "Authorization: Bearer api_xxx" \
  -F 'payload={
    "title": "Master services agreement",
    "type": "DOCUMENT",
    "externalId": "console-agreement-4821",
    "meta": { "distributionMethod": "NONE", "signingOrder": "PARALLEL" },
    "recipients": [
      {
        "email": "signer@example.com",
        "name": "Alex Signer",
        "role": "SIGNER",
        "fields": [
          { "type": "SIGNATURE", "identifier": 0, "page": 1,
            "positionX": 10, "positionY": 80, "width": 30, "height": 6 },
          { "type": "DATE", "identifier": 0, "page": 1,
            "positionX": 45, "positionY": 80, "width": 20, "height": 4 }
        ]
      }
    ]
  }' \
  -F "files=@agreement.pdf;type=application/pdf"
```

Deprecated variants, for recognition only: `POST /document/create` (multipart) and
`POST /document/create/beta` (`createDocumentTemporary`, the presigned-upload variant) are both
marked `deprecated: true`.

### b. Add recipients

`POST /api/v2/envelope/recipient/create-many`, JSON. Route `envelope.recipient.createMany`,
schema `ZCreateEnvelopeRecipientsRequestSchema`.

| Field | Required | Notes |
| --- | --- | --- |
| `envelopeId` | yes | |
| `data[]` | yes | Array of recipients |
| `data[].email` | yes | Valid e-mail, lower-cased by the server. The schema also accepts an empty string |
| `data[].name` | yes | Up to 255 characters |
| `data[].role` | yes | `SIGNER`, `APPROVER`, `VIEWER`, `CC` or `ASSISTANT` |
| `data[].signingOrder` | no | Integer, 0 or greater. Only meaningful when the envelope's `meta.signingOrder` is `SEQUENTIAL` |
| `data[].accessAuth` | no | `ACCOUNT`, `TWO_FACTOR_AUTH` |
| `data[].actionAuth` | no | Licensed, see [section 5](#5-licensed-and-enterprise-gated-features). Leave unset |

Response: `{ "data": [ recipient, ... ] }` (`ZEnvelopeRecipientLiteSchema`). The fields that
matter: `id` (number, needed for step c), `token` (the signing token), `role`, `signingOrder`,
`signingStatus`, `readStatus`, `sendStatus`.

Signing order is a property of the envelope (`meta.signingOrder`, set at creation or with
`POST /envelope/update`), not of this call. With `SEQUENTIAL`, only the recipients in the active
signing step are notified at distribution.

```bash
curl -sS -X POST "https://sign.example.com/api/v2/envelope/recipient/create-many" \
  -H "Authorization: Bearer api_xxx" \
  -H "Content-Type: application/json" \
  -d '{
    "envelopeId": "envelope_xxx",
    "data": [
      { "email": "signer@example.com", "name": "Alex Signer", "role": "SIGNER", "signingOrder": 1 },
      { "email": "approver@example.com", "name": "Sam Approver", "role": "APPROVER", "signingOrder": 2 }
    ]
  }'
```

### c. Add fields

`POST /api/v2/envelope/field/create-many`, JSON. Route `envelope.field.createMany`, schema
`ZCreateEnvelopeFieldsRequestSchema`.

Coordinate system, confirmed in the schema and the PDF insertion code:

- `positionX`, `positionY`, `width`, `height` are **percentages of the page**, each 0 to 100.
  They are not points or pixels.
- The origin is the **top-left** corner of the page. `positionX` runs left to right and
  `positionY` runs top to bottom. The server inverts Y when it draws into the PDF.
- `page` is **1-based** (minimum 1).

| Field | Required | Notes |
| --- | --- | --- |
| `envelopeId` | yes | |
| `data[].recipientId` | yes | Numeric recipient ID |
| `data[].type` | yes | See field types below |
| `data[].envelopeItemId` | no | Defaults to the first item of the envelope |
| `data[].fieldMeta` | no | Type-specific settings. Defaults are applied per type when omitted |
| Position, option 1 | yes | `page`, `positionX`, `positionY`, `width`, `height` |
| Position, option 2 | yes | `placeholder` (text to find in the PDF, for example `{{sign_here}}`), optional `width`, `height`, `matchAll` |

Field types (`FieldType`): `SIGNATURE`, `FREE_SIGNATURE`, `INITIALS`, `NAME`, `EMAIL`, `DATE`,
`TEXT`, `NUMBER`, `RADIO`, `CHECKBOX`, `DROPDOWN`.

`fieldMeta`, when sent, must include a `type` discriminator in lower case that matches the field
type (`"signature"`, `"text"`, `"date"` and so on). Common keys: `label`, `placeholder`,
`required`, `readOnly`, `fontSize` (8 to 96), `overflow`. For `FREE_SIGNATURE`, `fieldMeta` must
be absent.

**Signature fields need no meta.** A `SIGNATURE` field with no `fieldMeta` gets the default
(`{ type: "signature", fontSize, overflow: "auto" }`). The requirement that does exist is at send
time: every recipient with role `SIGNER` must own at least one signature field, otherwise
distribution fails with `MISSING_SIGNATURE_FIELD`.

Fields cannot be added for a recipient whose role cannot have fields or who has already acted on
the document.

Response: `{ "data": [ field, ... ] }` (`ZFieldSchema`): `id`, `envelopeId`, `envelopeItemId`,
`recipientId`, `type`, `page`, `positionX`, `positionY`, `width`, `height`, `customText`,
`inserted`, `fieldMeta`.

```bash
curl -sS -X POST "https://sign.example.com/api/v2/envelope/field/create-many" \
  -H "Authorization: Bearer api_xxx" \
  -H "Content-Type: application/json" \
  -d '{
    "envelopeId": "envelope_xxx",
    "data": [
      { "recipientId": 101, "type": "SIGNATURE", "page": 1,
        "positionX": 10, "positionY": 80, "width": 30, "height": 6 },
      { "recipientId": 101, "type": "TEXT", "page": 1,
        "positionX": 10, "positionY": 70, "width": 30, "height": 4,
        "fieldMeta": { "type": "text", "label": "Job title", "required": true } }
    ]
  }'
```

### d. Send (distribute)

`POST /api/v2/envelope/distribute`, JSON. Route `envelope.distribute`, schema
`ZDistributeEnvelopeRequestSchema`.

| Field | Required | Notes |
| --- | --- | --- |
| `envelopeId` | yes | |
| `meta` | no | Overrides stored before sending: `subject`, `message`, `timezone`, `dateFormat`, `distributionMethod`, `redirectUrl`, `language`, `emailId`, `emailReplyTo`, `emailSettings` |

Response:

```json
{
  "success": true,
  "id": "envelope_xxx",
  "recipients": [
    {
      "id": 101,
      "name": "Alex Signer",
      "email": "signer@example.com",
      "token": "xxxxxxxxxxxxxxxxxxxxxxxx",
      "role": "SIGNER",
      "signingOrder": 1,
      "signingUrl": "https://sign.example.com/sign/xxxxxxxxxxxxxxxxxxxxxxxx"
    }
  ]
}
```

**Signing URL.** `signingUrl` is built as `${NEXT_PUBLIC_WEBAPP_URL}/sign/${token}`
(`formatSigningLink`). The same `token` is also returned on every recipient object from
`GET /envelope/{envelopeId}`, step b, `POST /envelope/redistribute`, and in webhook payloads, so
the console can build the URL itself.

**Suppressing e-mail so the console delivers the links.** Set
`meta.distributionMethod` to `NONE`, either at creation (step a) or in this call. With `NONE`:

- No signing-request e-mail is queued. The envelope still moves to `PENDING` and the
  `DOCUMENT_SENT` webhook still fires.
- The recipient-facing e-mails `recipientSigningRequest`, `recipientRemoved`, `recipientSigned`,
  `documentPending`, `documentCompleted` and `documentDeleted` are all forced off.
- The owner-facing e-mails `ownerDocumentCompleted`, `ownerRecipientExpired` and
  `ownerDocumentCreated` keep whatever `meta.emailSettings` says (default on). Set them to
  `false` in `meta.emailSettings` if the console should be the only notifier.

Alternatively keep `EMAIL` and switch off individual messages with `meta.emailSettings`
(`recipientSigningRequest: false` and so on).

Preconditions checked at send time: at least one recipient; at least one envelope item; every
`SIGNER` has a signature field; recipient count within the claim's `recipientCount` (0 means
unlimited); the envelope is not already completed, rejected or cancelled. On success each
non-CC recipient gets an `expiresAt` from the envelope expiration period (default three months).

```bash
curl -sS -X POST "https://sign.example.com/api/v2/envelope/distribute" \
  -H "Authorization: Bearer api_xxx" \
  -H "Content-Type: application/json" \
  -d '{ "envelopeId": "envelope_xxx", "meta": { "distributionMethod": "NONE" } }'
```

To renew expired links or re-notify, use `POST /api/v2/envelope/redistribute` with
`{ "envelopeId": "...", "recipients": [101] }`. It returns the same recipient shape.

### e. Get status

`GET /api/v2/envelope/{envelopeId}`. Route `envelope.get`, response `ZEnvelopeSchema`.

Fields that matter:

| Field | Meaning |
| --- | --- |
| `status` | Envelope status, see [section 3](#3-status-and-enum-tables) |
| `completedAt` | Set when the envelope is sealed |
| `externalId` | The value the console supplied |
| `recipients[]` | Each with `id`, `email`, `name`, `role`, `token`, `signingOrder`, `signingStatus`, `readStatus`, `sendStatus`, `signedAt`, `expiresAt`, `rejectionReason` |
| `envelopeItems[]` | Each with `id` (needed for the PDF download), `title`, `order` |
| `fields[]` | Each with `id`, `recipientId`, `type`, `inserted`, `customText`, position |
| `documentMeta` | `signingOrder`, `distributionMethod`, `redirectUrl`, `emailSettings` and the rest |

```bash
curl -sS "https://sign.example.com/api/v2/envelope/envelope_xxx" \
  -H "Authorization: Bearer api_xxx"
```

### f. Download the signed PDF, audit log and certificate

All three are served by the Hono download router and return `application/pdf` with a
`Content-Disposition` attachment header and no-cache headers.

**Signed PDF.** `GET /api/v2/envelope/item/{envelopeItemId}/download?version=signed`

| Query | Values | Notes |
| --- | --- | --- |
| `version` | `signed` (default), `original`, `pending` | `pending` renders currently inserted fields onto the original and is only valid while the envelope is `PENDING` |

The download is per envelope item, not per envelope. An envelope with three PDFs needs three
calls. Get the item IDs from `envelopeItems[]` in step e.

```bash
curl -sS -o agreement_signed.pdf \
  "https://sign.example.com/api/v2/envelope/item/envelope_item_xxx/download?version=signed" \
  -H "Authorization: Bearer api_xxx"
```

**Audit log PDF.** `GET /api/v2/envelope/{envelopeId}/audit-log/download`. This **is** available
through the API. It is generated on request and can be fetched at any envelope status. File name
`{title}_audit-log.pdf`.

```bash
curl -sS -o agreement_audit-log.pdf \
  "https://sign.example.com/api/v2/envelope/envelope_xxx/audit-log/download" \
  -H "Authorization: Bearer api_xxx"
```

**Signing certificate PDF.** `GET /api/v2/envelope/{envelopeId}/certificate/download`. Only for
envelopes with status `COMPLETED` or `REJECTED`; a draft, pending or cancelled envelope returns
an error with code `DOCUMENT_NOT_COMPLETE`. File name `{title}_certificate.pdf`.

```bash
curl -sS -o agreement_certificate.pdf \
  "https://sign.example.com/api/v2/envelope/envelope_xxx/certificate/download" \
  -H "Authorization: Bearer api_xxx"
```

**Audit log as JSON.** `GET /api/v2/envelope/{envelopeId}/audit-log` (route
`envelope.auditLog.find`) returns the paginated audit entries. Query: `page`, `perPage` (max
100), `orderByColumn=createdAt`, `orderByDirection=asc|desc`.

### g. List envelopes for the token's team

`GET /api/v2/envelope`. Route `envelope.find`, request `ZFindEnvelopesRequestSchema`.

| Query | Notes |
| --- | --- |
| `page` | 1-based, default first page |
| `perPage` | 1 to 100 |
| `query` | Free-text search |
| `type` | `DOCUMENT` or `TEMPLATE` |
| `status` | `DRAFT`, `PENDING`, `COMPLETED`, `REJECTED`, `CANCELLED` |
| `source` | `DOCUMENT`, `TEMPLATE`, `TEMPLATE_DIRECT_LINK` |
| `folderId` | Restrict to a folder |
| `hasExpiredRecipients` | `true` or `false` |
| `templateId` | Numeric template ID |
| `orderByColumn` | `createdAt` |
| `orderByDirection` | `asc` or `desc`, default `desc` |

Response: `{ "data": [...], "count", "currentPage", "perPage", "totalPages" }`. Each item
(`ZEnvelopeManySchema`) has the envelope scalars (`id`, `status`, `title`, `externalId`,
`createdAt`, `completedAt` and so on) plus `recipients[]`, `user` and `team`. It does not include
`fields` or `envelopeItems`; fetch the single envelope for those.

Results are limited to the token's team, further filtered by document visibility against the
acting user's team role, and exclude soft-deleted envelopes.

```bash
curl -sS "https://sign.example.com/api/v2/envelope?type=DOCUMENT&status=PENDING&page=1&perPage=50" \
  -H "Authorization: Bearer api_xxx"
```

To look up specific envelopes in one call use `POST /api/v2/envelope/get-many`.

## 3. Status and enum tables

All values come from `packages/prisma/schema.prisma`.

### Envelope status (`DocumentStatus`)

| Value | Meaning |
| --- | --- |
| `DRAFT` | Created, not yet distributed |
| `PENDING` | Distributed, waiting on recipients |
| `COMPLETED` | All recipients done and the PDF sealed |
| `REJECTED` | A recipient rejected |
| `CANCELLED` | Cancelled by the sender |

`COMPLETED`, `REJECTED` and `CANCELLED` are terminal (`isDocumentCompleted`).

### Recipient status

| Field | Enum | Values |
| --- | --- | --- |
| `signingStatus` | `SigningStatus` | `NOT_SIGNED`, `SIGNED`, `REJECTED` |
| `readStatus` | `ReadStatus` | `NOT_OPENED`, `OPENED` |
| `sendStatus` | `SendStatus` | `NOT_SENT`, `SENT` |

### Other enums

| Enum | Values |
| --- | --- |
| `RecipientRole` | `SIGNER`, `APPROVER`, `VIEWER`, `CC`, `ASSISTANT` |
| `DocumentSigningOrder` | `PARALLEL`, `SEQUENTIAL` |
| `DocumentDistributionMethod` | `EMAIL`, `NONE` |
| `EnvelopeType` | `DOCUMENT`, `TEMPLATE` |
| `DocumentSource` | `DOCUMENT`, `TEMPLATE`, `TEMPLATE_DIRECT_LINK` |
| `DocumentVisibility` | `EVERYONE`, `MANAGER_AND_ABOVE`, `ADMIN` |
| `FieldType` | `SIGNATURE`, `FREE_SIGNATURE`, `INITIALS`, `NAME`, `EMAIL`, `DATE`, `TEXT`, `NUMBER`, `RADIO`, `CHECKBOX`, `DROPDOWN` |

## 4. Webhooks

### Registration

Webhooks are registered **in the web UI only**: `/t/{teamUrl}/settings/webhooks`. The backing
routes (`webhook.createWebhook`, `editWebhook`, `deleteWebhook`, `testWebhook`, `calls.find`,
`calls.resend`) are session-authenticated tRPC procedures with no `openapi` meta, so they are not
part of API v2 and cannot be called with an API token. Creating one requires `MANAGE_TEAM`.

A webhook belongs to one team and has: `webhookUrl`, `eventTriggers` (at least one), an optional
`secret`, and `enabled`.

The UI offers a test delivery (sample payload) and a call log with manual resend.

### Event names

The value on the wire is the Prisma enum name, upper case with underscores. The dotted lower-case
form (`document.completed`) shown in the UI is display-only
(`toFriendlyWebhookEventName`) and never appears in a delivery.

| `event` on the wire | Fired when |
| --- | --- |
| `DOCUMENT_CREATED` | An envelope of type `DOCUMENT` is created, duplicated, or created from a template |
| `DOCUMENT_SENT` | Distribution succeeds |
| `DOCUMENT_OPENED` | A recipient opens the signing page |
| `DOCUMENT_SIGNED` | A recipient completes their part |
| `DOCUMENT_RECIPIENT_COMPLETED` | A recipient completes; emitted alongside the signing flow |
| `DOCUMENT_COMPLETED` | The seal job finishes and the envelope is `COMPLETED` |
| `DOCUMENT_REJECTED` | The seal job finishes for a rejected envelope |
| `DOCUMENT_CANCELLED` | The envelope is cancelled. Also fired when the owner deletes a document |
| `RECIPIENT_EXPIRED` | A recipient's signing window expires |
| `DOCUMENT_REMINDER_SENT` | A reminder or manual resend goes out |
| `TEMPLATE_CREATED` | A template is created |
| `TEMPLATE_UPDATED` | A template is updated |
| `TEMPLATE_DELETED` | A template is deleted |
| `TEMPLATE_USED` | A document is created from a template |

For this flow subscribe to `DOCUMENT_SENT`, `DOCUMENT_OPENED`, `DOCUMENT_SIGNED`,
`DOCUMENT_COMPLETED`, `DOCUMENT_REJECTED`, `DOCUMENT_CANCELLED` and `RECIPIENT_EXPIRED`.

### Request and payload

Each delivery is an HTTP `POST` with:

| Header | Value |
| --- | --- |
| `Content-Type` | `application/json` |
| `X-Documenso-Secret` | The webhook's secret, verbatim. An empty string if no secret is set |

Body (`ZWebhookPayloadSchema`):

```json
{
  "event": "DOCUMENT_COMPLETED",
  "payload": {
    "id": 4821,
    "envelopeId": "envelope_xxx",
    "externalId": "console-agreement-4821",
    "userId": 7,
    "authOptions": null,
    "formValues": null,
    "visibility": "EVERYONE",
    "title": "Master services agreement",
    "status": "COMPLETED",
    "createdAt": "2026-11-14T09:12:44.103Z",
    "updatedAt": "2026-11-14T09:31:02.551Z",
    "completedAt": "2026-11-14T09:31:02.540Z",
    "deletedAt": null,
    "teamId": 3,
    "templateId": null,
    "source": "DOCUMENT",
    "documentMeta": {
      "id": "cm3xxxxxxxxxxxxxxxxxxxxxx",
      "subject": null,
      "message": null,
      "timezone": "Etc/UTC",
      "dateFormat": "yyyy-MM-dd hh:mm a",
      "redirectUrl": null,
      "signingOrder": "PARALLEL",
      "allowDictateNextSigner": false,
      "typedSignatureEnabled": true,
      "uploadSignatureEnabled": true,
      "drawSignatureEnabled": true,
      "language": "en",
      "distributionMethod": "NONE",
      "emailSettings": null
    },
    "recipients": [
      {
        "id": 101,
        "envelopeId": "envelope_xxx",
        "documentId": 4821,
        "templateId": null,
        "email": "signer@example.com",
        "name": "Alex Signer",
        "token": "xxxxxxxxxxxxxxxxxxxxxxxx",
        "documentDeletedAt": null,
        "expiresAt": "2027-02-14T09:13:10.000Z",
        "expirationNotifiedAt": null,
        "signedAt": "2026-11-14T09:30:58.220Z",
        "authOptions": null,
        "signingOrder": 1,
        "rejectionReason": null,
        "role": "SIGNER",
        "readStatus": "OPENED",
        "signingStatus": "SIGNED",
        "sendStatus": "NOT_SENT"
      }
    ],
    "Recipient": [ "... same array again, legacy key ..." ]
  },
  "createdAt": "2026-11-14T09:31:03.004Z",
  "webhookEndpoint": "https://console.example.com/hooks/sign"
}
```

Points to rely on, and points not to:

- `payload.envelopeId` is the envelope ID used by API v2. `payload.id` is the legacy numeric
  document ID; do not pass it to envelope routes.
- `payload.externalId` is the simplest correlation key back to the console's own record.
- Every event carries the same document-shaped payload. The payload does not say *which*
  recipient triggered a per-recipient event; compare `recipients[].signingStatus` and
  `readStatus` against stored state, or re-fetch the envelope.
- `payload.documentMeta.timezone` and `dateFormat` are hard-coded to `Etc/UTC` and
  `yyyy-MM-dd hh:mm a` in the mapper, whatever the envelope really uses. Read the true values
  from `GET /envelope/{envelopeId}`.
- `recipients` and `Recipient` hold the same data. Use `recipients`.
- The outer `createdAt` is the time the delivery attempt was built, so it changes on a retry.
  There is no delivery ID or event ID in the body or headers.
- **Payloads contain recipient signing tokens.** Anyone who can read a delivery can open the
  signing page as that recipient. Treat webhook bodies and logs as sensitive.

### Delivery semantics

| Aspect | Behaviour |
| --- | --- |
| Transport | One background job (`internal.execute-webhook`) per webhook per event |
| Timeout | 10 seconds per attempt (`WEBHOOK_TIMEOUT_MS`) |
| Success | Any 2xx response (`response.ok`). The response body is ignored |
| Redirects | Not followed (`redirect: 'manual'`). A 3xx counts as failure |
| Failure | Non-2xx, timeout, network error, or the SSRF guard rejecting the URL |
| Retries | Done by the job runner, so they depend on `NEXT_PRIVATE_JOBS_PROVIDER` |
| Ordering | Not guaranteed. Jobs are queued independently and retried independently |
| Record | Every attempt writes a `WebhookCall` row (status, request body, response code, headers, body), visible in the UI call log |

Retry behaviour by job provider:

- `local` (the default): a failed job is re-submitted immediately, with no backoff, up to
  `BackgroundJob.maxRetries` (default 3) retries. That is up to four attempts in quick
  succession.
- `bullmq`: three attempts in total with exponential backoff starting at one second.
- `inngest`: no retry count is set in this repository; the provider's own default applies. Not
  confirmed here.

After the last attempt nothing further is sent automatically. A user can resend a call from the
UI. Treat delivery as **at-least-once with possible duplicates and reordering**, and as
best-effort: after a receiver outage of more than a few seconds, events are lost unless someone
resends them. The console should reconcile by polling `GET /api/v2/envelope?status=PENDING`
periodically.

Webhooks are looked up at the moment the event fires, by team and by the `enabled` flag.

### Authenticating a delivery

**It is a shared secret sent verbatim in a header. It is not an HMAC.** The sender sets
`X-Documenso-Secret` to the stored secret string and does nothing else: there is no signature
over the body, no timestamp and no nonce (`execute-webhook-call.ts`).

Minimal verification in Node/TypeScript, using a constant-time comparison:

```ts
import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Returns true when the delivery carries the expected shared secret.
 * Both sides are hashed first so the buffers have equal length, which
 * timingSafeEqual requires, and so the comparison does not leak the length.
 */
export function isAuthenticSignDelivery(
  headerValue: string | undefined,
  expectedSecret: string,
): boolean {
  if (!expectedSecret || !headerValue) {
    return false;
  }

  const received = createHash('sha256').update(headerValue, 'utf8').digest();
  const expected = createHash('sha256').update(expectedSecret, 'utf8').digest();

  return timingSafeEqual(received, expected);
}
```

Usage in a handler (framework-neutral):

```ts
const secretHeader = request.headers.get('x-documenso-secret') ?? undefined;

if (!isAuthenticSignDelivery(secretHeader, process.env.SIGN_WEBHOOK_SECRET ?? '')) {
  return new Response('Unauthorized', { status: 401 });
}

const delivery = JSON.parse(await request.text());
// Respond 2xx within 10 seconds; do slow work after acknowledging.
```

Security implications of this design:

- **TLS is the only protection.** The secret travels in every request. Use an `https://`
  receiver URL only. The schema does not force HTTPS, so this is on the operator.
- **No integrity guarantee.** The body is not signed. A party that learns the secret can forge
  any event for any envelope. Do not act on the payload alone for anything that matters: on
  `DOCUMENT_COMPLETED`, call `GET /api/v2/envelope/{envelopeId}` with the API token and trust
  that response.
- **Replay is possible.** There is no timestamp or nonce to reject an old capture.
- **Handle deliveries idempotently.** There is no event ID, so key on
  `event + payload.envelopeId` (add the recipient ID and status for per-recipient events) and
  make repeated processing a no-op. Do not rely on arrival order; apply state from the envelope
  fetched over the API.
- **Rotate the secret.** Use a long random value, unique per webhook. Rotation is a UI edit and
  takes effect on the next delivery; accept both old and new values on the receiver during the
  change.
- **An unset secret sends an empty header.** A receiver that compares against an empty expected
  value would accept anything, which is why the snippet rejects an empty secret.
- The secret is stored in plain text in the `Webhook` table (`secret String?`), not hashed.
  Anyone with database access, or a backup, has it.

### SSRF guard on webhook URLs

Relevant if the console lives on a private network.

- At registration the URL is rejected if its host is literally private or loopback
  (`ZWebhookUrlSchema` with `isPrivateUrl`): `localhost`, `127.0.0.0/8`, `10.0.0.0/8`,
  `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `0.0.0.0`, `::1`, `::`, `fe80:`,
  `fc`/`fd` prefixes, and IPv4-mapped IPv6 forms.
- At delivery `assertNotPrivateUrl` repeats that check and also resolves the host name and
  rejects it if any resolved address is private. A rejected delivery is recorded as a failed
  call with response code 0.
- `NEXT_PRIVATE_WEBHOOK_SSRF_BYPASS_HOSTS` is a comma-separated list of host names or IP
  addresses that skip the **delivery-time** check. It is read once at process start.
- The bypass list is **not** consulted by the registration schema. A literal private IP address
  or `localhost` is refused when the webhook is saved even if it is in the bypass list. A DNS
  name that resolves to a private address passes registration (only the literal host is checked
  there) and then needs the bypass entry to be delivered. So for a private receiver: use a host
  name, and add that exact host name to `NEXT_PRIVATE_WEBHOOK_SSRF_BYPASS_HOSTS`.
- The code describes the guard as best-effort: it does not cover DNS rebinding and fails open on
  DNS lookup errors or a lookup slower than 250 ms.

## 5. Licensed and enterprise-gated features

What the flow above needs and whether it is gated:

| Capability | Gate | Needed by this flow |
| --- | --- | --- |
| API tokens and API v2 calls | None. No licence or claim flag check on token creation or use | yes |
| Webhooks | None. No licence or claim flag check | yes |
| Create, recipients, fields, distribute, download, audit log, certificate | None | yes |
| Document quota | `getServerLimits` returns unlimited when `NEXT_PUBLIC_FEATURE_BILLING_ENABLED` is not `true` | yes |
| Action auth: `globalActionAuth`, recipient `actionAuth` | Organisation claim flag `cfr21`. Without it the request fails with `UNAUTHORIZED` "You do not have permission to set the action auth" | no, do not send these fields |
| Embedded authoring: `POST /embedding/create-presign-token` and the embedding router | Organisation claim flag `embedAuthoring` | no |
| Embedded signing white-label, hide branding | Claim flags `embedSigningWhiteLabel`, `hidePoweredBy`, `allowCustomBranding` | no |
| Custom e-mail domains (`meta.emailId`) | Claim flag `emailDomains` | no |
| Remote/qualified signing (CSC) | Licence flags `instanceCscSigning`, `cscQesSigning` via `assertLicensedFor`, which needs `NEXT_PRIVATE_DOCUMENSO_LICENSE_KEY` | no |
| Authentication portal (SSO) | Claim flag `authenticationPortal` | no |

Recommendations for the console:

- Use only plain API tokens, the envelope routes in section 2, and UI-registered webhooks.
- Never send `globalActionAuth` or `actionAuth`. `accessAuth` is not gated but requires
  recipients to have accounts or 2FA; leave it unset too unless that is wanted.
- Deliver signing links as plain `/sign/{token}` URLs rather than through the embedding
  features.

Code under `packages/ee` is still imported by ungated paths (for example `getServerLimits` in
envelope creation and a CSC helper referenced from `send-document.ts`). Those imports run for
every request but only change behaviour when billing or a qualified signature level is enabled.

## 6. Not available and caveats

Not available through API v2:

- **Webhook management.** No endpoint to create, edit, list or delete webhooks. UI only.
- **API token management.** No public endpoint to create or revoke tokens. UI only.
- **A docs UI.** Only `/api/v2/openapi.json`.
- **A single "download everything" call.** Signed PDFs are per envelope item; the audit log and
  the certificate are separate calls.
- **HMAC-signed webhooks, event IDs, delivery IDs.** See section 4.
- **A lightweight status endpoint.** `envelope.signingStatus` exists as a tRPC route but has no
  `openapi` meta. Use `GET /envelope/{envelopeId}`.

Caveats found while reading the code:

1. **`version=signed` does not check the envelope status.** For a draft or pending envelope the
   stored "signed" data is still the uploaded file, so the call returns HTTP 200 with the
   *unsigned* PDF. Always confirm `status === "COMPLETED"` (or wait for `DOCUMENT_COMPLETED`)
   before downloading and storing a signed copy.
2. **Completion is asynchronous.** The final recipient finishing triggers a seal job;
   `DOCUMENT_SIGNED` arrives before `DOCUMENT_COMPLETED`. Only the latter means the sealed PDF
   and certificate are ready.
3. **HTTP status codes are coarse.** See "Error body shape": expired token is 400, and some
   send-time validation failures are 500. Read `data.appError.code` and `message`.
4. **`envelope/create` returns only `{ id }`.** One extra `GET` is needed for recipient IDs,
   tokens and item IDs. `distribute` does return tokens and signing URLs.
5. **Signing tokens are bearer credentials.** They appear in API responses and in every webhook
   payload. Store and log them accordingly.
6. **Recipient e-mail may be empty** in the schema. The send path only insists on a valid e-mail
   for recipients that have access or action auth. The console should still always supply one.
7. **`DOCUMENT_CANCELLED` also fires on owner deletion** of a document.
8. **The per-IP rate limit** is shared by everything the console sends from one address.
9. **`templateId` on the list call** is declared as a plain number while query-string values
   arrive as strings; unlike `page` and `perPage` it has no coercion in the schema. Whether the
   filter works over HTTP was not exercised here.
10. **Webhook retry timing with the `inngest` job provider** is not defined in this repository.
11. **Outbound calls at start-up.** `apps/remix/server/router.ts` starts a telemetry client
    outside development (disable with `DOCUMENSO_DISABLE_TELEMETRY=true`) and a licence client.
    Not part of the integration surface, noted for operators.

Nothing in this document was verified by running the server. It is a reading of the source; a
smoke test of the flow against a deployed instance is still worthwhile, in particular for
caveats 1, 3 and 9 and for the exact error body.

## 7. API v1

API v1 (`packages/api/v1`, mounted at `/api/v1` through ts-rest) is deprecated. Its OpenAPI
description opens with "API V1 has been deprecated", and its contract marks endpoints
`deprecated: true` with the note that they are "deprecated, but will continue to be supported".
It works on numeric document IDs, predates envelopes and multi-file documents, and uses a
presigned-upload flow. The console should not use it. The same API tokens authenticate both
versions, so nothing needs to change on the token side.

## Appendix: verified against source

Paths are relative to the repository root, at upstream tag `v2.22.0`.

API mounting, authentication, limits, errors:

- `apps/remix/server/router.ts` — mounts `/api/v2`, `/api/v2-beta`, `/api/v1`, `openapi.json`,
  CORS, rate-limit and CSRF middleware; download router mounted before the tRPC handler
- `apps/remix/server/trpc/hono-trpc-open-api.ts` — `openApiTrpcServerHandler`, status mapping in
  `responseMeta`
- `apps/remix/server/csrf-middleware.ts` — API `Authorization` exemption
- `packages/trpc/server/open-api.ts` — `openApiDocument`, base URL, `apiKey` security scheme
- `packages/trpc/server/trpc.ts` — `authenticatedMiddleware`, `TrpcRouteMeta`, `errorFormatter`
- `packages/trpc/utils/openapi-fetch-handler.ts` — JSON, URL-encoded and multipart body parsing
- `node_modules/trpc-to-openapi/dist/cjs/adapters/node-http/core.js` — error body assembly
- `packages/lib/server-only/public-api/get-api-token-by-token.ts` — token lookup, expiry,
  disabled users, organisation limits
- `packages/lib/server-only/public-api/create-api-token.ts` — token format, hashing,
  `MANAGE_TEAM`
- `packages/lib/server-only/auth/hash.ts` — `hashString` (SHA-512)
- `packages/trpc/server/api-token-router/` — session-only token routes
- `apps/remix/app/routes/_authenticated+/t.$teamUrl+/settings.tokens.tsx` — token UI
- `packages/lib/server-only/body-limit/body-limits.ts` — per-route request body limits;
  `body-limit-middleware.ts` — the 413 response
- `packages/lib/server-only/rate-limit/rate-limits.ts` — `apiV2RateLimit`
- `packages/lib/server-only/rate-limit/rate-limit-middleware.ts` — headers and 429 body
- `packages/lib/server-only/rate-limit/assert-organisation-rates-and-limits.ts`,
  `check-organisation-rate-limits.ts`, `check-monthly-quota.ts`
- `packages/lib/errors/app-error.ts` — `AppErrorCode`, `genericErrorCodeToTrpcErrorCodeMap`,
  `toRestAPIError`
- `packages/lib/constants/app.ts` — `API_V2_URL`, `NEXT_PUBLIC_WEBAPP_URL`,
  `APP_DOCUMENT_UPLOAD_SIZE_LIMIT`, `IS_BILLING_ENABLED`

Envelope routes and schemas:

- `packages/trpc/server/envelope-router/router.ts` — route tree
- `packages/trpc/server/envelope-router/create-envelope.types.ts`, `create-envelope.ts` —
  `createEnvelopeMeta`, `ZCreateEnvelopePayloadSchema`, `ZCreateEnvelopeRequestSchema`,
  `createEnvelopeRouteCaller`
- `packages/trpc/utils/zod-form-data.ts` — `zfdFile`, `zodFormData`
- `packages/lib/server-only/document-conversion/index.ts` — `convertToPdf`, accepted MIME types
- `packages/trpc/server/envelope-router/envelope-recipients/create-envelope-recipients.types.ts`
  — `ZCreateEnvelopeRecipientSchema`
- `packages/lib/server-only/recipient/create-envelope-recipients.ts` — `cfr21` check
- `packages/trpc/server/envelope-router/envelope-fields/create-envelope-fields.types.ts` —
  `ZCoordinatePositionSchema`, `ZPlaceholderPositionSchema`
- `packages/lib/types/field.ts` — `ZClampedFieldPositionXSchema` and siblings,
  `ZFieldPageNumberSchema`, `ZFieldSchema`
- `packages/lib/types/field-meta.ts` — `ZEnvelopeFieldAndMetaSchema`,
  `FIELD_SIGNATURE_META_DEFAULT_VALUES`
- `packages/lib/server-only/pdf/insert-field-in-pdf-v1.ts` — percentage to page units, Y inversion
- `packages/trpc/server/envelope-router/distribute-envelope.types.ts`, `distribute-envelope.ts`
- `packages/trpc/server/envelope-router/schema.ts` — `ZRecipientWithSigningUrlSchema`
- `packages/lib/server-only/document/send-document.ts` — preconditions, e-mail decision,
  `DOCUMENT_SENT`
- `packages/lib/types/document-email.ts` — `extractDerivedDocumentEmailSettings`
- `packages/lib/types/document-meta.ts` — `ZDocumentMetaCreateSchema`
- `packages/lib/utils/recipients.ts` — `formatSigningLink`, `getRecipientsWithMissingFields`
- `packages/lib/constants/envelope-expiration.ts` — default expiration period
- `apps/remix/app/routes/_recipient+/sign.$token+/` — the `/sign/{token}` page
- `packages/trpc/server/envelope-router/get-envelope.types.ts`, `get-envelope.ts`
- `packages/lib/types/envelope.ts` — `ZEnvelopeSchema`, `ZEnvelopeManySchema`
- `packages/lib/types/recipient.ts` — `ZEnvelopeRecipientLiteSchema`
- `packages/trpc/server/envelope-router/find-envelopes.types.ts`, `find-envelopes.ts`
- `packages/lib/server-only/envelope/find-envelopes.ts` — team and visibility scoping
- `packages/lib/types/search-params.ts` — `ZFindSearchParamsSchema`, `ZFindResultResponse`
- `packages/trpc/server/envelope-router/find-envelope-audit-logs.types.ts`
- `packages/trpc/server/envelope-router/redistribute-envelope.types.ts`,
  `cancel-envelope.types.ts`
- `apps/remix/server/api/download/download.ts`, `download.types.ts` — the three download routes
- `apps/remix/server/api/files/files.helpers.ts` — `handleEnvelopeItemFileRequest`, version
  handling
- `packages/trpc/server/envelope-router/download-envelope-item.types.ts`,
  `download-envelope-audit-log-pdf.types.ts`, `download-envelope-certificate-pdf.types.ts` —
  OpenAPI declarations for the same paths
- `packages/lib/utils/document.ts` — `isDocumentCompleted`
- `packages/trpc/server/document-router/*.types.ts`, `packages/trpc/server/field-router/router.ts`,
  `packages/trpc/server/recipient-router/router.ts`,
  `packages/trpc/server/template-router/router.ts` — `deprecated: true` on the older routes
- `packages/prisma/schema.prisma` — all enums in section 3, `Webhook`, `WebhookCall`, `ApiToken`

Webhooks:

- `packages/trpc/server/webhook-router/router.ts`, `schema.ts` — session-only routes,
  `ZWebhookUrlSchema`
- `apps/remix/app/routes/_authenticated+/t.$teamUrl+/settings.webhooks._index.tsx`,
  `settings.webhooks.$id._index.tsx` — webhook UI
- `packages/lib/server-only/webhooks/execute-webhook-call.ts` — request, `X-Documenso-Secret`,
  timeout, success test
- `packages/lib/jobs/definitions/internal/execute-webhook.ts`, `execute-webhook.handler.ts` —
  delivery body, `WebhookCall` record, failure throw
- `packages/lib/server-only/webhooks/trigger/trigger-webhook.ts` — one job per webhook
- `packages/lib/server-only/webhooks/get-all-webhooks-by-event-trigger.ts` — team and `enabled`
  filter
- `packages/lib/types/webhook-payload.ts` — `ZWebhookPayloadSchema`,
  `mapEnvelopeToWebhookDocumentPayload`
- `packages/lib/server-only/webhooks/trigger/generate-sample-data.ts` — test payloads
- `packages/lib/universal/webhook/to-friendly-webhook-event-name.ts` — display-only names
- `packages/lib/server-only/webhooks/assert-webhook-url.ts`, `is-private-url.ts` — SSRF guard,
  `NEXT_PRIVATE_WEBHOOK_SSRF_BYPASS_HOSTS`
- `packages/lib/utils/timeout.ts` — `fetchWithTimeout`
- `packages/lib/jobs/client/client.ts`, `local.ts`, `bullmq.ts`, `inngest.ts` — job providers
  and retries
- Event trigger sites: `packages/lib/server-only/envelope/create-envelope.ts`,
  `duplicate-envelope.ts`, `update-envelope.ts`;
  `packages/lib/server-only/document/send-document.ts`, `viewed-document.ts`,
  `complete-document-with-token.ts`, `cancel-document.ts`, `delete-document.ts`,
  `resend-document.ts`;
  `packages/lib/jobs/definitions/internal/seal-document.handler.ts`,
  `process-recipient-expired.handler.ts`, `process-signing-reminder.handler.ts`;
  `packages/lib/server-only/template/create-document-from-template.ts`,
  `create-document-from-direct-template.ts`, `delete-template.ts`

Licensing:

- `packages/lib/server-only/license/assert-licensed-for.ts`, `license-client.ts`
- `packages/lib/types/license.ts` — `ZLicenseClaimSchema`
- `packages/lib/types/subscription.ts` — claim flags, `internalClaims`
- `packages/ee/server-only/limits/server.ts`, `constants.ts` — `getServerLimits`,
  `SELFHOSTED_PLAN_LIMITS`
- `packages/lib/server-only/envelope/create-envelope.ts`, `update-envelope.ts` — `cfr21` checks
- `packages/trpc/server/embedding-router/create-embedding-presign-token.ts` — `embedAuthoring`
- `packages/ee/server-only/signing/csc/transport.ts` — `assertLicensedFor('instanceCscSigning')`

API v1:

- `packages/api/hono.ts`, `packages/api/v1/openapi.ts`, `packages/api/v1/contract.ts`
