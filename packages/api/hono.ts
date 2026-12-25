import { ApiContractV1 } from '@documenso/api/v1/contract';
import { ApiContractV1Implementation } from '@documenso/api/v1/implementation';
import { OpenAPIV1 } from '@documenso/api/v1/openapi';
import { AppError } from '@documenso/lib/errors/app-error';
import { getApiTokenByToken } from '@documenso/lib/server-only/public-api/get-api-token-by-token';
import { testCredentialsHandler } from '@documenso/lib/server-only/public-api/test-credentials';
import { listDocumentsHandler } from '@documenso/lib/server-only/webhooks/zapier/list-documents';
import { subscribeHandler } from '@documenso/lib/server-only/webhooks/zapier/subscribe';
import { unsubscribeHandler } from '@documenso/lib/server-only/webhooks/zapier/unsubscribe';
import { boundValidationIssues } from '@documenso/lib/universal/validation-issues';
// This is a bit nasty. Todo: Extract
import type { HonoEnv } from '@documenso/remix/server/router';
import { fetchRequestHandler, RequestValidationError, TsRestHttpError } from '@ts-rest/serverless/fetch';
import { Hono } from 'hono';

const METHODS_WITHOUT_BODY = new Set(['GET', 'HEAD', 'OPTIONS']);

// This is bad, ts-router will be created on each request.
// But don't really have a choice here.
export const tsRestHonoApp = new Hono<HonoEnv>();

tsRestHonoApp
  .get('/openapi', (c) => c.redirect('/api/v1/openapi.json'))
  .get('/openapi.json', (c) => c.json(OpenAPIV1))
  .get('/me', async (c) => testCredentialsHandler(c.req.raw));

// Zapier. Todo: (RR7) Check methods. Are these get/post/update requests?
tsRestHonoApp
  .all('/zapier/list-documents', async (c) => listDocumentsHandler(c.req.raw))
  .all('/zapier/subscribe', async (c) => subscribeHandler(c.req.raw))
  .all('/zapier/unsubscribe', async (c) => unsubscribeHandler(c.req.raw));

// Every contract route below authenticates with an API token, but ts-rest
// parses and validates the body before a route runs, so a request without a
// valid token still had its whole body validated (zod does work and records an
// issue for every invalid value). Check the token first on requests that carry
// a body. The route still authenticates, and counts the request against the
// organisation's API limits, as before.
tsRestHonoApp.use('*', async (c, next) => {
  if (METHODS_WITHOUT_BODY.has(c.req.method)) {
    return await next();
  }

  // Same parsing as `authenticatedMiddleware`: "Bearer api_xxx" or "api_xxx".
  const [token] = (c.req.header('authorization') || '').split('Bearer ').filter((s) => s.length > 0);

  if (!token) {
    return c.json({ message: 'API token was not provided' }, 401);
  }

  try {
    await getApiTokenByToken({ token, bypassRateLimit: true });
  } catch (err) {
    return c.json({ message: err instanceof AppError ? err.message : 'Unauthorized' }, 401);
  }

  return await next();
});

tsRestHonoApp.mount('/', async (request) => {
  return fetchRequestHandler({
    request,
    contract: ApiContractV1,
    router: ApiContractV1Implementation,
    options: {
      errorHandler: (err) => {
        // The 400 body carries the zod errors as they are, one issue per invalid
        // value, so bound them before the default handler serialises the body.
        if (err instanceof RequestValidationError) {
          boundValidationIssues(err.pathParamsError);
          boundValidationIssues(err.headersError);
          boundValidationIssues(err.queryError);
          boundValidationIssues(err.bodyError);
        }

        if (err instanceof TsRestHttpError && err.statusCode === 500) {
          console.error(err);
        }
      },
    },
  });
});
