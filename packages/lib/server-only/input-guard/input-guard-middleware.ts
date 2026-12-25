import type { Context, MiddlewareHandler } from 'hono';

import { REQUEST_INPUT_LIMITS } from '../../constants/request-input-limits';
import type { JsonStructureLimits, JsonStructureViolation } from '../../universal/json-structure';
import { describeJsonStructureViolation, findJsonStructureViolation } from '../../universal/json-structure';

const METHODS_WITHOUT_BODY = new Set(['GET', 'HEAD']);

const TRPC_PREFIX = '/api/trpc/';

// Job requests are internal, signed by the server itself, and carry the bulk
// send CSV, so they are left to the job handler.
const UNGUARDED_PREFIXES = ['/api/jobs/'];

// tRPC's JSON-RPC style error codes (TRPC_ERROR_CODES_BY_KEY).
const TRPC_BAD_REQUEST = -32600;
const TRPC_PAYLOAD_TOO_LARGE = -32413;

type CreateRequestInputGuardMiddlewareOptions = {
  /**
   * The sub-path the app is served under (e.g. "/ESign"), or an empty string.
   */
  basePath: string;
  limits?: JsonStructureLimits;
};

const stripBasePath = (path: string, basePath: string) => {
  if (basePath && (path === basePath || path.startsWith(`${basePath}/`))) {
    return path.slice(basePath.length) || '/';
  }

  return path;
};

const isJsonContentType = (contentType: string) => contentType.toLowerCase().includes('json');

const isUrlEncodedContentType = (contentType: string) =>
  contentType.toLowerCase().startsWith('application/x-www-form-urlencoded');

/**
 * Checks a URL-encoded body the way its parsed form is checked as JSON: every
 * pair is a value, repeated keys become arrays, and no key or value may be
 * longer than the string limit.
 */
const findUrlEncodedViolation = (body: Uint8Array, limits: JsonStructureLimits): JsonStructureViolation | null => {
  const AMPERSAND = 0x26;

  let pairs = body.length > 0 ? 1 : 0;
  let pairLength = 0;

  for (let index = 0; index < body.length; index++) {
    if (body[index] === AMPERSAND) {
      pairs += 1;
      pairLength = 0;

      if (pairs > limits.maxArrayLength) {
        return { reason: 'arrayLength', limit: limits.maxArrayLength, path: '(form)' };
      }

      continue;
    }

    pairLength += 1;

    if (pairLength > limits.maxStringLength) {
      return { reason: 'stringLength', limit: limits.maxStringLength, path: '(form)' };
    }
  }

  return null;
};

const getTrpcProcedurePaths = (path: string) => {
  try {
    return decodeURIComponent(path.slice(TRPC_PREFIX.length)).split(',');
  } catch {
    return [path.slice(TRPC_PREFIX.length)];
  }
};

const rejectInput = (c: Context, path: string, violation: JsonStructureViolation) => {
  const message = describeJsonStructureViolation(violation);
  const isDepth = violation.reason === 'depth';
  const status = isDepth ? 400 : 413;

  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
  const logger = c.get('logger') as { warn: (data: unknown) => void } | undefined;

  logger?.warn({
    event: 'request_input_guard.rejected',
    method: c.req.method,
    path,
    reason: violation.reason,
    limit: violation.limit,
    inputPath: violation.path,
  });

  const details = { reason: violation.reason, limit: violation.limit, path: violation.path };

  // Answer tRPC in its own error format, one error per batched call, so the
  // client shows the message instead of failing to read the response.
  if (path.startsWith(TRPC_PREFIX)) {
    const procedurePaths = getTrpcProcedurePaths(path);

    const toError = (procedurePath: string) => ({
      error: {
        json: {
          message,
          code: isDepth ? TRPC_BAD_REQUEST : TRPC_PAYLOAD_TOO_LARGE,
          data: {
            code: isDepth ? 'BAD_REQUEST' : 'PAYLOAD_TOO_LARGE',
            httpStatus: status,
            path: procedurePath,
            inputLimit: details,
          },
        },
      },
    });

    const isBatch = c.req.query('batch') === '1';

    return c.json(isBatch ? procedurePaths.map(toError) : toError(procedurePaths[0]), status);
  }

  return c.json(
    {
      error: isDepth ? 'Bad Request' : 'Payload Too Large',
      message,
      ...details,
      statusCode: status,
    },
    status,
  );
};

/**
 * Rejects `/api/*` inputs whose shape is over `REQUEST_INPUT_LIMITS` before
 * anything parses or validates them: JSON and URL-encoded bodies, and the
 * `input` query parameter of tRPC queries. Multipart bodies are checked part
 * by part in `zodFormData`.
 *
 * The body is read once (it is already capped by the body limit middleware,
 * which must run first) and scanned without being parsed, then handed on: tRPC
 * reads it through Hono's body cache, other handlers through `c.req.raw`.
 */
export const createRequestInputGuardMiddleware = ({
  basePath,
  limits = REQUEST_INPUT_LIMITS,
}: CreateRequestInputGuardMiddlewareOptions): MiddlewareHandler => {
  return async (c, next) => {
    // Collapse repeated slashes so `//api/trpc` cannot skip the guard.
    const path = stripBasePath(c.req.path.replace(/\/{2,}/g, '/'), basePath);
    const lowerPath = path.toLowerCase();

    if (!lowerPath.startsWith('/api/') || UNGUARDED_PREFIXES.some((prefix) => lowerPath.startsWith(prefix))) {
      return await next();
    }

    if (lowerPath.startsWith(TRPC_PREFIX)) {
      const queryInput = c.req.query('input');

      if (queryInput) {
        const violation = findJsonStructureViolation(queryInput, limits);

        if (violation) {
          return rejectInput(c, path, violation);
        }
      }
    }

    if (METHODS_WITHOUT_BODY.has(c.req.method)) {
      return await next();
    }

    const contentType = c.req.header('content-type') ?? '';
    const isJson = isJsonContentType(contentType);

    if (!isJson && !isUrlEncodedContentType(contentType)) {
      return await next();
    }

    // A body over the body limit makes this throw, and the body limit
    // middleware answers 413.
    const body = new Uint8Array(await c.req.arrayBuffer());

    const violation = isJson ? findJsonStructureViolation(body, limits) : findUrlEncodedViolation(body, limits);

    if (violation) {
      return rejectInput(c, path, violation);
    }

    c.req.raw = new Request(c.req.raw, { body });

    return await next();
  };
};
