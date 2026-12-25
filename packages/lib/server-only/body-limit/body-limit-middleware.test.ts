import { Hono } from 'hono';
import { beforeEach, describe, expect, it } from 'vitest';

import { APP_DOCUMENT_UPLOAD_SIZE_LIMIT } from '../../constants/app';
import {
  AVATAR_IMAGE_BASE64_MAX_LENGTH,
  BULK_SEND_CSV_MAX_LENGTH,
  BYTES_PER_MEBIBYTE,
  DEFAULT_REQUEST_BODY_LIMIT,
  MULTIPART_REQUEST_OVERHEAD,
} from '../../constants/request-body-limits';
import { createRequestBodyLimitMiddleware } from './body-limit-middleware';
import { resolveRequestBodyLimit } from './body-limits';

const DOCUMENT_UPLOAD_LIMIT = APP_DOCUMENT_UPLOAD_SIZE_LIMIT * BYTES_PER_MEBIBYTE + MULTIPART_REQUEST_OVERHEAD;

const JSON_TYPE = 'application/json';
const MULTIPART_TYPE = 'multipart/form-data; boundary=----test';

let handlerCalls = 0;

const createApp = (basePath = '') => {
  const app = new Hono();

  app.use('*', createRequestBodyLimitMiddleware({ basePath }));

  app.all('*', async (c) => {
    handlerCalls += 1;

    const body = await c.req.arrayBuffer();

    return c.json({ received: body.byteLength });
  });

  return app;
};

const sendWithContentLength = async (app: Hono, path: string, size: number, contentType = JSON_TYPE) => {
  return await app.request(path, {
    method: 'POST',
    headers: { 'content-type': contentType, 'content-length': String(size) },
    body: new Uint8Array(size),
  });
};

/**
 * Sends the body as a stream without a Content-Length, the way a chunked
 * (Transfer-Encoding: chunked) request reaches the middleware.
 */
const sendChunked = async (app: Hono, path: string, size: number, contentType = JSON_TYPE) => {
  const chunkSize = 64 * 1024;
  let sent = 0;

  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent >= size) {
        controller.close();
        return;
      }

      const length = Math.min(chunkSize, size - sent);
      sent += length;
      controller.enqueue(new Uint8Array(length));
    },
  });

  return await app.request(path, {
    method: 'POST',
    headers: { 'content-type': contentType },
    body,
    // @ts-expect-error `duplex` is required by Node for streamed request bodies.
    duplex: 'half',
  });
};

