import { createApiToken } from '@documenso/lib/server-only/public-api/create-api-token';
import { nanoid } from '@documenso/lib/universal/id';
import { prisma } from '@documenso/prisma';
import { seedUser } from '@documenso/prisma/seed/users';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { DocumentStatus, FieldType, Role, SigningStatus } from '@prisma/client';

import { type ApiSeedContext, apiSeedPendingDocument } from '../fixtures/api-seeds';
import { type ConsoleIdentity, startMockConsoleOidc } from './fixtures/mock-console-oidc';

/**
 * CyntrolX Sign access model end to end: only console platform administrators
 * (`cx_platform_admin: true`) author and send; everyone else is a recipient.
 *
 * Needs the server started with the default access rule (no
 * CYNTROLX_SIGN_ADMIN_ONLY_AUTHORING=false) and its OIDC provider pointed at
 * this file's mock console, e.g.
 *   NEXT_PRIVATE_OIDC_WELL_KNOWN=http://127.0.0.1:59210/.well-known/openid-configuration
 *   NEXT_PRIVATE_OIDC_CLIENT_ID=cyntrolx-sign-e2e  NEXT_PRIVATE_OIDC_CLIENT_SECRET=<any>
 *   NEXT_PRIVATE_OIDC_PROVIDER_LABEL=CyntrolX  NEXT_PRIVATE_OIDC_TENANT_CLAIM=tenant
 * The Playwright process must see the same variables (see docs/cyntrolx/access-control.md).
 */
const WELL_KNOWN = process.env.NEXT_PRIVATE_OIDC_WELL_KNOWN ?? '';
const CLIENT_ID = process.env.NEXT_PRIVATE_OIDC_CLIENT_ID ?? '';
const CLIENT_SECRET = process.env.NEXT_PRIVATE_OIDC_CLIENT_SECRET ?? '';
const PROVIDER_LABEL = process.env.NEXT_PRIVATE_OIDC_PROVIDER_LABEL || 'OIDC';

const isConfigured =
  process.env.CYNTROLX_SIGN_ADMIN_ONLY_AUTHORING !== 'false' &&
  WELL_KNOWN.startsWith('http://127.0.0.1:') &&
  CLIENT_ID.length > 0 &&
  CLIENT_SECRET.length > 0;

test.describe.configure({ mode: 'serial' });

test.skip(!isConfigured, 'Needs the access rule on and OIDC pointed at the mock console (see the file header).');

const run = nanoid(8)
  .toLowerCase()
  .replace(/[^a-z0-9]/g, 'x');

const member: ConsoleIdentity = {
  sub: `cx-user-member-${run}`,
  email: `member-${run}@sign-e2e.cyntrolx.com`,
  name: 'Mara Member',
  tenant: `acme-${run}`,
  tenant_name: 'Acme Workspace',
  // Workspace roles must never grant Sign admin powers.
  tenant_role: 'admin',
  roles: ['owner', 'admin'],
  cx_platform_admin: false,
};

const admin: ConsoleIdentity = {
  sub: `cx-user-admin-${run}`,
  email: `admin-${run}@sign-e2e.cyntrolx.com`,
  name: 'Ada Admin',
  tenant: `cyntrolx-${run}`,
  tenant_name: 'CyntrolX',
  cx_platform_admin: true,
};

const documentTitle = `Engagement letter ${run}`;

let mock: Awaited<ReturnType<typeof startMockConsoleOidc>>;
let adminApiToken = '';

test.beforeAll(async () => {
  mock = await startMockConsoleOidc({
    port: Number(new URL(WELL_KNOWN).port),
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
  });
});

test.afterAll(async () => {
  await mock?.close();
});

