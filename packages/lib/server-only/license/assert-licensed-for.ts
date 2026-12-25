import { AppError, AppErrorCode } from '../../errors/app-error';
import type { LicenseFlag } from '../../types/license';

type AssertLicensedForOptions = {
  /**
   * Override the AppError code thrown when the assertion fails.
   *
   * Defaults to `AppErrorCode.FORBIDDEN`. Callers that need a more specific
   * surface — for example the CSC transport throwing `CSC_UNLICENSED` at
   * transport-create time — pass their own code here.
   */
  errorCode?: string;

  /**
   * Override the AppError message thrown when the assertion fails.
   */
  message?: string;
};

/**
 * Denies every licensed feature: CyntrolX Sign holds no Documenso licence, and the licence
 * client never has a claim to check (see `license-client.ts`). Upstream let the call through
 * whenever `NEXT_PRIVATE_DOCUMENSO_LICENSE_KEY` was set but no claim could be verified, so a
 * key set by mistake would have opened the gated features.
 */
export const assertLicensedFor = (flag: LicenseFlag, options?: AssertLicensedForOptions): Promise<void> => {
  return Promise.reject(
    new AppError(options?.errorCode ?? AppErrorCode.FORBIDDEN, {
      message: options?.message ?? `License does not include the "${flag}" feature.`,
    }),
  );
};
