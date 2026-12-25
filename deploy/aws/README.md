# CyntrolX Sign on AWS (CloudFormation)

`cyntrolx-sign.yaml` creates one stack in eu-central-1: one ECS Fargate service behind an
internet-facing ALB, RDS PostgreSQL, a private S3 bucket, generated Secrets Manager secrets,
a log group and least-privilege IAM. It follows the conventions of the `cyntrolx-*` stacks in
`ops/aws/cloudformation` (foundation exports for VPC, subnets and KMS key, `Project=cyntrolx`
tags, `<stack>-*` names, `/ecs/<stack>` logs, Container Insights, snapshot on delete). The
header of the template has the prerequisites and an example `aws cloudformation deploy`
command. It has not been deployed; `cfn-lint` 1.60 passes with no findings.

## Resources

| Logical ID | Type | Notes |
| --- | --- | --- |
| `DbPasswordSecret`, `NextAuthSecret` | Secrets Manager secret | Generated (40 and 64 characters, no punctuation), encrypted with the CMK. Values are never output or printed. |
| `EncryptionKeySecret`, `EncryptionSecondaryKeySecret` | Secrets Manager secret | Generated; `Retain` on delete, since losing them makes encrypted database fields unreadable. |
| `AlbSg`, `TaskSg`, `TaskFromAlb`, `DbSg` | Security groups | Internet (or a prefix list) -> ALB 80/443; ALB -> task 3000; task -> RDS 5432. Own groups, no path to the platform's database or Redis. |
| `DbSubnetGroup`, `Database` | RDS PostgreSQL 16 | Private subnets, encrypted with the CMK, `rds.force_ssl` (default parameter group), 7-day backups, snapshot on delete/replace, optional deletion protection. |
| `DocumentsBucket`, `DocumentsBucketPolicy` | S3 | Private, owner-enforced, versioned, SSE-S3, TLS-only policy, CORS for the hostname (presigned uploads and downloads), noncurrent versions expire after 30 days; `Retain` on delete. |
| `LogGroup` | CloudWatch Logs | `/ecs/<stack>`, retention parameter. |
| `Cluster` | ECS cluster | Container Insights on. |
| `ExecutionRole` | IAM role | ECR pull and logs (managed policy) plus `GetSecretValue` on exactly the seven secrets and `kms:Decrypt` on the CMK via Secrets Manager only. Not visible to the app. |
| `TaskRole` | IAM role | The app's only AWS permissions: get/put/delete objects and list on its own bucket. No SES API, no KMS, no other bucket. |
| `TaskDef` | ECS task definition | One container, port 3000, all settings as environment, secrets injected by ECS (the DB password, app secrets, SMTP password, OIDC client secret, and the two keys of the signing-certificate secret). No URL containing a password exists anywhere. |
| `Alb`, `TargetGroup`, `HttpListener`, `HttpsListener` | ALB | HTTP -> HTTPS 301, TLS 1.2/1.3 policy, invalid headers dropped, health check `GET /api/health` expecting 200. |
| `Service` | ECS service | Private subnets, no public IP, circuit breaker with rollback, 180 s health-check grace (migrations run at start). |

Outputs: ALB DNS name, service, cluster, bucket, DB endpoint, log group and the four
generated secrets' ARNs (ARNs only).

Not created by the stack: DNS records, the ACM certificate, the ECR repository and image,
the SES identity and SMTP credentials, and three secrets you create first (SES SMTP
password, OIDC client secret, signing certificate as `{"p12_base64", "passphrase"}`; see
`docs/cyntrolx/signing.md`).

## Parameters

