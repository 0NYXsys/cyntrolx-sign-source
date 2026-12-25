import { afterEach, describe, expect, it } from 'vitest';

import { AppErrorCode } from '../../errors/app-error';
import { ZLicenseClaimSchema } from '../../types/license';
import { assertLicensedFor } from './assert-licensed-for';

const LICENSE_FLAGS = ZLicenseClaimSchema.keyof().options;

describe('assertLicensedFor', () => {
  afterEach(() => {
    delete process.env.NEXT_PRIVATE_DOCUMENSO_LICENSE_KEY;
  });

  it.each([
    ['no licence key', undefined],
    ['a licence key set by mistake', 'a-licence-key-set-by-mistake'],
  ])('denies every licensed feature with %s', async (_label, licenseKey) => {
    if (licenseKey) {
      process.env.NEXT_PRIVATE_DOCUMENSO_LICENSE_KEY = licenseKey;
    }

    for (const flag of LICENSE_FLAGS) {
      await expect(assertLicensedFor(flag)).rejects.toMatchObject({ code: AppErrorCode.FORBIDDEN });
    }
  });
});
