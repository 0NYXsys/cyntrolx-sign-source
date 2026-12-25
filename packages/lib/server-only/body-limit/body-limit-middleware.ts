import type { Context, MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';

import { BYTES_PER_MEBIBYTE } from '../../constants/request-body-limits';
import { resolveRequestBodyLimitRule, type TRequestBodyLimit } from './body-limits';

// The Node adapter never exposes a body for these methods.
const METHODS_WITHOUT_BODY = new Set(['GET', 'HEAD']);

type CreateRequestBodyLimitMiddlewareOptions = {
  /**
   * The sub-path the app is served under (e.g. "/ESign"), or an empty string.
   */
  basePath: string;
};

const stripBasePath = (path: string, basePath: string) => {
  if (basePath && (path === basePath || path.startsWith(`${basePath}/`))) {
    return path.slice(basePath.length) || '/';
  }

  return path;
};

const formatMebibytes = (bytes: number) => {
  const mebibytes = bytes / BYTES_PER_MEBIBYTE;

  return `${Number.isInteger(mebibytes) ? mebibytes : mebibytes.toFixed(1)} MiB`;
};

const describeLimit = ({ maxSize, maxFileSize }: TRequestBodyLimit) => {
  if (maxFileSize === undefined) {
    return `The request body is larger than the ${maxSize} byte limit for this endpoint.`;
  }

  // Upload routes: the limit covers every file in the request together.
  return (
    `The request body is larger than ${maxSize} bytes (${formatMebibytes(maxSize)}), the most one upload request ` +
    `can carry in total: one file of up to ${formatMebibytes(maxFileSize)} plus the form fields. ` +
    'Upload one file per request.'
  );
};

const payloadTooLarge = (c: Context, path: string, limit: TRequestBodyLimit) => {
  const contentLength = c.req.header('content-length');

  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
  const logger = c.get('logger') as { warn: (data: unknown) => void } | undefined;

  logger?.warn({
    event: 'request_body_limit.rejected',
    method: c.req.method,
    path,
    maxSize: limit.maxSize,
    contentLength: contentLength ?? null,
  });

  // The connection stays open and the server discards the unread rest of the
  // body, so the client can finish sending and read this response (closing the
  // connection instead made clients fail with EPIPE before they saw the 413).
  return c.json(
    {
      error: 'Payload Too Large',
      message: describeLimit(limit),
      maxSize: limit.maxSize,
      ...(limit.maxFileSize !== undefined && { maxFileSize: limit.maxFileSize }),
      statusCode: 413,
    },
    413,
  );
};

/**
 * Rejects `/api/*` request bodies above the limit for the route with a 413
 * before anything reads them.
 *
 * A request with a Content-Length is rejected from the header alone. A
 * chunked request is read up to the limit and rejected as soon as it goes
 * over, so it never holds more than the limit in memory.
 *
 * The `/api` prefix is matched case-insensitively because React Router also
 * serves its `/api` resource routes for paths such as `/API/locale`.
 */
export const createRequestBodyLimitMiddleware = ({
  basePath,
}: CreateRequestBodyLimitMiddlewareOptions): MiddlewareHandler => {
  return async (c, next) => {
    if (METHODS_WITHOUT_BODY.has(c.req.method)) {
      return await next();
    }

    // Collapse repeated slashes so `//api/locale` cannot skip the limit.
    const path = stripBasePath(c.req.path.replace(/\/{2,}/g, '/'), basePath);

    if (!path.toLowerCase().startsWith('/api/')) {
      return await next();
    }

    const limit = resolveRequestBodyLimitRule({
      method: c.req.method,
      path,
      contentType: c.req.header('content-type'),
    });

    const limiter = bodyLimit({
      maxSize: limit.maxSize,
      onError: (errorContext) => payloadTooLarge(errorContext, path, limit),
    });

    return await limiter(c, next);
  };
};