| Parameter | Default | Purpose |
| --- | --- | --- |
| `Hostname` | required | Public host, e.g. `sign.cyntrolx.com`. App URL, OIDC redirect URI and bucket CORS origin. |
| `CertificateArn` | required | ISSUED ACM certificate in eu-central-1 for the hostname. |
| `AlbIngressPrefixListId` | empty (open) | Restrict 80/443 to a prefix list, e.g. Cloudflare ranges when proxied. |
| `VpcId`, `PublicSubnetIds`, `PrivateSubnetIds`, `KmsKeyArn` | empty | Existing VPC, subnets (two AZs; private ones need NAT egress) and CMK. Empty uses the foundation stack exports `cyntrolx-vpc`, `cyntrolx-public-subnets`, `cyntrolx-private-subnets`, `cyntrolx-kms-arn`. Pass all four to deploy elsewhere. |
| `ImageUri` | required | ECR image, pinned by tag or digest. |
| `CpuArchitecture` | `X86_64` | Must match the image (`ARM64` is about 20% cheaper on Fargate). |
| `DesiredCount` | 1 | Tasks. See the migration note on the `Service` resource before going above 1. |
| `TaskCpu`, `TaskMemory` | 1024, 2048 | Fargate size. |
| `LogRetentionDays` | 30 | Log retention. |
| `DeletionProtection` | `false` | Set `true` on the RDS instance and ALB after the first successful deploy. |
| `DbInstanceClass`, `DbAllocatedStorage`, `DbMaxAllocatedStorage`, `DbEngineVersion` | `db.t4g.micro`, 20, 100, `16.15` | Database size and version. |
| `SmtpHost`, `SmtpPort` | `email-smtp.eu-central-1.amazonaws.com`, 587 | SES SMTP endpoint. |
| `SmtpUsername`, `SmtpPasswordSecretArn` | required | SES SMTP credentials (user name is an access key ID; password in a secret). |
| `SmtpFromName`, `SmtpFromAddress` | `CyntrolX Sign`, required | Sender; the address must be on a verified SES identity, out of the sandbox. |
| `OidcWellKnownUrl`, `OidcClientId`, `OidcClientSecretArn`, `OidcProviderLabel` | required, required, required, `CyntrolX` | The only sign-in. |
| `OidcTenantClaim`, `OidcTenantNameClaim`, `OidcTenantRoleClaim` | `tenant`, `tenant_name`, empty | Tenant provisioning; the tenant claim is required for sign-in. |
| `SigningCertSecretArn` | required | JSON secret with `p12_base64` and `passphrase`. |
| `TimestampAuthorityUrls` | empty | RFC 3161 TSA URLs, comma-separated. |
| `SourceUrl` | empty | Public source URL for the AGPL "Source" link. Empty: `https://github.com/0NYXsys/cyntrolx-sign-source`. Set it when the deployed build differs from that repository. |

Fixed in the task definition: OIDC-only sign-in (email/password, Google, Microsoft and
passkey sign-in off), billing off, no licence key, no PostHog key, telemetry off, local
signing transport, in-process jobs.

## Cost drivers

Rough monthly figures for eu-central-1 on-demand list prices with the defaults, one task,
low traffic. Check with the AWS Pricing Calculator before relying on them.

| Item | Driver | Approx. USD/month |
| --- | --- | --- |
| Fargate | 1 vCPU, 2 GB, x86, 730 h (`TaskCpu`, `TaskMemory`, `DesiredCount`, `CpuArchitecture`) | 40-45 |
| ALB | hourly charge plus LCUs (traffic, new connections) | 20-25 |
| RDS | `db.t4g.micro` single-AZ plus 20 GB gp3; backups up to the DB size are free | 15-20 |
| NAT gateway | Shared with the foundation stack; per-GB processing for ECR pulls, SMTP, OIDC, TSA traffic | usage |
| Secrets Manager | 7 secrets at 0.40 each, API calls negligible | ~3 |
| CloudWatch | Log ingestion and storage (`LogRetentionDays`), Container Insights metrics | 3-10 |
| S3 | Document storage (versioned; old versions kept 30 days) and requests | under 5 for tens of GB |
| SES | 0.10 per 1,000 e-mails | usage |
| KMS | Existing CMK; decrypt requests at task start | negligible |

Baseline: roughly 85-110 USD per month before traffic. Biggest levers: `CpuArchitecture=ARM64`,
a smaller task (512 CPU / 1024 MB is enough for light use), Container Insights off, and
sharing an ALB (not possible with the platform ALB, which only admits CloudFront).

## Operating notes

- First deploy: `DesiredCount=0` lets the stack settle; raise it once secrets and DNS are in
  place. Then point the hostname at `AlbDnsName` (CNAME) and register
  `https://<Hostname>/api/auth/callback/oidc` at the provider.
- Migrations run in every task at start. Ship backward-compatible migrations, or scale to one
  task for a breaking one (details in the template comment on `Service`).
- Upgrading: push a new image tag, update `ImageUri`, deploy. RDS minor versions update
  automatically in the maintenance window.
- Backups: RDS automated backups (7 days) and S3 versioning. The two encryption-key secrets
  must be backed up with the database; a restored database is unreadable without them.
