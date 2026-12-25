import { createRequire } from 'node:module';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

// GHSA-mrhx-c7xc-m3w5: these tests fail without patches/zod+3.25.76.patch,
// because zod 3 parses every element of an array that is over its `.max()`.

const ELEMENTS = 500_000;

const countingStringSchema = () => {
  const counter = { walked: 0 };

  const schema = z.preprocess((value) => {
    counter.walked += 1;

    return value;
  }, z.string());

  return { counter, schema };
};

describe('zod array and set bounds (patched)', () => {
  it('rejects an array over its max with one issue, without parsing any element', () => {
    const { counter, schema } = countingStringSchema();
    const body = { ids: new Array<number>(ELEMENTS).fill(0) };

    const startedAt = performance.now();
    const result = z.object({ ids: z.array(schema).max(1000) }).safeParse(body);
    const elapsedMs = performance.now() - startedAt;

    expect(result.success).toBe(false);
    expect(result.error?.issues).toEqual([expect.objectContaining({ code: 'too_big', maximum: 1000, path: ['ids'] })]);
    expect(counter.walked).toBe(0);
    expect(elapsedMs).toBeLessThan(50);
  });

  it('rejects an array longer than its exact length with one issue', () => {
    const { counter, schema } = countingStringSchema();

    const result = z.array(schema).length(2).safeParse([1, 2, 3]);

    expect(result.error?.issues).toEqual([expect.objectContaining({ code: 'too_big', exact: true })]);
    expect(counter.walked).toBe(0);
  });

  it('rejects a set over its max with one issue', () => {
    const { counter, schema } = countingStringSchema();

    const result = z
      .set(schema)
      .max(1)
      .safeParse(new Set([1, 2, 3]));

    expect(result.error?.issues).toEqual([expect.objectContaining({ code: 'too_big', type: 'set' })]);
    expect(counter.walked).toBe(0);
  });

  it('still reports every element issue for an array under its min', () => {
    const result = z.array(z.string()).min(3).safeParse([1, 2]);

    expect(result.error?.issues.map((issue) => [issue.code, issue.path])).toEqual([
      ['too_small', []],
      ['invalid_type', [0]],
      ['invalid_type', [1]],
    ]);
  });

  it('is patched in the CommonJS build as well', () => {
    const { z: zCommonJs } = createRequire(import.meta.url)('zod') as typeof import('zod');

    const result = zCommonJs.array(zCommonJs.string()).max(1).safeParse([1, 2, 3]);

    expect(result.error?.issues.map((issue) => issue.code)).toEqual(['too_big']);
  });
});
