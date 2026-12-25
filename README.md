<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/logo-dark.svg">
    <img src=".github/assets/logo-light.svg" alt="CyntrolX Sign" width="420">
  </picture>
</p>

<p align="center" style="margin-top: 20px">
  <p align="center">
  Sign the document. Prove the signature.
  <br>
    <a href="https://cyntrolx.com"><strong>Learn more »</strong></a>
    <br />
    <br />
    <a href="https://cyntrolx.com">Website</a>
    ·
    <a href="https://cyntrolx.com/docs">Documentation</a>
    ·
    <a href="https://github.com/cyntrolx/cyntrolx-sign/issues">Issues</a>
    ·
    <a href="https://github.com/cyntrolx/cyntrolx-sign/releases">Releases</a>
    ·
    <a href="https://trust.cyntrolx.com">Trust Center</a>
    ·
    <a href="https://cyntrolx.com/contact">Contact</a>
  </p>
</p>


<!-- Product screenshot: add .github/assets/preview.png and uncomment.
<div align="center">
  <img src=".github/assets/preview.png" alt="CyntrolX Sign documents dashboard" style="width: 80%;" />
</div>
-->

## About CyntrolX Sign

Signing a document digitally should be fast, verifiable and the default for every agreement. The signature itself is easy. Trust is the hard part: every e-signature adds a provider to your chain of custody, and that provider decides how your documents, identities and audit trails are handled.

CyntrolX Sign makes that provider inspectable. Self-host the full signing pipeline, read every line of code that touches your documents, and give auditors evidence instead of assurances: a sealed PDF, a signer audit trail and a certificate you can verify independently.

Products + practitioners. One connected security practice.

<!--
## Recognition

Add award or launch badges here once they exist.
-->

## Community and next steps

