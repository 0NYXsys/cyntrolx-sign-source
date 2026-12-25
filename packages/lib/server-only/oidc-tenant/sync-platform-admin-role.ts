import { prisma } from '@documenso/prisma';

import { resolveRolesFromPlatformAdminClaim } from '../../constants/cyntrolx-access';
import { logger } from '../../utils/logger';

type SyncPlatformAdminRoleOptions = {
  userId: number;
  claims: Record<string, unknown>;
};

/**
 * Sets the user's instance role from the console's `cx_platform_admin` claim on
 * every sign-in through the instance OIDC provider: ADMIN when the claim is
 * `true`, plain USER otherwise. The console is the only source of the admin
 * role; a role set by hand (break-glass) lasts until the user's next sign-in.
 */
export const syncPlatformAdminRole = async ({ userId, claims }: SyncPlatformAdminRoleOptions) => {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { roles: true },
  });

  const { roles, change } = resolveRolesFromPlatformAdminClaim(user.roles, claims);

  if (!change) {
    return;
  }

  await prisma.user.update({
    where: { id: userId },
    data: { roles },
  });

  logger.info({
    event: change === 'promoted' ? 'cyntrolx.platform_admin.promoted' : 'cyntrolx.platform_admin.demoted',
    userId,
    roles,
  });
};
