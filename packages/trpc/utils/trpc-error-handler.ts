import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import {
  boundValidationIssues,
  getValidationIssues,
  summarizeValidationIssues,
  truncateErrorText,
} from '@documenso/lib/universal/validation-issues';
import { logger } from '@documenso/lib/utils/logger';
import type { ErrorHandlerOptions } from '@trpc/server/unstable-core-do-not-import';

import type { TrpcContext } from '../server/context';

// Parameters<NonNullable<Parameters<typeof trpcServer>[0]['onError']>>[0], // :-)
export const handleTrpcRouterError = (
  { error, ctx, path }: Pick<ErrorHandlerOptions<TrpcContext>, 'error' | 'path' | 'ctx'>,
  _source: 'trpc' | 'apiV1' | 'apiV2',
) => {
  // Runs before the response is built. A zod error keeps every issue and its
  // message pretty-prints them all, so shrink it here, before the logger below
  // or a response (the `/api/v2` body echoes `issues`) reads either.
  if (getValidationIssues(error.cause)) {
    boundValidationIssues(error.cause);
    error.message = summarizeValidationIssues(error.cause);
  }

  const appError = AppError.parseError(error.cause || error);

  const isAppError = error.cause instanceof AppError;

  // Only log AppErrors that are explicitly set to 500 or the error code
  // is in the errorCodesToAlertOn list.
  const isLoggableAppError = isAppError && (appError.statusCode === 500 || errorCodesToAlertOn.includes(appError.code));

  // Only log TRPC errors that are in the `errorCodesToAlertOn` list and is
  // not an AppError.
  const isLoggableTrpcError = !isAppError && errorCodesToAlertOn.includes(error.code);

  const appErrorJson = AppError.toJSON(appError);

  const errorLogger = (ctx?.logger || logger).child({
    status: 'error',
    appError: {
      ...appErrorJson,
      ...(appErrorJson.message !== undefined && { message: truncateErrorText(appErrorJson.message) }),
    },
    path,
  });

  // Only fully log the error on certain conditions since some errors are expected.
  if (isLoggableAppError || isLoggableTrpcError) {
    errorLogger.error(error);
  } else {
    errorLogger.info('TRPC_ERROR_HANDLER');
  }
};

const errorCodesToAlertOn = [AppErrorCode.UNKNOWN_ERROR, 'INTERNAL_SERVER_ERROR'];