const signInWithConsole = async (browser: Browser, baseURL: string, identity: ConsoleIdentity) => {
  mock.setIdentity(identity);

  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();

  await page.goto('/signin');
  await page.getByRole('button', { name: PROVIDER_LABEL }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/signin') && !url.pathname.startsWith('/api/'));

  return { context, page };
};

const getRoles = async (email: string) =>
  (await prisma.user.findFirstOrThrow({ where: { email }, select: { roles: true } })).roles;

const getTenantTeam = async (tenant: string) =>
  prisma.team.findFirstOrThrow({ where: { organisation: { oidcTenant: { tenant } } } });

const trpc = async (page: Page, type: 'query' | 'mutation', path: string, input: unknown = {}) => {
  const origin = new URL(page.url()).origin;

  if (type === 'query') {
    return await page.request.get(`/api/trpc/${path}?input=${encodeURIComponent(JSON.stringify({ json: input }))}`);
  }

  return await page.request.post(`/api/trpc/${path}`, { data: { json: input }, headers: { origin } });
};

const AUTHORING_PROCEDURES: Array<['query' | 'mutation', string]> = [
  ['mutation', 'document.create'],
  ['mutation', 'envelope.create'],
  ['mutation', 'envelope.use'],
  ['mutation', 'envelope.distribute'],
  ['mutation', 'envelope.redistribute'],
  ['mutation', 'envelope.duplicate'],
  ['mutation', 'envelope.recipient.createMany'],
  ['mutation', 'template.createTemplate'],
  ['mutation', 'template.createDocumentFromTemplate'],
  ['mutation', 'template.createTemplateDirectLink'],
  ['mutation', 'template.uploadBulkSend'],
  ['mutation', 'embeddingPresign.createEmbeddingPresignToken'],
  ['mutation', 'apiToken.create'],
  ['mutation', 'webhook.createWebhook'],
  ['mutation', 'team.create'],
  ['mutation', 'team.settings.update'],
  ['mutation', 'organisation.create'],
  ['mutation', 'organisation.settings.update'],
  ['mutation', 'organisation.member.invite.createMany'],
  ['mutation', 'folder.createFolder'],
  ['mutation', 'profile.deleteAccount'],
  ['query', 'document.findDocumentsInternal'],
  ['query', 'envelope.find'],
  ['query', 'template.findTemplates'],
  ['query', 'apiToken.getMany'],
  ['query', 'webhook.getTeamWebhooks'],
  ['query', 'organisation.getMany'],
];

/** Signs the single SIGNATURE field of a v2 envelope through the signing page. */
const signAsRecipient = async (
  page: Page,
  token: string,
  field: { positionX: unknown; positionY: unknown; width: unknown; height: unknown },
) => {
  await page.goto(`/sign/${token}`);

  await expect(page.locator('img[data-page-number]').first()).toBeVisible({ timeout: 30_000 });

  const canvas = page.locator('.konva-container canvas').first();
  await expect(canvas).toBeVisible({ timeout: 30_000 });

  await page.getByTestId('signature-pad-dialog-button').click();
  await page.getByRole('tab', { name: 'Type' }).click();
  await page.getByTestId('signature-pad-type-input').fill('Signature');
  await page.getByRole('button', { name: 'Next' }).click();

  const box = await canvas.boundingBox();

  if (!box) {
    throw new Error('Canvas bounding box not found');
  }

  const x = (Number(field.positionX) / 100) * box.width + ((Number(field.width) / 100) * box.width) / 2;
  const y = (Number(field.positionY) / 100) * box.height + ((Number(field.height) / 100) * box.height) / 2;

  await canvas.click({ position: { x, y } });
  await expect(page.getByText('0 Fields Remaining').first()).toBeVisible({ timeout: 10_000 });

  await page.getByRole('button', { name: 'Complete' }).click();
  await expect(page.getByRole('heading', { name: 'Are you sure?' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign' }).click();

  await page.waitForURL(`/sign/${token}/complete`);
  await expect(page.getByText('Document Signed')).toBeVisible();
};

test('[CYNTROLX ACCESS]: a console member is a plain user, sees only the inbox and is refused every authoring route', async ({
  browser,
  baseURL,
}) => {
  const { context, page } = await signInWithConsole(browser, baseURL!, member);

  await expect(page).toHaveURL(/\/inbox$/);
  expect(await getRoles(member.email)).toEqual([Role.USER]);

  await expect(page.getByRole('heading', { name: 'Documents to sign' })).toBeVisible();
  await expect(page.getByText('Documents are sent to you by CyntrolX')).toBeVisible();
  await expect(page.getByTestId('recipient-header')).toBeVisible();
  await expect(page.getByTestId('menu-switcher')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Templates' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Documents', exact: true })).toHaveCount(0);

  const team = await getTenantTeam(member.tenant);

  for (const path of [
    `/t/${team.url}/documents`,
    `/t/${team.url}/templates`,
    `/t/${team.url}/settings/tokens`,
    `/t/${team.url}/settings/webhooks`,
    '/settings/organisations',
    '/admin',
    '/',
  ]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/inbox$/);
  }

  await page.goto('/settings/profile');
  await expect(page).toHaveURL(/\/settings\/profile$/);
  await expect(page.getByRole('button', { name: 'Delete Account' })).toHaveCount(0);

  for (const [type, path] of AUTHORING_PROCEDURES) {
    const res = await trpc(page, type, path);

    expect(res.status(), path).toBe(403);
    expect(JSON.stringify(await res.json()), path).toContain('Only CyntrolX administrators can do this');
  }

  for (const path of ['document.inbox.getCount', 'document.inbox.find']) {
    expect((await trpc(page, 'query', path)).status(), path).toBe(200);
  }

  const origin = new URL(page.url()).origin;

  const upload = await page.request.post('/api/files/upload-pdf', {
    headers: { origin },
    multipart: {
      file: { name: 'contract.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') },
    },
  });
  expect(upload.status()).toBe(403);

  const ai = await page.request.post('/api/ai/detect-recipients', { headers: { origin }, data: {} });
  expect(ai.status()).toBe(403);

  // A token held by a non-admin (minted directly in the database: the UI and API refuse to create one).
  const { token: memberToken } = await createApiToken({
    userId: (await prisma.user.findFirstOrThrow({ where: { email: member.email } })).id,
    teamId: team.id,
    tokenName: 'member',
    expiresIn: null,
  });

  expect((await page.request.get('/api/v1/documents', { headers: { Authorization: memberToken } })).status()).toBe(403);
  expect(
    (
      await page.request.post('/api/v2/envelope/create', {
        headers: { Authorization: `Bearer ${memberToken}` },
        multipart: { payload: JSON.stringify({ title: 'x', type: 'DOCUMENT' }) },
      })
    ).status(),
  ).toBe(403);
  expect(
    (await page.request.get('/api/v2/envelope', { headers: { Authorization: `Bearer ${memberToken}` } })).status(),
  ).toBe(403);

  await context.close();
});

