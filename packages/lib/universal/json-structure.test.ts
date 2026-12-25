import { describe, expect, it } from 'vitest';

import { REQUEST_INPUT_LIMITS } from '../constants/request-input-limits';
import type { JsonStructureLimits } from './json-structure';
import { describeJsonStructureViolation, findJsonStructureViolation } from './json-structure';

const LIMITS: JsonStructureLimits = {
  maxDepth: 4,
  maxArrayLength: 5,
  maxObjectKeys: 3,
  maxNodes: 20,
  maxStringLength: 10,
  longStringFields: { value: 100 },
};

const encode = (text: string) => new TextEncoder().encode(text);

/**
 * Runs the scan on the text and on its UTF-8 bytes, which must agree.
 */
const scan = (text: string, limits = LIMITS) => {
  const fromText = findJsonStructureViolation(text, limits);
  const fromBytes = findJsonStructureViolation(encode(text), limits);

  expect(fromBytes).toEqual(fromText);

  return fromText;
};

describe('findJsonStructureViolation', () => {
  it('accepts documents within the limits', () => {
    expect(scan('{"a":[1,2,3],"b":{"c":"short"},"d":null}')).toBeNull();
    expect(scan('[]')).toBeNull();
    expect(scan('"text"')).toBeNull();
    expect(scan('  42  ')).toBeNull();
    expect(scan('')).toBeNull();
  });

  it('rejects an array with too many items and says where', () => {
    expect(scan('{"a":{"list":[1,2,3,4,5,6]}}')).toEqual({ reason: 'arrayLength', limit: 5, path: 'a.list[5]' });
    expect(scan('[1,2,3,4,5]')).toBeNull();
  });

  it('counts array items of every type', () => {
    expect(scan('[{},[],"",0,true,null]')).toMatchObject({ reason: 'arrayLength' });
    expect(scan('[{},[],"",0,true]')).toBeNull();
  });

  it('rejects an object with too many keys', () => {
    expect(scan('{"a":1,"b":2,"c":3,"d":4}')).toEqual({ reason: 'objectKeys', limit: 3, path: '(root)' });
    expect(scan('{"a":{"w":1,"x":2,"y":3,"z":4}}')).toEqual({ reason: 'objectKeys', limit: 3, path: 'a' });
    expect(scan('{"a":1,"b":2,"c":3}')).toBeNull();
  });

  it('rejects nesting deeper than the limit', () => {
    expect(scan('[[[[]]]]')).toBeNull();
    expect(scan('[[[[[]]]]]')).toEqual({ reason: 'depth', limit: 4, path: '[0][0][0][0]' });
    expect(scan('{"a":{"b":{"c":{"d":{}}}}}')).toMatchObject({ reason: 'depth', path: 'a.b.c.d' });
  });

  it('rejects a document with too many values even when every array is short', () => {
    const fourArrays = '[[1,2,3,4],[1,2,3,4],[1,2,3,4],[1,2,3,4],[1,2,3,4]]';

    expect(scan(fourArrays)).toEqual({ reason: 'nodes', limit: 20, path: '[3][3]' });
    expect(scan('[[1,2,3,4],[1,2,3,4],[1,2,3,4]]')).toBeNull();
  });

  it('does not count object keys as values', () => {
    expect(scan('{"a":1,"b":2,"c":3}', { ...LIMITS, maxNodes: 4 })).toBeNull();
    expect(scan('{"a":1,"b":2,"c":3}', { ...LIMITS, maxNodes: 3 })).toMatchObject({ reason: 'nodes' });
  });

  it('rejects strings over the limit, including keys', () => {
    expect(scan('{"name":"0123456789"}')).toBeNull();
    expect(scan('{"name":"0123456789x"}')).toEqual({ reason: 'stringLength', limit: 10, path: 'name' });
    expect(scan('{"0123456789x":1}')).toMatchObject({ reason: 'stringLength', limit: 10 });
    expect(scan('"0123456789x"')).toEqual({ reason: 'stringLength', limit: 10, path: '(root)' });
  });

  it('allows long strings under the listed fields only', () => {
    const image = 'A'.repeat(100);

    expect(scan(`{"fieldValue":{"value":"${image}"}}`)).toBeNull();
    expect(scan(`{"fieldValue":{"value":"${image}A"}}`)).toEqual({
      reason: 'stringLength',
      limit: 100,
      path: 'fieldValue.value',
    });
    expect(scan(`{"other":"${image}"}`)).toMatchObject({ reason: 'stringLength', limit: 10 });
    // A string in an array uses the key that holds the array.
    expect(scan(`{"value":["${image}"]}`)).toBeNull();
    // The key of the enclosing object does not leak into nested objects.
    expect(scan(`{"value":{"nested":"${image}"}}`)).toMatchObject({ reason: 'stringLength', limit: 10 });
  });

  it('never treats inherited property names as listed fields', () => {
    const long = 'A'.repeat(50);

    expect(scan(`{"constructor":"${long}"}`)).toMatchObject({ reason: 'stringLength', limit: 10 });
    expect(scan(`{"__proto__":"${long}"}`)).toMatchObject({ reason: 'stringLength', limit: 10 });
  });

  it('ignores brackets, braces, commas and quotes inside strings', () => {
    expect(scan('["[[[[[",",,,,,,", "}}}}"]')).toBeNull();
    expect(scan('["a\\"b","c\\\\"]')).toBeNull();
    expect(scan('{"k":"a\\\\"}')).toBeNull();
  });

  it('counts an escape sequence as one character', () => {
    expect(scan('"\\u0041\\u0042\\u0043\\u0044\\u0045\\u0046\\u0047\\u0048\\u0049\\u004a"')).toBeNull();
    expect(scan('"\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n"')).toMatchObject({ reason: 'stringLength' });
  });

  it('counts characters, not UTF-8 bytes', () => {
    // Ten two-byte characters.
    expect(findJsonStructureViolation(encode(`"${'é'.repeat(10)}"`), LIMITS)).toBeNull();
    expect(findJsonStructureViolation(encode(`"${'é'.repeat(11)}"`), LIMITS)).toMatchObject({
      reason: 'stringLength',
    });
  });

  it('measures the tRPC batch format', () => {
    const body = JSON.stringify({ 0: { json: { fieldValue: { type: 'CHECKBOX', value: Array(1001).fill('') } } } });

    expect(findJsonStructureViolation(encode(body), REQUEST_INPUT_LIMITS)).toEqual({
      reason: 'arrayLength',
      limit: 1000,
      path: '0.json.fieldValue.value[1000]',
    });
  });

  it('stops at the first violation without reading the rest', () => {
    const body = `[${'0,'.repeat(10)}${'x'.repeat(10_000_000)}`;

    const started = performance.now();
    const violation = scan(body);

    expect(violation).toMatchObject({ reason: 'arrayLength' });
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('scans a 1 MiB body in linear time', () => {
    const body = encode(`{"a":"${'x'.repeat(1024 * 1024)}"}`);

    const started = performance.now();

    expect(findJsonStructureViolation(body, { ...LIMITS, maxStringLength: 2 * 1024 * 1024 })).toBeNull();
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('handles nesting far deeper than the limit without recursion', () => {
    const deep = `${'['.repeat(500_000)}${']'.repeat(500_000)}`;

    expect(findJsonStructureViolation(deep, REQUEST_INPUT_LIMITS)).toMatchObject({ reason: 'depth', limit: 32 });
  });

  it('shortens long paths and keys', () => {
    const key = 'k'.repeat(60);
    const body = `{"${key}":{"b":{"c":[[[[[[[1,2,3,4,5,6]]]]]]]}}}`;

    const violation = findJsonStructureViolation(body, { ...LIMITS, maxDepth: 20, maxStringLength: 100 });

    expect(violation?.reason).toBe('arrayLength');
    expect(violation?.path.startsWith('...')).toBe(true);
    expect(violation?.path.length).toBeLessThan(120);
  });
});

describe('describeJsonStructureViolation', () => {
  it('describes each reason in one short sentence', () => {
    expect(describeJsonStructureViolation({ reason: 'arrayLength', limit: 1000, path: 'a[1000]' })).toBe(
      'The input at a[1000] has more than 1000 items.',
    );
    expect(describeJsonStructureViolation({ reason: 'depth', limit: 32, path: 'a' })).toBe(
      'The input at a is nested more than 32 levels deep.',
    );
    expect(describeJsonStructureViolation({ reason: 'objectKeys', limit: 1000, path: 'a' })).toContain('keys');
    expect(describeJsonStructureViolation({ reason: 'nodes', limit: 10000, path: 'a' })).toContain('10000 values');
    expect(describeJsonStructureViolation({ reason: 'stringLength', limit: 10, path: 'a' })).toContain(
      'longer than 10 characters',
    );
  });
});

describe('REQUEST_INPUT_LIMITS', () => {
  it('accepts a signature image as large as the body limit', () => {
    const body = JSON.stringify({
      0: {
        json: {
          token: 't',
          fieldId: 1,
          fieldValue: { type: 'SIGNATURE', value: `data:image/png;base64,${'A'.repeat(900 * 1024)}` },
        },
      },
    });

    expect(findJsonStructureViolation(encode(body), REQUEST_INPUT_LIMITS)).toBeNull();
  });

  it('accepts the largest input seen in the e2e suites', () => {
    // POST /api/v2/envelope/create payload: 89 fields over a few recipients, 1278 values, depth 9.
    const fields = Array.from({ length: 89 }, (_, index) => ({
      identifier: 0,
      type: 'TEXT',
      page: 1,
      positionX: index,
      positionY: index,
      width: 10,
      height: 5,
      fieldMeta: { type: 'text', label: `Field ${index}`, required: false, readOnly: false, fontSize: 12 },
    }));

    const payload = {
      title: 'Contract',
      type: 'DOCUMENT',
      recipients: [{ email: 'signer@example.com', name: 'Signer', role: 'SIGNER', fields }],
      meta: { subject: 'Please sign', message: 'Hello', timezone: 'Etc/UTC' },
    };

    expect(findJsonStructureViolation(JSON.stringify(payload), REQUEST_INPUT_LIMITS)).toBeNull();
  });
});

describe('findJsonStructureViolation against a reference walk', () => {
  // Small deterministic generator, so a failure can be replayed.
  const createRandom = (seed: number) => {
    let state = seed;

    return () => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;

      return state / 0x7fffffff;
    };
  };

  const randomString = (random: () => number) => {
    const alphabet = ['a', 'b', '"', '\\', '[', '{', ',', ':', 'é', '😀', '\n'];
    const length = Math.floor(random() * 14);

    return Array.from({ length }, () => alphabet[Math.floor(random() * alphabet.length)]).join('');
  };

  const randomValue = (random: () => number, depth: number): unknown => {
    const roll = random();

    if (depth > 6 || roll < 0.35) {
      const kind = Math.floor(random() * 5);

      return [randomString(random), Math.floor(random() * 1000) - 500, true, null, 1.5e3][kind];
    }

    const count = Math.floor(random() * 7);

    if (roll < 0.65) {
      return Array.from({ length: count }, () => randomValue(random, depth + 1));
    }

    const keys = ['value', 'name', 'k"ey', 'constructor', 'a,b', randomString(random)];

    return Object.fromEntries(
      Array.from({ length: count }, (_, index) => [
        index < keys.length ? keys[index] : `${keys[index % keys.length]}${index}`,
        randomValue(random, depth + 1),
      ]),
    );
  };

  // Walks the parsed value and reports whether it is within the limits.
  const isWithinLimits = (root: unknown, limits: JsonStructureLimits) => {
    const longStringFields = new Map(Object.entries(limits.longStringFields ?? {}));
    let nodes = 0;

    const visit = (value: unknown, depth: number, field: string | null): boolean => {
      nodes += 1;

      if (nodes > limits.maxNodes) {
        return false;
      }

      if (typeof value === 'string') {
        const limit = (field !== null ? longStringFields.get(field) : undefined) ?? limits.maxStringLength;

        return value.length <= limit;
      }

      if (Array.isArray(value)) {
        if (depth + 1 > limits.maxDepth || value.length > limits.maxArrayLength) {
          return false;
        }

        return value.every((item) => visit(item, depth + 1, field));
      }

      if (value !== null && typeof value === 'object') {
        const entries = Object.entries(value);

        if (depth + 1 > limits.maxDepth || entries.length > limits.maxObjectKeys) {
          return false;
        }

        return entries.every(([key, item]) => key.length <= limits.maxStringLength && visit(item, depth + 1, key));
      }

      return true;
    };

    return visit(root, 0, null);
  };

  it('agrees with the reference on random documents', () => {
    const random = createRandom(20261114);
    const limits: JsonStructureLimits = {
      maxDepth: 5,
      maxArrayLength: 4,
      maxObjectKeys: 4,
      maxNodes: 40,
      maxStringLength: 8,
      longStringFields: { value: 12 },
    };

    let rejected = 0;

    for (let run = 0; run < 3000; run++) {
      const value = randomValue(random, 0);
      const text = JSON.stringify(value, null, run % 3 === 0 ? 2 : undefined);

      const expected = isWithinLimits(JSON.parse(text), limits);
      const fromText = findJsonStructureViolation(text, limits);
      const fromBytes = findJsonStructureViolation(encode(text), limits);

      expect({ run, text, within: fromText === null }).toEqual({ run, text, within: expected });

      // Byte and text scans may differ only for characters outside the BMP,
      // which are one character as bytes and two UTF-16 units as text.
      if (!/[\uD800-\uDFFF]/.test(text)) {
        expect(fromBytes).toEqual(fromText);
      }

      if (!expected) {
        rejected += 1;
      }
    }

    // Both outcomes are exercised.
    expect(rejected).toBeGreaterThan(300);
    expect(rejected).toBeLessThan(2700);
  });
});
