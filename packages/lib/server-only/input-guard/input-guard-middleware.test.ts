import { Hono } from 'hono';
import { beforeEach, describe, expect, it } from 'vitest';

import { DEFAULT_REQUEST_BODY_LIMIT } from '../../constants/request-body-limits';
import { REQUEST_INPUT_LIMITS } from '../../constants/request-input-limits';
import { createRequestBodyLimitMiddleware } from '../body-limit/body-limit-middleware';
import { createRequestInputGuardMiddleware } from './input-guard-middleware';

let handlerCalls = 0;

const createApp = (basePath = '') => {
  const app = new Hono();

  // Same order as the app router: body limit first, then the guard.
  app.use('*', createRequestBodyLimitMiddleware({ basePath }));
  app.use('*', createRequestInputGuardMiddleware({ basePath }));

  // Reads the body the way tRPC does (through Hono's body cache) and the way
  // the other handlers do (through the raw request).
  app.post('*', async (c) => {
    handlerCalls += 1;

    const contentType = c.req.header('content-type') ?? '';

    if (contentType.startsWith('multipart/form-data')) {
      const form = await c.req.raw.formData();

      return c.json({ parts: Array.from(form.keys()) });
    }

    if (contentType.includes('json')) {
      const viaCache = await c.req.json();

      // Readable a second time only when the guard handed the body on.
      const viaRaw = await c.req.raw.text().catch(() => null);

      return c.json({ viaCache, viaRawLength: viaRaw?.length ?? null });
    }

    return c.json({ text: (await c.req.text()).length });
  });

  app.get('*', (c) => {
    handlerCalls += 1;

    return c.json({ ok: true });
  });

  return app;
};

const postJson = async (app: Hono, path: string, body: string) => {
  return await app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  });
};

const signBody = (itemCount: number) =>
  JSON.stringify({
    0: { json: { token: 'x', fieldId: 1, fieldValue: { type: 'CHECKBOX', value: Array(itemCount).fill('') } } },
  });

