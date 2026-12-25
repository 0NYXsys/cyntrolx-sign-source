import { APP_DOCUMENT_UPLOAD_SIZE_LIMIT } from '@documenso/lib/constants/app';
import { resolveRequestBodyLimit } from '@documenso/lib/server-only/body-limit/body-limits';
import { prisma } from '@documenso/prisma';
import { seedUser } from '@documenso/prisma/seed/users';
import { expect, type Page, test } from '@playwright/test';

import { apiSignin } from '../fixtures/authentication';
import { getEnvelopeItemDropzoneInput } from '../fixtures/envelope-editor';
import { buildPaddedPdf } from '../fixtures/padded-pdf';

const MIB = 1024 * 1024;

// The most file data one upload request may carry.
const UPLOAD_LIMIT_BYTES = APP_DOCUMENT_UPLOAD_SIZE_LIMIT * MIB;

const REQUEST_LIMIT_BYTES = resolveRequestBodyLimit({
  method: 'POST',
  path: '/api/trpc/envelope.create',
  contentType: 'multipart/form-data',
});

const UPLOAD_PROCEDURE_PATTERN = /\/api\/trpc\/(envelope\.create|envelope\.item\.createMany)(?:\?|$)/;
const EDITOR_URL_PATTERN = /\/documents\/([^/?]+)\/edit/;

const pdf = (name: string, size: number) => ({ name, mimeType: 'application/pdf', buffer: buildPaddedPdf(size) });

type UploadResponse = { procedure: string; status: number };

/**
 * Records the upload requests the page sends, by tRPC procedure.
 */
const recordUploads = (page: Page) => {
  const uploads: UploadResponse[] = [];

  page.on('response', (response) => {
    const match = response.url().match(UPLOAD_PROCEDURE_PATTERN);

    if (match) {
      uploads.push({ procedure: match[1], status: response.status() });
    }
  });

  return uploads;
};

// The documents page also has the legacy upload button, with its own input.
const getUploadInput = (page: Page) =>
  page.getByRole('button', { name: 'Upload Document' }).getByTestId('document-upload-input');

const getEnvelopeIdFromUrl = (page: Page) => {
  const envelopeId = page.url().match(EDITOR_URL_PATTERN)?.[1];

  if (!envelopeId) {
    throw new Error(`Not on an envelope editor page: ${page.url()}`);
  }

  return envelopeId;
};

const getItemTitles = async (envelopeId: string) => {
  const items = await prisma.envelopeItem.findMany({
    where: { envelopeId },
    orderBy: { order: 'asc' },
  });

  return items.map((item) => item.title);
};

test.describe.configure({
  mode: 'parallel',
});

test.describe('Uploading several files', () => {
  test('sends files that are too large for one request in several requests', async ({ page }) => {
    const { user, team } = await seedUser();

    await apiSignin({ page, email: user.email, redirectPath: `/t/${team.url}/documents` });

    const uploads = recordUploads(page);

    const files = [
      pdf('first.pdf', UPLOAD_LIMIT_BYTES * 0.4),
      pdf('second.pdf', UPLOAD_LIMIT_BYTES * 0.5),
      pdf('third.pdf', UPLOAD_LIMIT_BYTES * 0.6),
    ];

    // Together they are more than one request may carry.
    expect(files.reduce((total, file) => total + file.buffer.length, 0)).toBeGreaterThan(REQUEST_LIMIT_BYTES);

    await getUploadInput(page).setInputFiles(files);

    await page.waitForURL(EDITOR_URL_PATTERN, { timeout: 60_000 });

    const envelopeId = getEnvelopeIdFromUrl(page);

    await expect.poll(async () => getItemTitles(envelopeId)).toEqual(['first.pdf', 'second.pdf', 'third.pdf']);

    // The first two fit in one request, the third goes in a second one.
    expect(uploads).toEqual([
      { procedure: 'envelope.create', status: 200 },
      { procedure: 'envelope.item.createMany', status: 200 },
    ]);

    // Adding more large files in the editor splits them the same way.
    await getEnvelopeItemDropzoneInput(page).setInputFiles([
      pdf('fourth.pdf', UPLOAD_LIMIT_BYTES * 0.6),
      pdf('fifth.pdf', UPLOAD_LIMIT_BYTES * 0.6),
    ]);

    await expect
      .poll(async () => getItemTitles(envelopeId), { timeout: 60_000 })
      .toEqual(['first.pdf', 'second.pdf', 'third.pdf', 'fourth.pdf', 'fifth.pdf']);

    expect(uploads.slice(2)).toEqual([
      { procedure: 'envelope.item.createMany', status: 200 },
      { procedure: 'envelope.item.createMany', status: 200 },
    ]);
  });

  test('names a file that is larger than the limit', async ({ page }) => {
    const { user, team } = await seedUser();

    await apiSignin({ page, email: user.email, redirectPath: `/t/${team.url}/documents` });

    const uploads = recordUploads(page);

    const tooLarge = UPLOAD_LIMIT_BYTES + MIB;

    await getUploadInput(page).setInputFiles({
      name: 'too-large.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.alloc(tooLarge),
    });

    await expect(
      page.getByText(
        `"too-large.pdf" is ${(tooLarge / MIB).toFixed(1)} MB. Files can be up to ${APP_DOCUMENT_UPLOAD_SIZE_LIMIT} MB.`,
        { exact: true },
      ),
    ).toBeVisible();

    expect(uploads).toEqual([]);
  });

  test('uploads the files that fit when a dropped file is too large', async ({ page }) => {
    const { user, team } = await seedUser();

    await apiSignin({ page, email: user.email, redirectPath: `/t/${team.url}/documents` });

    const uploads = recordUploads(page);

    const tooLarge = UPLOAD_LIMIT_BYTES + MIB;

    const files = [
      { name: 'fits.pdf', base64: buildPaddedPdf(UPLOAD_LIMIT_BYTES * 0.5).toString('base64') },
      { name: 'too-large.pdf', base64: Buffer.alloc(tooLarge).toString('base64') },
    ];

    // Drop the files on the page, the way a person drags them from their desktop.
    const dataTransfer = await page.evaluateHandle((droppedFiles) => {
      const transfer = new DataTransfer();

      for (const { name, base64 } of droppedFiles) {
        const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));

        transfer.items.add(new File([bytes], name, { type: 'application/pdf' }));
      }

      return transfer;
    }, files);

    await page.getByRole('heading', { name: 'Documents' }).dispatchEvent('drop', { dataTransfer });

    await expect(
      page.getByText(
        `"too-large.pdf" is ${(tooLarge / MIB).toFixed(1)} MB. Files can be up to ${APP_DOCUMENT_UPLOAD_SIZE_LIMIT} MB.`,
        { exact: true },
      ),
    ).toBeVisible();

    await page.waitForURL(EDITOR_URL_PATTERN, { timeout: 60_000 });

    await expect.poll(async () => getItemTitles(getEnvelopeIdFromUrl(page))).toEqual(['fits.pdf']);

    expect(uploads).toEqual([{ procedure: 'envelope.create', status: 200 }]);
  });
});
