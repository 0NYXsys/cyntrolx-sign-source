import { toTenantUrlSlug } from '@documenso/lib/server-only/oidc-tenant/oidc-tenant-claims';
import { provisionOidcTenant } from '@documenso/lib/server-only/oidc-tenant/provision-oidc-tenant';
import { nanoid } from '@documenso/lib/universal/id';
import { prisma } from '@documenso/prisma';
import { seedUser } from '@documenso/prisma/seed/users';
import { expect, test } from '@playwright/test';
import { OrganisationMemberRole, OrganisationType } from '@prisma/client';

// Runs provisioning against the real database: no browser and no identity provider needed.
test.describe.configure({ mode: 'parallel' });

const newTenantId = () => `Tenant ${nanoid(8)}`;

const createOidcUser = async () =>
  prisma.user.create({
    data: { email: `${nanoid()}@oidc.test.cyntrolx.com`, name: 'OIDC user', emailVerified: new Date() },
  });

const getMemberRole = async (organisationId: string, userId: number) => {
  const member = await prisma.organisationMember.findUniqueOrThrow({
    where: { userId_organisationId: { userId, organisationId } },
    include: { organisationGroupMembers: { include: { group: true } } },
  });

  return member.organisationGroupMembers.map(({ group }) => group.organisationRole);
};

test('[CYNTROLX OIDC TENANT]: first user creates the tenant workspace, later users join it', async () => {
  const tenantId = newTenantId();
  const [first, second] = [await createOidcUser(), await createOidcUser()];

  const created = await provisionOidcTenant({
    userId: first.id,
    tenant: { id: tenantId, name: 'Acme Europe', role: OrganisationMemberRole.MEMBER },
  });

  expect(created.isNewTenant).toBe(true);

  const organisation = await prisma.organisation.findUniqueOrThrow({
    where: { id: created.organisationId },
    include: { teams: true, oidcTenant: true },
  });

  expect(organisation.type).toBe(OrganisationType.ORGANISATION);
  expect(organisation.name).toBe('Acme Europe');
  expect(organisation.ownerUserId).toBe(first.id);
  expect(organisation.oidcTenant?.tenant).toBe(tenantId);
  expect(organisation.teams.map((team) => team.id)).toEqual([created.teamId]);
  expect(await getMemberRole(organisation.id, first.id)).toEqual([OrganisationMemberRole.ADMIN]);

  const joined = await provisionOidcTenant({
    userId: second.id,
    tenant: { id: tenantId, name: 'Ignored on join', role: OrganisationMemberRole.MANAGER },
  });

  expect(joined).toEqual({
    organisationId: organisation.id,
    teamId: created.teamId,
    isNewTenant: false,
    isNewMember: true,
  });
  expect(await getMemberRole(organisation.id, second.id)).toEqual([OrganisationMemberRole.MANAGER]);

  // The team inherits organisation membership, so the second user reaches it without a team invite.
  const teamForSecondUser = await prisma.team.findFirst({
    where: {
      id: created.teamId,
      teamGroups: {
        some: {
          organisationGroup: { organisationGroupMembers: { some: { organisationMember: { userId: second.id } } } },
        },
      },
    },
  });

  expect(teamForSecondUser?.id).toBe(created.teamId);
});

test('[CYNTROLX OIDC TENANT]: provisioning again leaves an existing member unchanged', async () => {
  const tenant = { id: newTenantId(), name: 'Globex', role: OrganisationMemberRole.MEMBER };
  const user = await createOidcUser();

  const first = await provisionOidcTenant({ userId: user.id, tenant });
  const again = await provisionOidcTenant({
    userId: user.id,
    tenant: { ...tenant, role: OrganisationMemberRole.MEMBER },
  });

  expect(again).toEqual({ ...first, isNewTenant: false, isNewMember: false });
  expect(await prisma.organisationMember.count({ where: { organisationId: first.organisationId } })).toBe(1);
  expect(await getMemberRole(first.organisationId, user.id)).toEqual([OrganisationMemberRole.ADMIN]);
});

test('[CYNTROLX OIDC TENANT]: an organisation renamed to the tenant URL does not capture its users', async () => {
  const tenantId = newTenantId();
  const { organisation: squatter } = await seedUser({ isPersonalOrganisation: false });

  await prisma.organisation.update({ where: { id: squatter.id }, data: { url: toTenantUrlSlug(tenantId) } });

  const user = await createOidcUser();
  const result = await provisionOidcTenant({
    userId: user.id,
    tenant: { id: tenantId, name: 'Initech', role: OrganisationMemberRole.MEMBER },
  });

  expect(result.organisationId).not.toBe(squatter.id);
  expect(await prisma.organisationMember.count({ where: { organisationId: squatter.id, userId: user.id } })).toBe(0);

  const tenantOrganisation = await prisma.organisation.findUniqueOrThrow({ where: { id: result.organisationId } });

  expect(tenantOrganisation.url).not.toBe(squatter.url);
  expect(tenantOrganisation.url.startsWith(`${toTenantUrlSlug(tenantId)}-`)).toBe(true);
});

test('[CYNTROLX OIDC TENANT]: a deleted tenant team is recreated on the next sign-in', async () => {
  const tenant = { id: newTenantId(), name: 'Umbrella', role: OrganisationMemberRole.MEMBER };
  const [owner, member] = [await createOidcUser(), await createOidcUser()];

  const created = await provisionOidcTenant({ userId: owner.id, tenant });

  await prisma.team.delete({ where: { id: created.teamId } });

  const result = await provisionOidcTenant({ userId: member.id, tenant });

  expect(result.organisationId).toBe(created.organisationId);
  expect(result.teamId).not.toBe(created.teamId);

  const link = await prisma.oidcTenant.findUniqueOrThrow({ where: { tenant: tenant.id } });

  expect(link.teamId).toBe(result.teamId);
});

test('[CYNTROLX OIDC TENANT]: simultaneous first sign-ins end up in one organisation', async () => {
  const tenant = { id: newTenantId(), name: `Hooli ${nanoid(6)}`, role: OrganisationMemberRole.MEMBER };
  const users = await Promise.all([createOidcUser(), createOidcUser(), createOidcUser()]);

  const results = await Promise.all(users.map(async (user) => provisionOidcTenant({ userId: user.id, tenant })));

  const organisationIds = new Set(results.map((result) => result.organisationId));

  expect(organisationIds.size).toBe(1);
  expect(results.filter((result) => result.isNewTenant)).toHaveLength(1);
  expect(await prisma.organisation.count({ where: { name: tenant.name } })).toBe(1);
  expect(await prisma.organisationMember.count({ where: { organisationId: results[0].organisationId } })).toBe(3);
});
