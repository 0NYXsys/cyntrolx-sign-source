import { Role } from '@prisma/client';
import { afterEach, describe, expect, it } from 'vitest';

import {
  isPagePathAllowedForNonAdmin,
  isRecipientOnlyUser,
  isTrpcProcedureAllowedForNonAdmin,
  resolveRolesFromPlatformAdminClaim,
} from './cyntrolx-access';

describe('resolveRolesFromPlatformAdminClaim', () => {
  it('grants ADMIN only for the boolean true', () => {
    expect(resolveRolesFromPlatformAdminClaim([Role.USER], { cx_platform_admin: true })).toEqual({
      roles: [Role.USER, Role.ADMIN],
      isPlatformAdmin: true,
      change: 'promoted',
    });

    for (const value of [false, 'true', 1, null, ['true'], { admin: true }]) {
      expect(resolveRolesFromPlatformAdminClaim([Role.USER], { cx_platform_admin: value })).toMatchObject({
        roles: [Role.USER],
        change: null,
      });
    }
  });

  it('demotes an admin when the claim is false or missing', () => {
    expect(resolveRolesFromPlatformAdminClaim([Role.USER, Role.ADMIN], { cx_platform_admin: false })).toEqual({
      roles: [Role.USER],
      isPlatformAdmin: false,
      change: 'demoted',
    });

    expect(resolveRolesFromPlatformAdminClaim([Role.ADMIN], {})).toMatchObject({
      roles: [Role.USER],
      change: 'demoted',
    });
  });

  it('ignores workspace roles in other claims', () => {
    expect(
      resolveRolesFromPlatformAdminClaim([Role.USER], { tenant_role: 'admin', roles: ['admin', 'owner'] }),
    ).toMatchObject({ roles: [Role.USER], change: null });
  });

  it('reports no change for an admin who stays admin', () => {
    expect(resolveRolesFromPlatformAdminClaim([Role.USER, Role.ADMIN], { cx_platform_admin: true }).change).toBeNull();
  });
});

describe('isTrpcProcedureAllowedForNonAdmin', () => {
  it('allows recipient, inbox and own-account procedures only', () => {
    expect(isTrpcProcedureAllowedForNonAdmin('recipient.completeDocumentWithToken')).toBe(true);
    expect(isTrpcProcedureAllowedForNonAdmin('document.inbox.find')).toBe(true);
    expect(isTrpcProcedureAllowedForNonAdmin('profile.updateProfile')).toBe(true);

    expect(isTrpcProcedureAllowedForNonAdmin('envelope.create')).toBe(false);
    expect(isTrpcProcedureAllowedForNonAdmin('envelope.distribute')).toBe(false);
    expect(isTrpcProcedureAllowedForNonAdmin('apiToken.create')).toBe(false);
    expect(isTrpcProcedureAllowedForNonAdmin('a.procedure.added.upstream')).toBe(false);
  });

  it('does not treat object prototype keys as allowed', () => {
    expect(isTrpcProcedureAllowedForNonAdmin('toString')).toBe(false);
    expect(isTrpcProcedureAllowedForNonAdmin('__proto__')).toBe(false);
    expect(isTrpcProcedureAllowedForNonAdmin('constructor')).toBe(false);
  });
});

describe('isPagePathAllowedForNonAdmin', () => {
  it('allows the inbox and own profile and security pages', () => {
    for (const path of [
      '/inbox',
      '/inbox/',
      '/inbox.data',
      '/settings/profile',
      '/settings/security',
      '/settings/security/passkeys',
      '/settings/security/sessions.data',
    ]) {
      expect(isPagePathAllowedForNonAdmin(path), path).toBe(true);
    }
  });

  it('refuses every other page of the signed-in area', () => {
    for (const path of [
      '/',
      '/dashboard',
      '/t/acme/documents',
      '/t/acme/templates',
      '/t/acme/settings/api-tokens',
      '/o/acme/settings/members',
      '/admin',
      '/settings/organisations',
      '/settings/billing',
      '/settings/profile-x',
      '/inboxes',
      '/inbox.evil',
    ]) {
      expect(isPagePathAllowedForNonAdmin(path), path).toBe(false);
    }
  });

  it('strips the configured base path', () => {
    expect(isPagePathAllowedForNonAdmin('/ESign/inbox', '/ESign')).toBe(true);
    expect(isPagePathAllowedForNonAdmin('/ESign/t/acme/documents', '/ESign')).toBe(false);
  });
});

describe('isRecipientOnlyUser', () => {
  const original = process.env.CYNTROLX_SIGN_ADMIN_ONLY_AUTHORING;

  afterEach(() => {
    if (original === undefined) {
      delete process.env.CYNTROLX_SIGN_ADMIN_ONLY_AUTHORING;
    } else {
      process.env.CYNTROLX_SIGN_ADMIN_ONLY_AUTHORING = original;
    }
  });

  it('is on unless explicitly switched off', () => {
    delete process.env.CYNTROLX_SIGN_ADMIN_ONLY_AUTHORING;
    expect(isRecipientOnlyUser({ roles: [Role.USER] })).toBe(true);
    expect(isRecipientOnlyUser({ roles: [Role.USER, Role.ADMIN] })).toBe(false);

    process.env.CYNTROLX_SIGN_ADMIN_ONLY_AUTHORING = '0';
    expect(isRecipientOnlyUser({ roles: [Role.USER] })).toBe(true);

    process.env.CYNTROLX_SIGN_ADMIN_ONLY_AUTHORING = 'false';
    expect(isRecipientOnlyUser({ roles: [Role.USER] })).toBe(false);
  });
});