test('[CYNTROLX ACCESS]: a platform administrator authors and sends to the member', async ({
  browser,
  baseURL,
  request,
}) => {
  const { context, page } = await signInWithConsole(browser, baseURL!, admin);

  expect(await getRoles(admin.email)).toEqual([Role.USER, Role.ADMIN]);
  await expect(page).not.toHaveURL(/\/inbox$/);
  await expect(page.getByTestId('menu-switcher')).toBeVisible();

  const adminUser = await prisma.user.findFirstOrThrow({ where: { email: admin.email } });
  const adminTeam = await getTenantTeam(admin.tenant);

  const created = await trpc(page, 'mutation', 'apiToken.create', {
    teamId: adminTeam.id,
    tokenName: 'e2e-admin',
    expirationDate: null,
  });
  expect(created.status()).toBe(200);

  adminApiToken = (await created.json()).result.data.json.token;

  const { distributeResult } = await apiSeedPendingDocument(request, {
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
    context: { user: adminUser, team: adminTeam, token: adminApiToken } as ApiSeedContext,
    title: documentTitle,
    recipients: [{ email: member.email, name: member.name, role: 'SIGNER' }],
    fieldsPerRecipient: [[{ type: FieldType.SIGNATURE, page: 1, positionX: 10, positionY: 10, width: 15, height: 5 }]],
  });

  expect(distributeResult.recipients.map((recipient) => recipient.email)).toEqual([member.email]);

  await context.close();
});

