import http from 'node:http';
import { NEXT_PUBLIC_WEBAPP_URL } from '@documenso/lib/constants/app';
import {
  BYTES_PER_MEBIBYTE,
  DEFAULT_REQUEST_BODY_LIMIT,
  MULTIPART_TEXT_FIELD_MAX_LENGTH,
} from '@documenso/lib/constants/request-body-limits';
import { resolveRequestBodyLimit } from '@documenso/lib/server-only/body-limit/body-limits';
import { createEmbeddingPresignToken } from '@documenso/lib/server-only/embedding-presign/create-embedding-presign-token';
import { createApiToken } from '@documenso/lib/server-only/public-api/create-api-token';
import { seedUser } from '@documenso/prisma/seed/users';
import { expect, test } from '@playwright/test';

import { WEBAPP_ORIGIN_HEADERS } from '../fixtures/authentication';
import { buildPaddedPdf } from '../fixtures/padded-pdf';

const WEBAPP_BASE_URL = NEXT_PUBLIC_WEBAPP_URL();

test.describe.configure({
  mode: 'parallel',
});

/**
 * The body that made zod 3 allocate one issue per element on the public
 * signing route: a CHECKBOX value array of strings, padded to `size` bytes.
 */
const buildCheckboxArrayBody = (size: number) => {
  const head = '{"0":{"json":{"token":"not-a-token","fieldId":1,"fieldValue":{"type":"CHECKBOX","value":[';
  const tail = ']}}}}';
  const elementCount = Math.floor((size - head.length - tail.length + 1) / 4);
  const body = head + Array(elementCount).fill('"x"').join(',') + tail;

  return body.padEnd(size, ' ');
};

const createPresignToken = async () => {
  const { user, team } = await seedUser();

  const { token: apiToken } = await createApiToken({
    userId: user.id,
    teamId: team.id,
    tokenName: 'request-body-limit',
    expiresIn: null,
  });

  const { token } = await createEmbeddingPresignToken({ apiToken });

  return token;
};

/**
 * Sends a body without a Content-Length (Transfer-Encoding: chunked), which
 * the Playwright request API cannot do.
 */
const postChunked = async (path: string, size: number) => {
  const url = new URL(path, WEBAPP_BASE_URL);

  return await new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = http.request(
      url,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...WEBAPP_ORIGIN_HEADERS },
      },
      (res) => {
        const chunks: Buffer[] = [];

        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
      },
    );

    req.on('error', reject);

    const chunk = Buffer.alloc(64 * 1024, 0x20);
    let sent = 0;

    const pump = () => {
      while (sent < size) {
        sent += chunk.length;

        if (!req.write(chunk)) {
          req.once('drain', pump);
          return;
        }
      }

      req.end();
    };

    pump();
  });
};

