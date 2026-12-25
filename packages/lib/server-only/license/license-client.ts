import { prisma } from '@documenso/prisma';

import { IS_BILLING_ENABLED } from '../../constants/app';
import type { TCachedLicense } from '../../types/license';
import { SUBSCRIPTION_CLAIM_FEATURE_FLAGS } from '../../types/subscription';

declare global {
  // eslint-disable-next-line no-var
  var __documenso_license_client__: LicenseClient | undefined;
}

/**
 * CyntrolX Sign never holds a Documenso licence, so this client has no network path: upstream
 * posted the licence key to license.documenso.com (or `INTERNAL_OVERRIDE_LICENSE_SERVER_URL`)
 * on every start and every admin resync. The status is derived locally instead: `NOT_FOUND`,
 * or `UNAUTHORIZED` when billing or an enterprise claim flag is in use, which the admin banner
 * reports. `NEXT_PRIVATE_DOCUMENSO_LICENSE_KEY` is ignored.
 */
export class LicenseClient {
  private cachedLicense: TCachedLicense | null = null;

  private constructor() {}

  /**
   * Uses globalThis to store the singleton instance so that it's shared across
   * different bundles (e.g. Hono and Remix) at runtime.
   */
  public static async start(): Promise<void> {
    if (globalThis.__documenso_license_client__) {
      return;
    }

    const instance = new LicenseClient();

    globalThis.__documenso_license_client__ = instance;

    await instance.initialize();
  }

  public static getInstance(): LicenseClient | null {
    return globalThis.__documenso_license_client__ ?? null;
  }

  public getCachedLicense(): Promise<TCachedLicense | null> {
    return Promise.resolve(this.cachedLicense);
  }

  /**
   * Re-derives the status from the database (the admin "resync" button).
   */
  public async resync(): Promise<void> {
    await this.initialize();
  }

  private async initialize(): Promise<void> {
    const unauthorizedFlagUsage = await this.checkUnauthorizedFlagUsage();

    const derivedStatus: TCachedLicense['derivedStatus'] = unauthorizedFlagUsage ? 'UNAUTHORIZED' : 'NOT_FOUND';

    this.cachedLicense = {
      lastChecked: new Date().toISOString(),
      license: null,
      unauthorizedFlagUsage,
      derivedStatus,
    };

    console.log(`[License] No licence server contacted; status derived locally: ${derivedStatus}`);
  }

  /**
   * Without a licence every enterprise flag is unauthorised, and so is billing.
   */
  private async checkUnauthorizedFlagUsage(): Promise<boolean> {
    if (IS_BILLING_ENABLED()) {
      return true;
    }

    const enterpriseFlags = Object.values(SUBSCRIPTION_CLAIM_FEATURE_FLAGS).filter((flag) => flag.isEnterprise);

    try {
      const organisationClaimWithEnterpriseFlag = await prisma.organisationClaim.findFirst({
        where: {
          OR: enterpriseFlags.map((flag) => ({
            flags: {
              path: [flag.key],
              equals: true,
            },
          })),
        },
        select: {
          id: true,
        },
      });

      return organisationClaimWithEnterpriseFlag !== null;
    } catch (error) {
      console.error('[License] Failed to check unauthorized flag usage:', error);

      return false;
    }
  }
}
