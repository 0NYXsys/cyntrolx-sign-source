import { getOptionalSession } from '@documenso/auth/server/lib/utils/get-session';
import { API_V2_BETA_URL, API_V2_URL, formatPath } from '@documenso/lib/constants/app';
import { AppError, AppErrorCode, genericErrorCodeToTrpcErrorCodeMap } from '@documenso/lib/errors/app-error';
import { getApiTokenByToken } from '@documenso/lib/server-only/public-api/get-api-token-by-token';
import { createTrpcContext } from '@documenso/trpc/server/context';
import { appRouter } from '@documenso/trpc/server/router';
import { createOpenApiFetchHandler } from '@documenso/trpc/utils/openapi-fetch-handler';
import { handleTrpcRouterError } from '@documenso/trpc/utils/trpc-error-handler';
import type { Context } from 'hono';

type OpenApiTrpcServerHandlerOptions = {
  isBeta: boolean;
};

const UNAUTHORIZED_MESSAGE = 'Invalid session or API token.';

const unauthorized = (c: Context, message: string) => {
  return c.json(
    {
      message,
      code: 'UNAUTHORIZED',
      data: { code: 'UNAUTHORIZED', httpStatus: 401 },
    },
    401,
  );
};

/**
 * Every multipart route of the public API (document, template and envelope
 * creation, `envelope/use`, `envelope/item/create-many`) needs an API token or
 * a session. The handler below reads and parses the whole body (up to a full
 * document) before tRPC runs the procedure's own authentication, so check for a
 * valid credential first and turn anything else away unread.
 *
 * This only gates: the procedure still authenticates the request, and counts
 * it against the organisation's API limits, as before.
 *
 * @returns A 401 response, or `null` when the request may continue.
 */
const rejectMultipartWithoutCredential = async (c: Context): Promise<Response | null> => {
  const authorizationHeader = c.req.header('authorization');

  if (authorizationHeader) {
    // Same parsing as the procedure: "Authorization: Bearer api_xxx" or "Authorization: api_xxx".
    const [token] = authorizationHeader.split('Bearer ').filter((s) => s.length > 0);

    if (!token) {
      return unauthorized(c, UNAUTHORIZED_MESSAGE);
    }

    try {
      await getApiTokenByToken({ token, bypassRateLimit: true });

      return null;
    } catch (err) {
      const error = AppError.parseError(err);

      // CyntrolX Sign: a valid token whose owner is not a platform administrator.
      if (error.code === AppErrorCode.FORBIDDEN) {
        return c.json({ message: error.message, code: 'FORBIDDEN', data: { code: 'FORBIDDEN', httpStatus: 403 } }, 403);
      }

      return unauthorized(c, error.message || UNAUTHORIZED_MESSAGE);
    }
  }

  const { user } = await getOptionalSession(c);

  return user ? null : unauthorized(c, UNAUTHORIZED_MESSAGE);
};

export const openApiTrpcServerHandler = async (c: Context, { isBeta }: OpenApiTrpcServerHandlerOptions) => {
  const endpoint = formatPath(isBeta ? API_V2_BETA_URL : API_V2_URL) as `/${string}`;

  if (c.req.header('content-type')?.toLowerCase().includes('multipart/form-data')) {
    const rejection = await rejectMultipartWithoutCredential(c);

    if (rejection) {
      return rejection;
    }
  }

  return createOpenApiFetchHandler<typeof appRouter>({
    endpoint,
    router: appRouter,
    createContext: async () => createTrpcContext({ c, requestSource: 'apiV2' }),
    req: c.req.raw,
    onError: (opts) => handleTrpcRouterError(opts, 'apiV2'),
    // Not sure why we need to do this since we handle it in errorFormatter which runs after this.
    responseMeta: (opts) => {
      if (opts.errors[0]?.cause instanceof AppError) {
        const appError = AppError.parseError(opts.errors[0].cause);

        const httpStatus = genericErrorCodeToTrpcErrorCodeMap[appError.code]?.status ?? 400;

        return {
          status: httpStatus,
        };
      }

      return {};
    },
  });
};
