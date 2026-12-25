import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  boundValidationIssues,
  getValidationIssueCount,
  getValidationIssues,
  MAX_ERROR_MESSAGE_LENGTH,
  MAX_REPORTED_VALIDATION_ISSUES,
  summarizeValidationIssues,
} from './validation-issues';

const parseError = (schema: z.ZodTypeAny, input: unknown) => {
  const result = schema.safeParse(input);

  if (result.success) {
    throw new Error('expected the input to be invalid');
  }

  return result.error;
};

describe('validation issues', () => {
  it('recognises zod errors only', () => {
    expect(getValidationIssues(parseError(z.number(), 'x'))).toHaveLength(1);
    expect(getValidationIssues(new Error('x'))).toBeNull();
    expect(getValidationIssues({ name: 'ZodError', issues: 'not an array' })).toBeNull();
    expect(getValidationIssues(null)).toBeNull();
  });

  it('bounds an error with thousands of issues to a few small ones', () => {
    const error = parseError(z.array(z.number()), Array(5000).fill('x'));

    expect(error.issues).toHaveLength(5000);

    boundValidationIssues(error);

    expect(error.issues).toHaveLength(MAX_REPORTED_VALIDATION_ISSUES);
    expect(getValidationIssueCount(error)).toBe(5000);
    expect(error.issues[0]).toEqual({
      code: 'invalid_type',
      path: [0],
      message: 'Expected number, received string',
      expected: 'number',
      received: 'string',
    });

    // zod builds its message from the issues, so it is small too.
    expect(error.message.length).toBeLessThan(5000);
  });

  it('is idempotent', () => {
    const error = parseError(z.array(z.number()), Array(50).fill('x'));

    boundValidationIssues(error);
    boundValidationIssues(error);

    expect(getValidationIssueCount(error)).toBe(50);
  });

  it('never echoes input values', () => {
    const secret = `secret-${'x'.repeat(5000)}`;

    const enumError = parseError(z.object({ role: z.enum(['A', 'B']) }), { role: secret });
    const unionError = parseError(z.union([z.literal('a'), z.object({ a: z.number() })]), { a: secret });
    const keysError = parseError(z.object({}).strict(), { [secret]: 1 });
    const literalError = parseError(z.literal('a'), { nested: secret });

    for (const error of [enumError, unionError, keysError, literalError]) {
      boundValidationIssues(error);

      const json = JSON.stringify(error.issues);

      expect(json).not.toContain('x'.repeat(300));
      expect(json.length).toBeLessThan(2000);
    }
  });

  it('shortens long paths and messages', () => {
    const error = parseError(
      z.string().refine(() => false, { message: 'm'.repeat(1000) }),
      'x',
    );

    boundValidationIssues(error);

    expect(error.issues[0].message.length).toBeLessThan(250);
  });

  it('summarises the first issues and counts the rest', () => {
    const error = parseError(z.object({ value: z.array(z.number()) }), { value: Array(1000).fill('x') });

    boundValidationIssues(error);

    expect(summarizeValidationIssues(error)).toBe(
      'Invalid input: value[0]: Expected number, received string; value[1]: Expected number, received string; ' +
        'value[2]: Expected number, received string (and 997 more issues)',
    );
  });

  it('summarises an unbounded error without reading every issue', () => {
    const error = parseError(z.array(z.number()), Array(100_000).fill('x'));

    const summary = summarizeValidationIssues(error);

    expect(summary).toContain('(and 99997 more issues)');
    expect(summary.length).toBeLessThanOrEqual(MAX_ERROR_MESSAGE_LENGTH + 3);
  });

  it('keeps a summary of a single root issue short', () => {
    expect(summarizeValidationIssues(parseError(z.number(), 'x'))).toBe(
      'Invalid input: (root): Expected number, received string',
    );
  });
});
