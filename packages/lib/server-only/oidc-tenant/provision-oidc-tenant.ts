import { prisma } from '@documenso/prisma';
import { OrganisationType, Prisma } from '@prisma/client';

import { AppError, AppErrorCode } from '../../errors/app-error';
import { INTERNAL_CLAIM_ID } from '../../types/subscription';
import { alphaid } from '../../universal/id';
import { logger } from '../../utils/logger';
import { addUserToOrganisation } from '../organisation/accept-organisation-invitation';
import { createOrganisation } from '../organisation/create-organisation';
import { deleteOrganisation } from '../organisation/delete-organisation';
import { getSubscriptionClaim } from '../subscription/get-subscription-claim';
import { createTeam } from '../team/create-team';
import { type OidcTenant, toTenantUrlSlug } from './oidc-tenant-claims';

export type ProvisionOidcTenantOptions = {
  userId: number;
  tenant: OidcTenant;
};

export type ProvisionOidcTenantResult = {
  organisationId: string;
  teamId: number;
  /** True when this call created the tenant's organisation (the user is its owner). */
  isNewTenant: boolean;
  /** True when this call added the user to an existing tenant organisation. */
  isNewMember: boolean;
};

/**
 * Puts a user into the organisation and team of their OIDC tenant, creating both on the
 * tenant's first sign-in. Safe to call on every sign-in: an existing member is left as is.
 *
 * - First user of a tenant: becomes the organisation owner (admin) and the team is created
 *   with inherited membership, so every later organisation member can use it.
 * - Later users: join the organisation with the role from the tenant claim (default member).
 *   Roles are only applied on join; change them in the app afterwards.
 * - The tenant to organisation link lives in the `OidcTenant` table, never in the
 *   organisation URL, so renaming an organisation cannot capture another tenant's users.
 */
export const provisionOidcTenant = async ({
  userId,
  tenant,
}: ProvisionOidcTenantOptions): Promise<ProvisionOidcTenantResult> => {
  const existing = await findTenantLink(tenant.id, userId);

  if (!existing) {
    const created = await createTenant({ userId, tenant });

    if (created) {
      return { ...created, isNewTenant: true, isNewMember: false };
    }
  }

  const link = existing ?? (await findTenantLink(tenant.id, userId));

  if (!link) {
    throw new AppError(AppErrorCode.UNKNOWN_ERROR, {
      message: `OIDC tenant "${tenant.id}" could not be provisioned`,
    });
  }

  let isNewMember = false;

  if (link.organisation.members.length === 0) {
    isNewMember = await addUserToOrganisation({
      userId,
      organisationId: link.organisationId,
      organisationGroups: link.organisation.groups,
      organisationMemberRole: tenant.role,
      bypassEmail: true,
    })
      .then(() => true)
      .catch((err) => {
        // A parallel sign-in of the same user already added them.
        if (isUniqueViolation(err)) {
          return false;
        }

        throw err;
      });
  }

  const teamId =
    link.teamId ??
    (await recreateTenantTeam({
      tenant,
      organisationId: link.organisationId,
      ownerUserId: link.organisation.ownerUserId,
    }));

  return { organisationId: link.organisationId, teamId, isNewTenant: false, isNewMember };
};

const findTenantLink = async (tenantId: string, userId: number) =>
  prisma.oidcTenant.findUnique({
    where: { tenant: tenantId },
    include: {
      organisation: {
        include: {
          groups: true,
          members: { where: { userId }, select: { id: true } },
        },
      },
    },
  });

/**
 * Creates the organisation, its team and the tenant link. Returns null when another sign-in
 * linked the tenant first; the organisation made here is then removed again.
 */
const createTenant = async ({ userId, tenant }: ProvisionOidcTenantOptions) => {
  const claim = await getSubscriptionClaim(INTERNAL_CLAIM_ID.FREE);

  const organisation = await withUniqueUrl(tenant.id, async (url) =>
    createOrganisation({
      userId,
      name: tenant.name,
      url,
      type: OrganisationType.ORGANISATION,
      claim,
    }),
  );

  let teamId: number;

  try {
    teamId = await createTenantTeam({ tenant, organisationId: organisation.id, ownerUserId: userId });
  } catch (err) {
    // Without a tenant link nothing would ever reuse this organisation.
    await deleteOrganisation({ organisation: { id: organisation.id, teams: [], subscription: null } });

    throw err;
  }

  try {
    await prisma.oidcTenant.create({
      data: { tenant: tenant.id, organisationId: organisation.id, teamId },
    });
  } catch (err) {
    if (!isUniqueViolation(err)) {
      throw err;
    }

    logger.info({ event: 'oidc_tenant.provision_race', tenant: tenant.id, organisationId: organisation.id });

    await deleteOrganisation({ organisation: { id: organisation.id, teams: [{ id: teamId }], subscription: null } });

    return null;
  }

  logger.info({ event: 'oidc_tenant.created', tenant: tenant.id, organisationId: organisation.id, teamId });

  return { organisationId: organisation.id, teamId };
};

const createTenantTeam = async ({
  tenant,
  organisationId,
  ownerUserId,
}: {
  tenant: OidcTenant;
  organisationId: string;
  ownerUserId: number;
}) => {
  // createTeam needs an organisation admin, hence the owner rather than the signing-in user.
  const teamUrl = await withUniqueUrl(tenant.id, async (url) => {
    await createTeam({
      userId: ownerUserId,
      teamName: tenant.name,
      teamUrl: url,
      organisationId,
      inheritMembers: true,
    });

    return url;
  });

  const team = await prisma.team.findUniqueOrThrow({ where: { url: teamUrl }, select: { id: true } });

  return team.id;
};

const recreateTenantTeam = async (options: { tenant: OidcTenant; organisationId: string; ownerUserId: number }) => {
  const teamId = await createTenantTeam(options);

  await prisma.oidcTenant.update({ where: { tenant: options.tenant.id }, data: { teamId } });

  logger.info({ event: 'oidc_tenant.team_recreated', tenant: options.tenant.id, teamId });

  return teamId;
};

/**
 * Runs `create` with the tenant's slug as URL, then with a random suffix while the URL is
 * taken by an unrelated organisation or team.
 */
const withUniqueUrl = async <T>(tenantId: string, create: (url: string) => Promise<T>): Promise<T> => {
  const base = toTenantUrlSlug(tenantId);
  const attempts = [base, `${base}-${alphaid(5)}`, `${base}-${alphaid(5)}`];

  for (const url of attempts) {
    try {
      return await create(url);
    } catch (err) {
      const isTaken = err instanceof AppError && err.code === AppErrorCode.ALREADY_EXISTS;

      if (!isTaken || url === attempts[attempts.length - 1]) {
        throw err;
      }
    }
  }

  throw new AppError(AppErrorCode.UNKNOWN_ERROR);
};

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
