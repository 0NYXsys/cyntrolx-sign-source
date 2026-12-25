import { OrganisationMemberRole } from '@prisma/client';
import { describe, expect, it } from 'vitest';

import { AppError } from '../../errors/app-error';
import { getOidcTenantSettings, type OidcTenantSettings, readOidcTenant, toTenantUrlSlug } from './oidc-tenant-claims';

const settings: OidcTenantSettings = {
  tenantClaim: 'tenant',
  tenantNameClaim: 'tenant_name',
  roleClaim: 'tenant_role',
  isRequired: true,
};

describe('getOidcTenantSettings', () => {
  it('is off unless a tenant claim is configured', () => {
    expect(getOidcTenantSettings({})).toBeNull();
    expect(getOidcTenantSettings({ NEXT_PRIVATE_OIDC_TENANT_CLAIM: '  ' })).toBeNull();
  });

  it('reads the claim names and the required flag', () => {
    expect(
      getOidcTenantSettings({
        NEXT_PRIVATE_OIDC_TENANT_CLAIM: 'org_id',
        NEXT_PRIVATE_OIDC_TENANT_ROLE_CLAIM: 'org_role',
        NEXT_PRIVATE_OIDC_TENANT_REQUIRED: 'true',
      }),
    ).toEqual({ tenantClaim: 'org_id', tenantNameClaim: 'tenant_name', roleClaim: 'org_role', isRequired: true });
  });
});

describe('readOidcTenant', () => {
  it('returns the tenant with its display name and role', () => {
    expect(
      readOidcTenant({ tenant: ' acme-eu ', tenant_name: 'Acme Europe', tenant_role: 'Manager' }, settings),
    ).toEqual({ id: 'acme-eu', name: 'Acme Europe', role: OrganisationMemberRole.MANAGER });
  });

  it('falls back to the tenant value as name and to member as role', () => {
    expect(readOidcTenant({ tenant: 'acme', tenant_role: 'owner' }, settings)).toEqual({
      id: 'acme',
      name: 'acme',
      role: OrganisationMemberRole.MEMBER,
    });
  });

  it('takes the highest known role from a list', () => {
    expect(readOidcTenant({ tenant: 'acme', tenant_role: ['member', 'admin'] }, settings)?.role).toBe(
      OrganisationMemberRole.ADMIN,
    );
  });

  it('ignores the role claim when none is configured', () => {
    expect(readOidcTenant({ tenant: 'acme', tenant_role: 'admin' }, { ...settings, roleClaim: null })?.role).toBe(
      OrganisationMemberRole.MEMBER,
    );
  });

  it('treats an absent or empty claim as no tenant', () => {
    expect(readOidcTenant({}, settings)).toBeNull();
    expect(readOidcTenant({ tenant: '' }, settings)).toBeNull();
    expect(readOidcTenant({ tenant: [] }, settings)).toBeNull();
  });

  it('accepts a list that names one tenant', () => {
    expect(readOidcTenant({ tenant: ['acme', 'acme'] }, settings)?.id).toBe('acme');
  });

  it('rejects a list that names several tenants', () => {
    expect(() => readOidcTenant({ tenant: ['acme', 'globex'] }, settings)).toThrow(AppError);
  });

  it('rejects a claim that is not a string', () => {
    expect(() => readOidcTenant({ tenant: 42 }, settings)).toThrow(AppError);
    expect(() => readOidcTenant({ tenant: { id: 'acme' } }, settings)).toThrow(AppError);
  });

  it('rejects an oversized tenant value', () => {
    expect(() => readOidcTenant({ tenant: 'a'.repeat(129) }, settings)).toThrow(AppError);
  });
});

describe('toTenantUrlSlug', () => {
  it('produces a valid team URL from arbitrary tenant values', () => {
    const valid = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

    for (const value of ['Acme GmbH', 'tenant_42', 'Société Générale', '550e8400-e29b-41d4-a716-446655440000']) {
      const slug = toTenantUrlSlug(value);

      expect(slug).toMatch(valid);
      expect(slug.length).toBeGreaterThanOrEqual(3);
      expect(slug.length).toBeLessThanOrEqual(24);
    }

    expect(toTenantUrlSlug('Société Générale')).toBe('societe-generale');
  });

  it('pads values that are too short or reserved', () => {
    expect(toTenantUrlSlug('ab')).toBe('tenant-ab');
    expect(toTenantUrlSlug('!!!')).toBe('tenant');
    expect(toTenantUrlSlug('settings')).toBe('tenant-settings');
  });
});