describe('resolveRequestBodyLimit', () => {
  it('uses the default limit for public tRPC procedures', () => {
    expect(
      resolveRequestBodyLimit({ method: 'POST', path: '/api/trpc/envelope.field.sign', contentType: JSON_TYPE }),
    ).toBe(DEFAULT_REQUEST_BODY_LIMIT);
  });

  it('allows one maximum-size document on upload routes', () => {
    for (const path of [
      '/api/files/upload-pdf',
      '/api/trpc/envelope.create',
      '/api/trpc/envelope.item.createMany',
      '/api/v2/envelope/create',
      '/api/v2-beta/envelope/create',
      '/api/v2/document/create',
    ]) {
      expect(resolveRequestBodyLimit({ method: 'POST', path, contentType: MULTIPART_TYPE })).toBe(
        DOCUMENT_UPLOAD_LIMIT,
      );
    }
  });

  it('only raises the limit for the body type the route expects', () => {
    expect(resolveRequestBodyLimit({ method: 'POST', path: '/api/trpc/envelope.create', contentType: JSON_TYPE })).toBe(
      DEFAULT_REQUEST_BODY_LIMIT,
    );

    expect(
      resolveRequestBodyLimit({ method: 'POST', path: '/api/trpc/template.uploadBulkSend', contentType: JSON_TYPE }),
    ).toBe(BULK_SEND_CSV_MAX_LENGTH + BYTES_PER_MEBIBYTE);

    expect(
      resolveRequestBodyLimit({
        method: 'POST',
        path: '/api/trpc/template.uploadBulkSend',
        contentType: MULTIPART_TYPE,
      }),
    ).toBe(DEFAULT_REQUEST_BODY_LIMIT);
  });

  it('never raises the limit for batched or encoded procedure paths', () => {
    for (const path of [
      '/api/trpc/envelope.create,envelope.field.sign',
      '/api/trpc/envelope.create%2Cenvelope.field.sign',
      '/api/trpc/template.uploadBulkSend,template.uploadBulkSend',
      '/api/trpc/%E0%A4%A',
    ]) {
      expect(resolveRequestBodyLimit({ method: 'POST', path, contentType: MULTIPART_TYPE })).toBe(
        DEFAULT_REQUEST_BODY_LIMIT,
      );

      expect(resolveRequestBodyLimit({ method: 'POST', path, contentType: JSON_TYPE })).toBe(
        DEFAULT_REQUEST_BODY_LIMIT,
      );
    }
  });

  it('only raises the limit for POST requests', () => {
    expect(
      resolveRequestBodyLimit({ method: 'PUT', path: '/api/trpc/envelope.create', contentType: MULTIPART_TYPE }),
    ).toBe(DEFAULT_REQUEST_BODY_LIMIT);
  });

  it('does not match OpenAPI paths loosely', () => {
    for (const path of ['/api/v2/envelope/create/extra', '/api/v2/envelope/create/', '/api/v2/envelope/get']) {
      expect(resolveRequestBodyLimit({ method: 'POST', path, contentType: MULTIPART_TYPE })).toBe(
        DEFAULT_REQUEST_BODY_LIMIT,
      );
    }
  });

  it('allows a base64 avatar image of up to 1 MiB', () => {
    const limit = resolveRequestBodyLimit({
      method: 'POST',
      path: '/api/trpc/profile.setProfileImage',
      contentType: JSON_TYPE,
    });

    expect(limit).toBeGreaterThan(AVATAR_IMAGE_BASE64_MAX_LENGTH);
    expect(limit).toBeLessThan(2 * BYTES_PER_MEBIBYTE);
  });

  it('allows the bulk send CSV through the job endpoint', () => {
    expect(
      resolveRequestBodyLimit({
        method: 'POST',
        path: '/api/jobs/internal.bulk-send-template/job_123',
        contentType: JSON_TYPE,
      }),
    ).toBe(BULK_SEND_CSV_MAX_LENGTH + BYTES_PER_MEBIBYTE);
  });
});

