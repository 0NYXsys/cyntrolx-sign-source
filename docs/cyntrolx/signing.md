# Signing certificate, timestamps and what a signature is

When the last recipient finishes, a background job seals the completed PDF: it adds the
audit certificate pages and applies one PDF signature (PAdES, `ETSI.CAdES.detached`) made
with the instance's certificate. That seal is what makes later changes detectable. The
individual recipients' signatures are images and field values recorded in the audit log;
they are not separate cryptographic signatures. The user-facing explanation is the in-app
page `/articles/about-signatures`, linked from every footer.

## Certificate transport: local .p12 from a base64 secret

Upstream `local` transport (`packages/signing/transports/local.ts`), unchanged:

| Variable | Meaning |
| --- | --- |
| `NEXT_PRIVATE_SIGNING_TRANSPORT=local` | Default. (`gcloud-hsm` exists upstream and is untested here; `csc` is enterprise-only and off.) |
| `NEXT_PRIVATE_SIGNING_LOCAL_FILE_CONTENTS` | The PKCS#12 file, base64 (one line). Takes precedence over the path. |
| `NEXT_PRIVATE_SIGNING_LOCAL_FILE_PATH` | Alternative: path to a `.p12` file in the container. |
| `NEXT_PRIVATE_SIGNING_PASSPHRASE` | The PKCS#12 passphrase. |
| `NEXT_PRIVATE_SIGNING_REASON` | Reason written into the signature. Default `Signed with CyntrolX Sign`. |
| `NEXT_PUBLIC_SIGNING_CONTACT_INFO` | Contact info in the signature. Default: the app URL. |

On AWS keep the certificate in one Secrets Manager secret with two JSON keys and let ECS
inject them (the CloudFormation template does this):

```json
{ "p12_base64": "<base64 of the .p12, one line>", "passphrase": "<passphrase>" }
```

Without a certificate the app still starts (`/api/health` reports `warning`), but completed
documents cannot be sealed. `GET /api/certificate-status` shows whether the certificate loads.

## Staging: a self-signed certificate

Fine for staging and internal use. A PDF reader will show the seal as valid in integrity but
of unknown identity until the reader trusts the certificate.

```sh
openssl req -x509 -newkey rsa:3072 -sha256 -days 825 -nodes \
  -keyout sign-staging.key -out sign-staging.crt \
  -subj "/CN=CyntrolX Sign Staging Seal/O=CyntrolX/C=AE" \
  -addext "keyUsage=critical,digitalSignature,nonRepudiation" \
  -addext "extendedKeyUsage=1.3.6.1.5.5.7.3.4,1.3.6.1.4.1.311.10.3.12"

openssl rand -base64 24 | tr -d '\n' > passphrase.txt
openssl pkcs12 -export -inkey sign-staging.key -in sign-staging.crt \
  -name "CyntrolX Sign Staging Seal" \
  -keypbe AES-256-CBC -certpbe AES-256-CBC -macalg sha256 \
  -passout file:passphrase.txt -out sign-staging.p12

base64 -i sign-staging.p12 | tr -d '\n' > sign-staging.p12.b64   # macOS; on Linux: base64 -w0
```

Store it without printing it (the file is read by the CLI, nothing reaches the terminal):

```sh
python3 -c 'import json,sys; print(json.dumps({"p12_base64": open("sign-staging.p12.b64").read().strip(), "passphrase": open("passphrase.txt").read().strip()}))' > signing-cert.json
aws secretsmanager create-secret --region eu-central-1 --name cyntrolx-sign/signing-cert \
  --secret-string file://signing-cert.json --query ARN --output text
shred -u signing-cert.json sign-staging.key passphrase.txt 2>/dev/null || rm -P signing-cert.json sign-staging.key passphrase.txt
```

This exact procedure was run locally with OpenSSL 4.1 and the resulting file loads in the
app's signer (`@libpdf/core` `P12Signer`). The extended key usages (e-mail protection,
Microsoft document signing) are the ones commonly set on document-signing certificates; the
app itself does not check them.

Production: use a certificate from a CA (an organisation-validated document-signing
certificate), or keep the self-signed one and give relying parties its fingerprint. A
certificate from a CA on the Adobe Approved Trust List (AATL) shows as trusted in Acrobat
without extra steps; such certificates usually come on an HSM or a cloud signing service,
not as an exportable `.p12`, so they are out of scope for the `local` transport.

## RFC 3161 timestamps

```sh
NEXT_PRIVATE_SIGNING_TIMESTAMP_AUTHORITY=http://timestamp.digicert.com,http://timestamp.sectigo.com
```

- Comma-separated list; one URL is picked at random for each seal.
- When set, the seal gets a timestamp token from the authority, long-term validation data
  (OCSP or CRL responses for the chains) and an archival document timestamp (PAdES B-LTA).
  This proves the seal existed at that time independently of the server clock.
- The app then calls the authority and the OCSP/CRL and AIA URLs in the authority's and the
  signing certificate's chains when sealing. Many TSAs use plain HTTP; the response is signed,
  so that is expected. Allow outbound port 80 and 443.
- If the chosen authority does not answer, the seal step throws and the background job
  runner retries it.
- Unset: the seal carries only the server time.

Checked locally with `http://timestamp.digicert.com`: the sealed PDF carried the seal
(`ETSI.CAdES.detached`, with an embedded timestamp token), a DSS dictionary with validation
data and a document timestamp (`ETSI.RFC3161`); the seal verified with `openssl cms -verify`
against the staging certificate, and changing one byte of the PDF made verification fail.

Choose an authority whose terms fit the volume (free public TSAs rate-limit). For eIDAS
qualified timestamps use a qualified trust service provider's TSA URL; that makes the
timestamp qualified, not the signature.

## What CyntrolX Sign does not provide

Written up for users at `/articles/about-signatures`:

- A simple electronic signature with a tamper-evident seal and an audit trail. Not an
  advanced or qualified electronic signature under eIDAS.
- No identity proofing of signers by a trust service provider; the evidence is e-mail
  delivery of the signing link, optional access checks and the audit log.
- The seal identifies the service, not the signers, and is not Adobe- or EU-trusted unless
  the operator installs such a certificate.
- Qualified signing through a remote signing service (CSC) exists in upstream's enterprise
  code and is not enabled; see [enterprise-features.md](enterprise-features.md).
