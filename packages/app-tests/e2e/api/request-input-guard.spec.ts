import { NEXT_PUBLIC_WEBAPP_URL } from '@documenso/lib/constants/app';
import { REQUEST_INPUT_LIMITS } from '@documenso/lib/constants/request-input-limits';
import { createEmbeddingPresignToken } from '@documenso/lib/server-only/embedding-presign/create-embedding-presign-token';
import { createApiToken } from '@documenso/lib/server-only/public-api/create-api-token';
import { MAX_REPORTED_VALIDATION_ISSUES } from '@documenso/lib/universal/validation-issues';
import { seedUser } from '@documenso/prisma/seed/users';
import { expect, test } from '@playwright/test';

import { WEBAPP_ORIGIN_HEADERS } from '../fixtures/authentication';
import { buildPaddedPdf } from '../fixtures/padded-pdf';

const WEBAPP_BASE_URL = NEXT_PUBLIC_WEBAPP_URL();

/**
 * The most a rejected or invalid input may produce as a response.
 */
const MAX_ERROR_RESPONSE_BYTES = 16 * 1024;

const { maxArrayLength } = REQUEST_INPUT_LIMITS;

test.describe.configure({
  mode: 'parallel',
});

const createTokens = async () => {
  const { user, team } = await seedUser();

  const { token: apiToken } = await createApiToken({
    userId: user.id,
    teamId: team.id,
    tokenName: 'request-input-guard',
    expiresIn: null,
  });

  const { token: presignToken } = await createEmbeddingPresignToken({ apiToken });

  return { apiToken, presignToken };
};

const signFieldBody = (value: unknown, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    0: { json: { token: 'not-a-token', fieldId: 1, fieldValue: { type: 'CHECKBOX', value }, ...extra } },
  });

const nested = (levels: number): unknown => (levels === 0 ? [] : [nested(levels - 1)]);

