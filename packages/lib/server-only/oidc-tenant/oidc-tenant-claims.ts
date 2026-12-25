import { OrganisationMemberRole } from '@prisma/client';

import { PROTECTED_TEAM_URLS } from '../../constants/teams';
import { AppError, AppErrorCode } from '../../errors/app-error';

export type OidcTenantSettings = {
  /** ID-token claim that names the tenant, e.g. `tenant`. */
  tenantClaim: string;
  /** Optional claim with a display name for the tenant. Falls back to the tenant value. */
  tenantNameClaim: string;
  /** Optional claim with the user's role in the tenant: `admin`, `manager` or `member`. */
  roleClaim: string | null;
  /** Refuse OIDC sign-in when the tenant claim is missing. */
  isRequired: boolean;
};

export type OidcTenant = {
  id: string;
  name: string;
  role: OrganisationMemberRole;
};

const MAX_TENANT_ID_LENGTH = 128;
const MAX_TENANT_NAME_LENGTH = 100;

// Team URLs allow 3-30 characters; leave room for a "-xxxxx" collision suffix.
const MAX_SLUG_LENGTH = 24;

const ROLE_RANK: Record<string, OrganisationMemberRole> = {
  admin: OrganisationMemberRole.ADMIN,
  manager: OrganisationMemberRole.MANAGER,
  member: OrganisationMemberRole.MEMBER,
};

const ROLE_ORDER: OrganisationMemberRole[] = [
  OrganisationMemberRole.ADMIN,
  OrganisationMemberRole.MANAGER,
  OrganisationMemberRole.MEMBER,
];

/**
 * Reads the tenant settings from the environment. Returns null when provisioning is off
 * (`NEXT_PRIVATE_OIDC_TENANT_CLAIM` unset), which keeps the upstream behaviour: every new
 * user gets a personal organisation.
 */
export const getOidcTenantSettings = (env: Record<string, string | undefined> = process.env) => {
  const tenantClaim = env.NEXT_PRIVATE_OIDC_TENANT_CLAIM?.trim();

  if (!tenantClaim) {
    return null;
  }

  return {
    tenantClaim,
    tenantNameClaim: env.NEXT_PRIVATE_OIDC_TENANT_NAME_CLAIM?.trim() || 'tenant_name',
    roleClaim: env.NEXT_PRIVATE_OIDC_TENANT_ROLE_CLAIM?.trim() || null,
    isRequired: env.NEXT_PRIVATE_OIDC_TENANT_REQUIRED === 'true',
  } satisfies OidcTenantSettings;
};

/**
 * Extracts the tenant from decoded ID-token claims.
 *
 * Returns null when the claim is absent or empty. Throws INVALID_REQUEST when it is present
 * but unusable: not a string, longer than 128 characters, or a list naming more than one
 * tenant (a user belongs to exactly one tenant here; picking one silently would put them in
 * the wrong workspace).
 */
export const readOidcTenant = (claims: Record<string, unknown>, settings: OidcTenantSettings): OidcTenant | null => {
  const tenantId = readSingleString(claims[settings.tenantClaim], settings.tenantClaim);

  if (!tenantId) {
    return null;
  }

  if (tenantId.length > MAX_TENANT_ID_LENGTH) {
    throw new AppError(AppErrorCode.INVALID_REQUEST, {
      message: `OIDC claim "${settings.tenantClaim}" is longer than ${MAX_TENANT_ID_LENGTH} characters`,
    });
  }

  const rawName = claims[settings.tenantNameClaim];
  const name =
    typeof rawName === 'string' && rawName.trim().length > 0
      ? rawName.trim().slice(0, MAX_TENANT_NAME_LENGTH)
      : tenantId.slice(0, MAX_TENANT_NAME_LENGTH);

  return {
    id: tenantId,
    name,
    role: settings.roleClaim ? readRole(claims[settings.roleClaim]) : OrganisationMemberRole.MEMBER,
  };
};

/**
 * Turns a tenant value into a string that passes the team and organisation URL rules
 * (lowercase letters, digits and single dashes, 3-30 characters, not reserved).
 */
export const toTenantUrlSlug = (value: string): string => {
  const slug = value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/g, '');

  if (slug.length < 3 || PROTECTED_TEAM_URLS.includes(slug)) {
    return `tenant-${slug}`.replace(/-+$/g, '').slice(0, MAX_SLUG_LENGTH);
  }

  return slug;
};

const readSingleString = (value: unknown, claimName: string): string | null => {
  const values = Array.isArray(value) ? value : [value];
  const strings = values.filter((item) => item !== undefined && item !== null);

  if (strings.length === 0) {
    return null;
  }

  if (strings.some((item) => typeof item !== 'string')) {
    throw new AppError(AppErrorCode.INVALID_REQUEST, {
      message: `OIDC claim "${claimName}" must be a string`,
    });
  }

  const trimmed = [...new Set(strings.map((item) => String(item).trim()).filter((item) => item.length > 0))];

  if (trimmed.length > 1) {
    throw new AppError(AppErrorCode.INVALID_REQUEST, {
      message: `OIDC claim "${claimName}" names more than one tenant`,
    });
  }

  return trimmed[0] ?? null;
};

const readRole = (value: unknown): OrganisationMemberRole => {
  const values = (Array.isArray(value) ? value : [value]).filter((item): item is string => typeof item === 'string');

  const roles = values
    .map((item) => ROLE_RANK[item.trim().toLowerCase()])
    .filter((role): role is OrganisationMemberRole => role !== undefined);

  return ROLE_ORDER.find((role) => roles.includes(role)) ?? OrganisationMemberRole.MEMBER;
};
