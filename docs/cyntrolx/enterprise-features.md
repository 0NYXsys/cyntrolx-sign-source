# Enterprise features: licence boundary

`packages/ee` is not open source. It is licensed by Documenso, Inc. under the commercial
licence in `packages/ee/LICENSE`; `packages/ee/FEATURES` lists what it covers. CyntrolX Sign
carries the directory unmodified because upstream core imports from it (about 50 core files
do, for example the Stripe helpers called only when billing is on, and the CSC cookie readers
on the signing route). The build needs the files; the features stay off at runtime. No file
under `packages/ee` is modified, and no file added by CyntrolX Sign imports `@documenso/ee`.

## How each feature is kept off

| Feature (from FEATURES) | Gate | State in CyntrolX Sign |
| --- | --- | --- |
| Stripe billing module | `NEXT_PUBLIC_FEATURE_BILLING_ENABLED=true` plus Stripe keys | Unset, no Stripe keys. The CloudFormation template sets `NEXT_PUBLIC_FEATURE_BILLING_ENABLED=false` and passes no Stripe variable. The Stripe client in `packages/lib` refuses every request, so no Stripe call can leave the server either way. |
| Organisation authentication portal (per-organisation SSO) | Organisation claim flag `authenticationPortal` | Off: tenant organisations get the `free` claim, which has no flags. The instance-wide OIDC sign-in used here is upstream core, not this feature. |
| Document action re-authentication (passkey, 2FA, password before signing) | Claim flag `cfr21`, enforced in core (`create-envelope.ts`, `*-recipients.ts`) and hidden in the editor | Off (`free` claim). |
| 21 CFR Part 11 mode | Claim flag `cfr21` | Off. |
| E-mail domains | Claim flag `emailDomains` plus `NEXT_PRIVATE_SES_*` | Off; no SES API keys (SES is used only as an SMTP relay). |
| Embed authoring and its white label | Claim flags `embedAuthoring`, `embedAuthoringWhiteLabel` | Off. |
| CSC signing (remote qualified signing) | `NEXT_PRIVATE_SIGNING_TRANSPORT=csc` and `assertLicensedFor('instanceCscSigning')`, which always denies | Transport is `local`. |
| HIPAA, QES flags | Claim flags `hipaa`, `cscQesSigning` | Off. |

Licence: CyntrolX Sign holds no Documenso licence and the licence client has no network code
(see [outbound-connections.md](outbound-connections.md)). It derives the status from the
database, and `assertLicensedFor` denies every licensed feature. `NEXT_PRIVATE_DOCUMENSO_LICENSE_KEY`
is ignored; setting it changes nothing.

## Operator rules

- Do not assign the seeded `enterprise` or `platform` subscription claims (they carry `cfr21`
  and `embedAuthoring`) to any organisation in the admin area, and do not tick flags marked
  enterprise in the claim editor. If it happens, the licence check marks the instance
  `UNAUTHORIZED` and shows a banner to admins.
- Check at any time (expect zero rows):

```sql
SELECT o.url, c.flags
FROM "Organisation" o
JOIN "OrganisationClaim" c ON c.id = o."organisationClaimId"
WHERE c.flags ?| array['emailDomains','embedAuthoring','embedAuthoringWhiteLabel','cfr21','hipaa','authenticationPortal','cscQesSigning']
  AND c.flags::text ~ ':\s*true';
```

- The admin "licence" card links to the in-app notice (`/articles/open-source#enterprise-features`)
  instead of upstream documentation.