test.describe('Request input guard', () => {
  test('rejects a long array on a public tRPC route with a small 413', async ({ request }) => {
    const res = await request.post(`${WEBAPP_BASE_URL}/api/trpc/envelope.field.sign?batch=1`, {
      headers: { ...WEBAPP_ORIGIN_HEADERS, 'content-type': 'application/json' },
      data: signFieldBody(Array(maxArrayLength + 1).fill('')),
    });

    const text = await res.text();

    expect(res.status()).toBe(413);
    expect(text.length).toBeLessThan(MAX_ERROR_RESPONSE_BYTES);

    const [{ error }] = JSON.parse(text);

    expect(error.json.data.code).toBe('PAYLOAD_TOO_LARGE');
    expect(error.json.message).toBe(
      `The input at 0.json.fieldValue.value[${maxArrayLength}] has more than ${maxArrayLength} items.`,
    );
  });

  test('rejects deeply nested input with 400', async ({ request }) => {
    const res = await request.post(`${WEBAPP_BASE_URL}/api/trpc/envelope.field.sign?batch=1`, {
      headers: { ...WEBAPP_ORIGIN_HEADERS, 'content-type': 'application/json' },
      data: signFieldBody(nested(REQUEST_INPUT_LIMITS.maxDepth + 5)),
    });

    expect(res.status()).toBe(400);

    const [{ error }] = await res.json();

    expect(error.json.data.code).toBe('BAD_REQUEST');
    expect(error.json.message).toContain(`nested more than ${REQUEST_INPUT_LIMITS.maxDepth} levels deep`);
  });

  test('rejects too many values even when every array is short', async ({ request }) => {
    const shortArrays = Array.from({ length: 12 }, () => Array(maxArrayLength - 1).fill(0));

    const res = await request.post(`${WEBAPP_BASE_URL}/api/trpc/template.createDocumentFromDirectTemplate?batch=1`, {
      headers: { ...WEBAPP_ORIGIN_HEADERS, 'content-type': 'application/json' },
      data: JSON.stringify({ 0: { json: { directTemplateToken: 'x', unknownKey: shortArrays } } }),
    });

    expect(res.status()).toBe(413);

    const [{ error }] = await res.json();

    expect(error.json.data.inputLimit.reason).toBe('nodes');
  });

  test('accepts a signature image but not a long string elsewhere', async ({ request }) => {
    const image = `data:image/png;base64,${'A'.repeat(900 * 1024)}`;

    const signature = await request.post(`${WEBAPP_BASE_URL}/api/trpc/envelope.field.sign?batch=1`, {
      headers: { ...WEBAPP_ORIGIN_HEADERS, 'content-type': 'application/json' },
      data: JSON.stringify({
        0: { json: { token: 'not-a-token', fieldId: 1, fieldValue: { type: 'SIGNATURE', value: image } } },
      }),
    });

    // Reaches the route, which rejects the unknown token.
    expect(signature.status()).toBe(404);

    const elsewhere = await request.post(`${WEBAPP_BASE_URL}/api/trpc/envelope.field.sign?batch=1`, {
      headers: { ...WEBAPP_ORIGIN_HEADERS, 'content-type': 'application/json' },
      data: JSON.stringify({
        0: { json: { token: 'x'.repeat(REQUEST_INPUT_LIMITS.maxStringLength + 1), fieldId: 1 } },
      }),
    });

    expect(elsewhere.status()).toBe(413);
  });

  test('checks the input of tRPC queries', async ({ request }) => {
    const input = encodeURIComponent(JSON.stringify({ 0: { json: { token: Array(maxArrayLength + 1).fill(0) } } }));

    const res = await request.get(`${WEBAPP_BASE_URL}/api/trpc/envelope.signingStatus?batch=1&input=${input}`);

    expect(res.status()).toBe(413);
  });

  test('keeps the error small for the largest invalid array the guard allows', async ({ request }) => {
    const res = await request.post(`${WEBAPP_BASE_URL}/api/trpc/envelope.field.sign?batch=1`, {
      headers: { ...WEBAPP_ORIGIN_HEADERS, 'content-type': 'application/json' },
      data: signFieldBody(Array(maxArrayLength).fill('')),
    });

    const text = await res.text();

    expect(res.status()).toBe(400);
    expect(text.length).toBeLessThan(MAX_ERROR_RESPONSE_BYTES);

    const [{ error }] = JSON.parse(text);

    expect(error.json.message).toBe(
      'Invalid input: fieldValue.value[0]: Expected number, received string; fieldValue.value[1]: Expected number, ' +
        `received string; fieldValue.value[2]: Expected number, received string (and ${maxArrayLength - 3} more issues)`,
    );
  });

  test('keeps the error small when every item has several invalid values', async ({ request }) => {
    const item = { token: 0, fieldId: 'x', value: 0, isBase64: 0, authOptions: 0 };

    const res = await request.post(`${WEBAPP_BASE_URL}/api/trpc/template.createDocumentFromDirectTemplate?batch=1`, {
      headers: { ...WEBAPP_ORIGIN_HEADERS, 'content-type': 'application/json' },
      data: JSON.stringify({
        0: {
          json: {
            directRecipientEmail: 'signer@example.com',
            directTemplateToken: 'not-a-token',
            templateUpdatedAt: '2026-01-01T00:00:00.000Z',
            signedFieldValues: Array(maxArrayLength).fill(item),
          },
          meta: { values: { templateUpdatedAt: ['Date'] } },
        },
      }),
    });

    const text = await res.text();

    expect(res.status()).toBe(400);
    expect(text.length).toBeLessThan(MAX_ERROR_RESPONSE_BYTES);
    expect(JSON.parse(text)[0].error.json.message).toContain('more issues)');
  });

  test('checks the API v1 token before validating the body', async ({ request }) => {
    const body = { title: 'Contract', recipients: Array(maxArrayLength).fill({ name: 0, email: 0 }) };

    const withoutToken = await request.post(`${WEBAPP_BASE_URL}/api/v1/documents`, { data: body });

    expect(withoutToken.status()).toBe(401);
    expect(await withoutToken.json()).toEqual({ message: 'API token was not provided' });

    const withBadToken = await request.post(`${WEBAPP_BASE_URL}/api/v1/documents`, {
      headers: { Authorization: 'Bearer api_notarealtoken' },
      data: body,
    });

    expect(withBadToken.status()).toBe(401);
    expect(await withBadToken.json()).toEqual({ message: 'Invalid token' });
  });

  test('bounds API v1 validation errors', async ({ request }) => {
    const { apiToken } = await createTokens();

    const res = await request.post(`${WEBAPP_BASE_URL}/api/v1/documents`, {
      headers: { Authorization: `Bearer ${apiToken}` },
      data: { title: 'Contract', recipients: Array(maxArrayLength).fill({ name: 0, email: 0 }) },
    });

    const text = await res.text();

    expect(res.status()).toBe(400);
    expect(text.length).toBeLessThan(MAX_ERROR_RESPONSE_BYTES);

    const body = JSON.parse(text);

    expect(body.message).toBe('Request validation failed');
    expect(body.bodyErrors.issues).toHaveLength(MAX_REPORTED_VALIDATION_ISSUES);
    expect(body.bodyErrors.issues[0]).toMatchObject({ code: 'invalid_type', path: ['recipients', 0, 'name'] });
  });

  test('bounds API v2 validation errors', async ({ request }) => {
    const { apiToken } = await createTokens();

    const res = await request.post(`${WEBAPP_BASE_URL}/api/v2/envelope/field/create-many`, {
      headers: { Authorization: `Bearer ${apiToken}` },
      data: { envelopeId: 'envelope_notreal', data: Array(maxArrayLength).fill({}) },
    });

    const text = await res.text();

    expect(res.status()).toBe(400);
    expect(text.length).toBeLessThan(MAX_ERROR_RESPONSE_BYTES);

    const body = JSON.parse(text);

    expect(body.message).toBe('Input validation failed');
    expect(body.issues.length).toBeLessThanOrEqual(MAX_REPORTED_VALIDATION_ISSUES);
  });

  test('turns away an API v2 upload without a credential before reading it', async ({ request }) => {
    const multipart = {
      payload: JSON.stringify({ title: 'Contract', type: 'DOCUMENT' }),
      files: { name: 'contract.pdf', mimeType: 'application/pdf', buffer: buildPaddedPdf(64 * 1024) },
    };

    // The Origin header gets the request past the CSRF check to the credential check.
    const withoutToken = await request.post(`${WEBAPP_BASE_URL}/api/v2/envelope/create`, {
      headers: { ...WEBAPP_ORIGIN_HEADERS },
      multipart,
    });

    expect(withoutToken.status()).toBe(401);

    const withBadToken = await request.post(`${WEBAPP_BASE_URL}/api/v2/envelope/create`, {
      headers: { Authorization: 'Bearer api_notarealtoken' },
      multipart,
    });

    expect(withBadToken.status()).toBe(401);
    expect((await withBadToken.json()).message).toBe('Invalid token');
  });

  test('turns away an upload to /api/files/upload-pdf without a credential', async ({ request }) => {
    const res = await request.post(`${WEBAPP_BASE_URL}/api/files/upload-pdf`, {
      headers: { ...WEBAPP_ORIGIN_HEADERS },
      multipart: {
        file: { name: 'contract.pdf', mimeType: 'application/pdf', buffer: buildPaddedPdf(64 * 1024) },
      },
    });

    expect(res.status()).toBe(401);
  });

  test('turns away embedded authoring without a presign token before validating the input', async ({ request }) => {
    const res = await request.post(`${WEBAPP_BASE_URL}/api/trpc/embeddingPresign.createEmbeddingDocument?batch=1`, {
      headers: { ...WEBAPP_ORIGIN_HEADERS, 'content-type': 'application/json' },
      data: JSON.stringify({ 0: { json: { recipients: [{ fields: Array(maxArrayLength).fill({}) }] } } }),
    });

    expect(res.status()).toBe(401);

    const [{ error }] = await res.json();

    expect(error.json.message).toBe('No presign token provided');
  });

  test('applies the limits to the JSON payload of multipart uploads', async ({ request }) => {
    const { presignToken } = await createTokens();

    const res = await request.post(`${WEBAPP_BASE_URL}/api/trpc/embeddingPresign.createEmbeddingEnvelope`, {
      headers: { Authorization: `Bearer ${presignToken}` },
      multipart: {
        payload: JSON.stringify({
          title: 'Contract',
          type: 'DOCUMENT',
          recipients: Array(maxArrayLength + 1).fill({}),
        }),
      },
    });

    const text = await res.text();

    expect(res.status()).toBe(400);
    expect(text.length).toBeLessThan(MAX_ERROR_RESPONSE_BYTES);
    expect(text).toContain(`The input at recipients[${maxArrayLength}] has more than ${maxArrayLength} items.`);
  });
});