- Try CyntrolX Sign by self-hosting it or by talking to us at [cyntrolx.com](https://cyntrolx.com/contact).
- Tell us what you think in [Discussions](https://github.com/cyntrolx/cyntrolx-sign/discussions).
- Star the repository to help others find it.
- Open detailed [issues](https://github.com/cyntrolx/cyntrolx-sign/issues) to report bugs or propose features.

## Contributing

- CyntrolX Sign is open source. You can read, audit, run and fork the code.
- To report issues or propose changes, read the [contribution guide](https://github.com/cyntrolx/cyntrolx-sign/blob/main/CONTRIBUTING.md).
- For larger changes, open an issue first so scope and ownership are agreed before code is written.

## Contact us

Contact us if you need the Enterprise plan: SSO, data residency, air-gapped deployment, or an expert-led rollout for regulated environments.

<a href="https://cyntrolx.com/contact?interest=CyntrolX%20Sign"><img alt="Talk to an expert" src="https://img.shields.io/badge/Talk%20to%20an%20expert-%E2%86%97-713dff?style=for-the-badge" /></a>

## Tech Stack

<p align="left">
  <a href="https://www.typescriptlang.org"><img src="https://shields.io/badge/TypeScript-3178C6?logo=TypeScript&logoColor=FFF&style=flat-square" alt="TypeScript"></a>
  <a href="https://prisma.io"><img width="122" height="20" src="http://made-with.prisma.io/indigo.svg" alt="Made with Prisma" /></a>
  <a href="https://tailwindcss.com/"><img src="https://img.shields.io/badge/tailwindcss-0F172A?&logo=tailwindcss" alt="Tailwind CSS"></a>
</p>

- [TypeScript](https://www.typescriptlang.org/) - Language
- [React Router v7](https://reactrouter.com/) - Framework
- [Hono](https://hono.dev/) - Server
- [Prisma](https://www.prisma.io/) - ORM
- [Tailwind CSS](https://tailwindcss.com/) - CSS
- [shadcn/ui](https://ui.shadcn.com/) + [Radix UI](https://www.radix-ui.com/) - Component Library
- [react-email](https://react.email/) - Email Templates
- [Lingui](https://lingui.dev/) - Internationalization
- [tRPC](https://trpc.io/) - API
- [@libpdf/core](https://www.npmjs.com/package/@libpdf/core) - PDF Signatures
- [pdf.js](https://mozilla.github.io/pdf.js/) - Viewing PDFs
- [@cantoo/pdf-lib](https://github.com/cantoo-scribe/pdf-lib) - PDF manipulation
- [Stripe](https://stripe.com/) - Payments
- [Biome](https://biomejs.dev/) - Linting & Formatting
- [Playwright](https://playwright.dev/) - E2E Testing

## Local Development

### Requirements

To run CyntrolX Sign locally, you will need

- Node.js (v24 or above)
- PostgreSQL database
- Docker (optional)

### Developer Quickstart

> **Note**: This quickstart assumes you have [Docker](https://docs.docker.com/get-docker/) and [Docker Compose](https://docs.docker.com/compose/) installed.

1. [Fork this repository](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/working-with-forks/about-forks) to your GitHub account, then clone it:

```sh
git clone https://github.com/<your-username>/cyntrolx-sign
```

2. Set up your `.env` file using the recommendations in `.env.example`, or run `cp .env.example .env` to start with the defaults.

3. Run `npm run dx` in the root directory

   - This starts a Postgres database and an Inbucket mail server in Docker.

4. Run `npm run dev` in the root directory

5. Want it even faster? Use

```sh
npm run d
```

#### Access Points for Your Application

1. **App** - http://localhost:3000
2. **Incoming Mail Access** - http://localhost:9000
3. **Database Connection Details**

   - **Port**: 54320
   - **Connection**: Use your preferred database client with the port above.

## Developer Setup

### Manual Setup

Follow the [manual setup guide](https://cyntrolx.com/docs) to configure CyntrolX Sign on your local machine.

### Run in Gitpod

[![Open in Gitpod](https://gitpod.io/button/open-in-gitpod.svg)](https://gitpod.io/#https://github.com/cyntrolx/cyntrolx-sign)

### Run in DevContainer

We support DevContainers for VS Code. [Click here to get started.](https://vscode.dev/redirect?url=vscode://ms-vscode-remote.remote-containers/cloneInVolume?url=https://github.com/cyntrolx/cyntrolx-sign)

<!--
### Video walkthrough

Add a setup walkthrough video link here.
-->

## Docker

Official images are published to [GitHub Container Registry](https://ghcr.io/cyntrolx/cyntrolx-sign) and [Docker Hub](https://hub.docker.com/r/cyntrolx/cyntrolx-sign).

For setup instructions, see the Docker and Docker Compose guides in the [documentation](https://cyntrolx.com/docs).

## Self Hosting

We support Docker, Docker Compose, Kubernetes, manual deployment and air-gapped installs.

For requirements and configuration details, see the [self-hosting documentation](https://cyntrolx.com/docs).

### One-Click Deploys

> [!NOTE]
> Want another provider listed here? [Open an issue](https://github.com/cyntrolx/cyntrolx-sign/issues/new) so the community can signal interest.

<table>
  <tr>
    <td align="center" width="200">
      <a href="https://render.com/deploy?repo=https://github.com/cyntrolx/cyntrolx-sign">
        <img src="https://render.com/images/deploy-to-render-button.svg" alt="Deploy to Render" height="40" />
      </a>
    </td>
    <td align="center" width="200">
      <a href="https://app.koyeb.com/deploy?type=git&repository=github.com/cyntrolx/cyntrolx-sign&branch=main&name=cyntrolx-sign&builder=dockerfile&dockerfile=/docker/Dockerfile">
        <img src="https://www.koyeb.com/static/images/deploy/button.svg" alt="Deploy to Koyeb" height="40" />
      </a>
    </td>
  </tr>
</table>

## Security

If you believe you have found a security vulnerability in CyntrolX Sign, report it privately through [GitHub Security Advisories](https://github.com/cyntrolx/cyntrolx-sign/security/advisories/new). See [SECURITY.md](./SECURITY.md) for scope, and the [CyntrolX Trust Center](https://trust.cyntrolx.com) for our security posture and evidence.

## Troubleshooting

For self-hosted deployments, see the troubleshooting guide in the [documentation](https://cyntrolx.com/docs).

### I'm not receiving any emails when using the developer quickstart.

The developer quickstart runs an [Inbucket](https://inbucket.org/) server in Docker that stores all outgoing email locally.

The web UI is at http://localhost:9000 and the SMTP port is localhost:2500.

### I can't see environment variables in my package scripts.

Wrap your package script with the `with:env` script:

```
npm run with:env -- npm run myscript
```

The same works with `npx` for bin scripts:

```
npm run with:env -- npx myscript
```

This loads environment variables from your `.env` and `.env.local` files.

<!--
## Repo Activity

Generate an embed at https://repobeats.axiom.co for this repository and paste it here.
-->
