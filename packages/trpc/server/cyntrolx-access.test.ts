import { ADMIN_ONLY_TRPC_PROCEDURES, NON_ADMIN_TRPC_PROCEDURES } from '@documenso/lib/constants/cyntrolx-access';
import { describe, expect, it } from 'vitest';

import { appRouter } from './router';
import { adminMiddleware, authenticatedMiddleware, maybeAuthenticatedMiddleware, procedureMiddleware } from './trpc';

type ProcedureDef = { _def: { middlewares: unknown[] } };

const procedures = (appRouter as unknown as { _def: { procedures: Record<string, ProcedureDef> } })._def.procedures;

const procedurePaths = Object.keys(procedures).sort();

const middlewareFn = (middleware: unknown) => (middleware as { _middlewares: unknown[] })._middlewares[0];

describe('CyntrolX access classification of the tRPC app router', () => {
  it('classifies every procedure exactly once (a new upstream procedure fails here until reviewed)', () => {
    const nonAdmin = Object.keys(NON_ADMIN_TRPC_PROCEDURES);
    const adminOnly = [...ADMIN_ONLY_TRPC_PROCEDURES];

    const classified = new Set([...nonAdmin, ...adminOnly]);

    expect(procedurePaths.filter((path) => !classified.has(path))).toEqual([]);
    expect([...classified].filter((path) => !(path in procedures)).sort()).toEqual([]);
    expect(nonAdmin.filter((path) => adminOnly.includes(path))).toEqual([]);
    expect(new Set(adminOnly).size).toBe(adminOnly.length);

    expect({ total: procedurePaths.length, nonAdmin: nonAdmin.length, adminOnly: adminOnly.length }).toEqual({
      total: nonAdmin.length + adminOnly.length,
      nonAdmin: 28,
      adminOnly: procedurePaths.length - 28,
    });
  });

  it('builds every procedure on a base middleware that enforces the access rule', () => {
    const enforcing = [procedureMiddleware, authenticatedMiddleware, maybeAuthenticatedMiddleware, adminMiddleware].map(
      middlewareFn,
    );

    const unguarded = procedurePaths.filter(
      (path) => !procedures[path]._def.middlewares.some((middleware) => enforcing.includes(middleware)),
    );

    expect(unguarded).toEqual([]);
  });

  it('never opens an instance-admin procedure to non-admins', () => {
    const adminOnlyByBuilder = procedurePaths.filter((path) =>
      procedures[path]._def.middlewares.includes(middlewareFn(adminMiddleware)),
    );

    expect(adminOnlyByBuilder.length).toBeGreaterThan(0);
    expect(adminOnlyByBuilder.filter((path) => path in NON_ADMIN_TRPC_PROCEDURES)).toEqual([]);
  });
});