test('[CYNTROLX ACCESS]: the member signs the document from the inbox and sees it signed', async ({
  browser,
  baseURL,
}) => {
  // No cx_platform_admin claim at all: still a plain user.
  const { cx_platform_admin: _omitted, ...memberWithoutClaim } = member;

  const { context, page } = await signInWithConsole(browser, baseURL!, memberWithoutClaim);

  expect(await getRoles(member.email)).toEqual([Role.USER]);

  const envelope = await prisma.envelope.findFirstOrThrow({
    where: { title: documentTitle },
    include: { recipients: true, fields: true },
  });

  const [recipient] = envelope.recipients;
  const [field] = envelope.fields;

  await page.goto('/inbox');

  const row = page.getByRole('row', { name: new RegExp(documentTitle) });
  await expect(row).toBeVisible();
  await expect(row.getByRole('link', { name: 'Sign' })).toHaveAttribute('href', `/sign/${recipient.token}`);

  await signAsRecipient(page, recipient.token, field);

  await expect
    .poll(async () => (await prisma.recipient.findUniqueOrThrow({ where: { id: recipient.id } })).signingStatus)
    .toBe(SigningStatus.SIGNED);

  await expect
    .poll(async () => (await prisma.envelope.findUniqueOrThrow({ where: { id: envelope.id } })).status, {
      timeout: 60_000,
    })
    .toBe(DocumentStatus.COMPLETED);

  await page.goto('/inbox');
  await expect(
    page.getByRole('row', { name: new RegExp(documentTitle) }).getByRole('button', { name: 'Download' }),
  ).toBeVisible();

  await context.close();
});

test('[CYNTROLX ACCESS]: an administrator demoted in the console loses admin at the next sign-in', async ({
  browser,
  baseURL,
}) => {
  const { context, page } = await signInWithConsole(browser, baseURL!, { ...admin, cx_platform_admin: false });

  await expect(page).toHaveURL(/\/inbox$/);
  expect(await getRoles(admin.email)).toEqual([Role.USER]);

  expect((await trpc(page, 'mutation', 'document.create')).status()).toBe(403);
  expect((await page.request.get('/api/v1/documents', { headers: { Authorization: adminApiToken } })).status()).toBe(
    403,
  );

  await context.close();
});

test('[CYNTROLX ACCESS]: signing through a token link without an account is unchanged', async ({
  browser,
  baseURL,
  request,
}) => {
  const { user, team } = await seedUser();

  await prisma.user.update({ where: { id: user.id }, data: { roles: [Role.USER, Role.ADMIN] } });

  const { token } = await createApiToken({
    userId: user.id,
    teamId: team.id,
    tokenName: 'e2e-sender',
    expiresIn: null,
  });

  const guestEmail = `guest-${run}@sign-e2e-external.cyntrolx.com`;

  const { envelope, distributeResult } = await apiSeedPendingDocument(request, {
    context: { user, team, token },
    recipients: [{ email: guestEmail, name: 'Guest Signer', role: 'SIGNER' }],
    fieldsPerRecipient: [[{ type: FieldType.SIGNATURE, page: 1, positionX: 10, positionY: 10, width: 15, height: 5 }]],
  });

  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();

  const [recipient] = distributeResult.recipients;
  const field = envelope.fields.find((candidate) => candidate.type === FieldType.SIGNATURE);

  if (!field) {
    throw new Error('Signature field not found');
  }

  await signAsRecipient(page, recipient.token, field);

  await expect
    .poll(async () => (await prisma.recipient.findFirstOrThrow({ where: { token: recipient.token } })).signingStatus)
    .toBe(SigningStatus.SIGNED);

  await context.close();
});