describe('createRequestInputGuardMiddleware', () => {
  beforeEach(() => {
    handlerCalls = 0;
  });

  it('passes a body within the limits on to the handler, readable both ways', async () => {
    const body = signBody(REQUEST_INPUT_LIMITS.maxArrayLength);

    const res = await postJson(createApp(), '/api/trpc/envelope.field.sign?batch=1', body);

    expect(res.status).toBe(200);
    expect(handlerCalls).toBe(1);

    const json = await res.json();

    expect(json.viaRawLength).toBe(body.length);
    expect(json.viaCache[0].json.fieldValue.value).toHaveLength(REQUEST_INPUT_LIMITS.maxArrayLength);
  });

  it('answers a batched tRPC call with one small tRPC error per procedure', async () => {
    const body = signBody(REQUEST_INPUT_LIMITS.maxArrayLength + 1);

    const res = await postJson(createApp(), '/api/trpc/envelope.field.sign,envelope.get?batch=1', body);

    expect(res.status).toBe(413);
    expect(handlerCalls).toBe(0);

    const json = await res.json();

    expect(json).toHaveLength(2);
    expect(json[0]).toEqual({
      error: {
        json: {
          message: 'The input at 0.json.fieldValue.value[1000] has more than 1000 items.',
          code: -32413,
          data: {
            code: 'PAYLOAD_TOO_LARGE',
            httpStatus: 413,
            path: 'envelope.field.sign',
            inputLimit: { reason: 'arrayLength', limit: 1000, path: '0.json.fieldValue.value[1000]' },
          },
        },
      },
    });
    expect(json[1].error.json.data.path).toBe('envelope.get');
  });

  it('answers an unbatched tRPC call with a single tRPC error', async () => {
    const res = await postJson(
      createApp(),
      '/api/trpc/envelope.field.sign',
      JSON.stringify({ json: { value: Array(5000).fill(0) } }),
    );

    expect(res.status).toBe(413);

    const json = await res.json();

    expect(json.error.json.data.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('rejects a 1 MiB body of tiny values with a response under 1 KB', async () => {
    const elements = Math.floor((DEFAULT_REQUEST_BODY_LIMIT - 100) / 2);
    const body = `{"0":{"json":{"signedFieldValues":[${Array(elements).fill('0').join(',')}]}}}`;

    expect(body.length).toBeLessThan(DEFAULT_REQUEST_BODY_LIMIT);

    const res = await postJson(createApp(), '/api/trpc/template.createDocumentFromDirectTemplate?batch=1', body);

    expect(res.status).toBe(413);
    expect((await res.text()).length).toBeLessThan(1024);
    expect(handlerCalls).toBe(0);
  });

  it('answers REST routes with a plain JSON error', async () => {
    const res = await postJson(createApp(), '/api/v1/documents', JSON.stringify({ recipients: Array(1001).fill({}) }));

    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({
      error: 'Payload Too Large',
      message: 'The input at recipients[1000] has more than 1000 items.',
      reason: 'arrayLength',
      limit: 1000,
      path: 'recipients[1000]',
      statusCode: 413,
    });
  });

  it('answers nesting that is too deep with 400', async () => {
    const res = await postJson(createApp(), '/api/v2/envelope/create', `${'['.repeat(40)}${']'.repeat(40)}`);

    expect(res.status).toBe(400);
    expect((await res.json()).reason).toBe('depth');
  });

  it('rejects too many values spread over short arrays', async () => {
    const recipients = Array.from({ length: 20 }, () => ({ fields: Array(600).fill({}) }));

    const res = await postJson(createApp(), '/api/v2/envelope/create', JSON.stringify({ recipients }));

    expect(res.status).toBe(413);
    expect((await res.json()).reason).toBe('nodes');
  });

  it('allows a signature image but not a long string elsewhere', async () => {
    const image = `data:image/png;base64,${'A'.repeat(900 * 1024)}`;

    const accepted = await postJson(
      createApp(),
      '/api/trpc/envelope.field.sign?batch=1',
      JSON.stringify({ 0: { json: { fieldValue: { type: 'SIGNATURE', value: image } } } }),
    );

    expect(accepted.status).toBe(200);

    const rejected = await postJson(
      createApp(),
      '/api/trpc/envelope.field.sign?batch=1',
      JSON.stringify({ 0: { json: { token: image } } }),
    );

    expect(rejected.status).toBe(413);
    expect((await rejected.json())[0].error.json.data.inputLimit.reason).toBe('stringLength');
  });

  it('checks the input of tRPC queries', async () => {
    const app = createApp();
    const tooMany = encodeURIComponent(JSON.stringify({ 0: { json: { ids: Array(1001).fill(1) } } }));
    const fine = encodeURIComponent(JSON.stringify({ 0: { json: { ids: [1, 2, 3] } } }));

    const rejected = await app.request(`/api/trpc/envelope.getMany?batch=1&input=${tooMany}`);

    expect(rejected.status).toBe(413);

    const accepted = await app.request(`/api/trpc/envelope.getMany?batch=1&input=${fine}`);

    expect(accepted.status).toBe(200);
  });

  it('checks URL-encoded bodies', async () => {
    const res = await createApp().request('/api/v2/envelope/create', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: Array(2000).fill('a=1').join('&'),
    });

    expect(res.status).toBe(413);
  });

  it('leaves multipart bodies to zodFormData', async () => {
    const form = new FormData();

    form.append('payload', JSON.stringify({ recipients: Array(5000).fill({}) }));

    const res = await createApp().request('/api/trpc/envelope.create', { method: 'POST', body: form });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ parts: ['payload'] });
  });

  it('does not inspect job requests or paths outside /api', async () => {
    const body = JSON.stringify({ rows: Array(5000).fill(0) });

    expect((await postJson(createApp(), '/api/jobs/internal.bulk-send-template/1', body)).status).toBe(200);
    expect((await postJson(createApp(), '/documents/1', body)).status).toBe(200);
  });

  it('covers the API under a base path and with repeated slashes', async () => {
    const body = signBody(1001);

    expect((await postJson(createApp('/sign'), '/sign/api/trpc/envelope.field.sign?batch=1', body)).status).toBe(413);
    expect((await postJson(createApp(), '//api//trpc/envelope.field.sign?batch=1', body)).status).toBe(413);
    expect((await postJson(createApp(), '/API/v1/documents', body)).status).toBe(413);
  });

  it('answers 413 when a chunked body goes over the body limit while the guard reads it', async () => {
    const chunk = new Uint8Array(64 * 1024).fill(0x20);
    let sent = 0;

    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent > DEFAULT_REQUEST_BODY_LIMIT) {
          controller.close();
          return;
        }

        sent += chunk.length;
        controller.enqueue(chunk);
      },
    });

    const res = await createApp().request('/api/trpc/envelope.field.sign?batch=1', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      // @ts-expect-error -- `duplex` is required for stream bodies in Node but not in the DOM types.
      duplex: 'half',
    });

    expect(res.status).toBe(413);
    expect((await res.json()).error).toBe('Payload Too Large');
    expect(handlerCalls).toBe(0);
  });

  it('leaves bodies over the body limit to the body limit middleware', async () => {
    const res = await createApp().request('/api/trpc/envelope.field.sign?batch=1', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': String(DEFAULT_REQUEST_BODY_LIMIT + 1) },
      body: new Uint8Array(DEFAULT_REQUEST_BODY_LIMIT + 1),
    });

    expect(res.status).toBe(413);
    expect((await res.json()).error).toBe('Payload Too Large');
  });
});