describe('createRequestBodyLimitMiddleware', () => {
  beforeEach(() => {
    handlerCalls = 0;
  });

  it('accepts a body at the limit', async () => {
    const res = await sendWithContentLength(createApp(), '/api/trpc/envelope.field.sign', DEFAULT_REQUEST_BODY_LIMIT);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: DEFAULT_REQUEST_BODY_LIMIT });
  });

  it('rejects a body over the limit from its Content-Length without calling the handler', async () => {
    const res = await sendWithContentLength(
      createApp(),
      '/api/trpc/envelope.field.sign?batch=1',
      DEFAULT_REQUEST_BODY_LIMIT + 1,
    );

    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ error: 'Payload Too Large', maxSize: DEFAULT_REQUEST_BODY_LIMIT });
    expect(handlerCalls).toBe(0);
  });

  it('rejects a chunked body once it goes over the limit', async () => {
    const res = await sendChunked(createApp(), '/api/trpc/envelope.field.sign', 5 * BYTES_PER_MEBIBYTE);

    expect(res.status).toBe(413);
    expect(handlerCalls).toBe(0);
  });

  it('passes a chunked body under the limit through intact', async () => {
    const size = DEFAULT_REQUEST_BODY_LIMIT - 10;
    const res = await sendChunked(createApp(), '/api/v1/documents', size);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: size });
  });

  it('accepts a multipart upload above the default limit on an upload route', async () => {
    const size = 2 * BYTES_PER_MEBIBYTE;

    const res = await sendWithContentLength(createApp(), '/api/v2/envelope/create', size, MULTIPART_TYPE);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: size });
  });

  it('accepts a chunked multipart upload above the default limit on an upload route', async () => {
    const size = 2 * BYTES_PER_MEBIBYTE;

    const res = await sendChunked(createApp(), '/api/files/upload-pdf', size, MULTIPART_TYPE);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: size });
  });

  it('rejects an upload above one maximum-size document', async () => {
    const res = await sendWithContentLength(
      createApp(),
      '/api/trpc/envelope.create',
      DOCUMENT_UPLOAD_LIMIT + 1,
      MULTIPART_TYPE,
    );

    expect(res.status).toBe(413);
    expect(handlerCalls).toBe(0);
  });

  it('tells upload clients that the limit is for all files of a request together', async () => {
    const res = await sendWithContentLength(
      createApp(),
      '/api/v2/envelope/create',
      DOCUMENT_UPLOAD_LIMIT + 1,
      MULTIPART_TYPE,
    );

    expect(res.status).toBe(413);

    const body = await res.json();

    expect(body).toMatchObject({
      error: 'Payload Too Large',
      maxSize: DOCUMENT_UPLOAD_LIMIT,
      maxFileSize: APP_DOCUMENT_UPLOAD_SIZE_LIMIT * BYTES_PER_MEBIBYTE,
      statusCode: 413,
    });
    expect(body.message).toContain(`${DOCUMENT_UPLOAD_LIMIT} bytes`);
    expect(body.message).toContain(`one file of up to ${APP_DOCUMENT_UPLOAD_SIZE_LIMIT} MiB`);
    expect(body.message).toContain('Upload one file per request.');
  });

  it('keeps the plain message on other routes', async () => {
    const res = await sendWithContentLength(
      createApp(),
      '/api/trpc/envelope.field.sign',
      DEFAULT_REQUEST_BODY_LIMIT + 1,
    );

    const body = await res.json();

    expect(body.message).toBe(
      `The request body is larger than the ${DEFAULT_REQUEST_BODY_LIMIT} byte limit for this endpoint.`,
    );
    expect(body).not.toHaveProperty('maxFileSize');
  });

  it('rejects a large JSON body on an upload route', async () => {
    const res = await sendWithContentLength(createApp(), '/api/v2/envelope/create', 2 * BYTES_PER_MEBIBYTE);

    expect(res.status).toBe(413);
  });

  it('limits React Router resource routes under /api regardless of case or repeated slashes', async () => {
    const app = createApp();

    for (const path of ['/API/locale', '//api/locale', '/api//locale']) {
      const res = await sendWithContentLength(app, path, DEFAULT_REQUEST_BODY_LIMIT + 1);

      expect(res.status, path).toBe(413);
    }
  });

  it('leaves non-API routes and bodiless methods alone', async () => {
    const app = createApp();

    const pageRes = await sendWithContentLength(app, '/documents', 2 * BYTES_PER_MEBIBYTE);
    const getRes = await app.request('/api/trpc/envelope.get', { method: 'GET' });

    expect(pageRes.status).toBe(200);
    expect(getRes.status).toBe(200);
  });

  it('applies the limits under a base path', async () => {
    const app = createApp('/ESign');

    const apiRes = await sendWithContentLength(
      app,
      '/ESign/api/trpc/envelope.field.sign',
      DEFAULT_REQUEST_BODY_LIMIT + 1,
    );
    const uploadRes = await sendWithContentLength(
      app,
      '/ESign/api/trpc/envelope.create',
      2 * BYTES_PER_MEBIBYTE,
      MULTIPART_TYPE,
    );
    const pageRes = await sendWithContentLength(app, '/ESign/documents', 2 * BYTES_PER_MEBIBYTE);

    expect(apiRes.status).toBe(413);
    expect(uploadRes.status).toBe(200);
    expect(pageRes.status).toBe(200);
  });
});