test.describe('Request body limit', () => {
  test('rejects an oversized JSON body on a public tRPC route with 413', async ({ request }) => {
    const res = await request.post(`${WEBAPP_BASE_URL}/api/trpc/envelope.field.sign?batch=1`, {
      headers: { ...WEBAPP_ORIGIN_HEADERS, 'content-type': 'application/json' },
      data: buildCheckboxArrayBody(5 * BYTES_PER_MEBIBYTE),
    });

    expect(res.status()).toBe(413);
    expect(await res.json()).toMatchObject({ error: 'Payload Too Large', maxSize: DEFAULT_REQUEST_BODY_LIMIT });
  });

  test('still accepts a signature-sized body on the public signing route', async ({ request }) => {
    const res = await request.post(`${WEBAPP_BASE_URL}/api/trpc/envelope.field.sign?batch=1`, {
      headers: { ...WEBAPP_ORIGIN_HEADERS, 'content-type': 'application/json' },
      data: JSON.stringify({
        0: {
          json: {
            token: 'not-a-token',
            fieldId: 1,
            fieldValue: { type: 'SIGNATURE', value: `data:image/png;base64,${'A'.repeat(900 * 1024)}` },
          },
        },
      }),
    });

    // Reaches tRPC, which rejects the unknown token.
    expect(res.status()).not.toBe(413);
    expect(res.status()).toBeLessThan(500);
  });

  test('rejects an oversized chunked body with 413', async () => {
    const res = await postChunked('/api/trpc/envelope.field.sign?batch=1', 3 * BYTES_PER_MEBIBYTE);

    expect(res.status).toBe(413);
    expect(JSON.parse(res.body)).toMatchObject({ error: 'Payload Too Large' });
  });

  test('accepts a PDF above the default limit on the upload route', async ({ request }) => {
    const presignToken = await createPresignToken();
    const pdf = buildPaddedPdf(DEFAULT_REQUEST_BODY_LIMIT + 512 * 1024);

    const res = await request.post(`${WEBAPP_BASE_URL}/api/files/upload-pdf`, {
      headers: { Authorization: `Bearer ${presignToken}` },
      multipart: {
        file: { name: 'large.pdf', mimeType: 'application/pdf', buffer: pdf },
      },
    });

    expect(res.status(), await res.text()).toBe(200);
  });

  test('rejects an upload above one maximum-size document', async ({ request }) => {
    const uploadLimit = resolveRequestBodyLimit({
      method: 'POST',
      path: '/api/files/upload-pdf',
      contentType: 'multipart/form-data',
    });

    const res = await request.post(`${WEBAPP_BASE_URL}/api/files/upload-pdf`, {
      headers: { Authorization: 'Bearer not-a-token' },
      multipart: {
        file: { name: 'huge.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(uploadLimit + 1) },
      },
    });

    expect(res.status()).toBe(413);
  });

  test('keeps the default limit for JSON bodies on upload routes', async ({ request }) => {
    const res = await request.post(`${WEBAPP_BASE_URL}/api/v2-beta/envelope/create`, {
      headers: { Authorization: 'Bearer not-a-token', 'content-type': 'application/json' },
      data: JSON.stringify({ payload: 'x'.repeat(2 * BYTES_PER_MEBIBYTE) }),
    });

    expect(res.status()).toBe(413);
  });

  test('turns away an embedding upload without a presign token before reading it', async ({ request }) => {
    const res = await request.post(`${WEBAPP_BASE_URL}/api/trpc/embeddingPresign.createEmbeddingEnvelope`, {
      headers: { Authorization: 'Bearer not-a-presign-token' },
      multipart: {
        payload: `{"recipients":[${'{},'.repeat(MULTIPART_TEXT_FIELD_MAX_LENGTH / 3)}{}]}`,
      },
    });

    expect(res.status()).toBe(401);
  });

  test('rejects an oversized multipart payload before validating it on the embedding route', async ({ request }) => {
    const presignToken = await createPresignToken();

    const res = await request.post(`${WEBAPP_BASE_URL}/api/trpc/embeddingPresign.createEmbeddingEnvelope`, {
      headers: { Authorization: `Bearer ${presignToken}` },
      multipart: {
        payload: `{"recipients":[${'{},'.repeat(MULTIPART_TEXT_FIELD_MAX_LENGTH / 3)}{}]}`,
      },
    });

    expect(res.status()).toBe(400);
    expect(await res.text()).toContain('Form text fields cannot be longer than');
  });

  test('says that the upload limit is per request and suggests one file per request', async ({ request }) => {
    const uploadLimit = resolveRequestBodyLimit({
      method: 'POST',
      path: '/api/v2/envelope/create',
      contentType: 'multipart/form-data',
    });

    const res = await request.post(`${WEBAPP_BASE_URL}/api/v2/envelope/create`, {
      headers: { Authorization: 'Bearer not-a-token' },
      multipart: {
        payload: JSON.stringify({ title: 'Two files', type: 'DOCUMENT' }),
        files: { name: 'two.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(uploadLimit + 1) },
      },
    });

    expect(res.status()).toBe(413);

    const body = await res.json();

    expect(body).toMatchObject({ error: 'Payload Too Large', maxSize: uploadLimit, statusCode: 413 });
    expect(body.message).toContain('Upload one file per request.');
  });
});
