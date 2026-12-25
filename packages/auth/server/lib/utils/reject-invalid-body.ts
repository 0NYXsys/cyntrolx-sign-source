import { AppErrorCode } from '@documenso/lib/errors/app-error';
import type { sValidator } from '@hono/standard-validator';

/**
 * Validation hook for `sValidator` that answers an invalid request with a
 * short 400 in the `AppError` response shape.
 *
 * The default hook replies with the whole request body (`data`, which for the
 * sign-in routes includes the password) and every issue. The body is up to the
 * 1 MiB request limit, so a bad request could be echoed back in full.
 */
export const rejectInvalidBody: Parameters<typeof sValidator>[2] = (result, c) => {
  if (!result.success) {
    return c.json(
      {
        code: AppErrorCode.INVALID_REQUEST,
        message: 'Invalid request body',
        statusCode: 400,
      },
      400,
    );
  }
};
