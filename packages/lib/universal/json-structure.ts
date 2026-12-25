export type JsonStructureLimits = {
  /**
   * Most nested arrays and objects, counting the outermost one.
   */
  maxDepth: number;
  maxArrayLength: number;
  maxObjectKeys: number;
  /**
   * Most values (objects, arrays, strings, numbers, booleans and nulls) in the
   * whole document. Object keys are not values.
   */
  maxNodes: number;
  /**
   * Longest string, in characters, for keys and for values outside
   * `longStringFields`.
   */
  maxStringLength: number;
  /**
   * Longer string limits for values under these object keys, such as signature
   * images. A string inside an array uses the key that holds the array.
   */
  longStringFields?: Readonly<Record<string, number>>;
};

export type JsonStructureViolationReason = 'depth' | 'arrayLength' | 'objectKeys' | 'nodes' | 'stringLength';

export type JsonStructureViolation = {
  reason: JsonStructureViolationReason;
  limit: number;
  /**
   * Where the limit was exceeded, such as `fieldValue.value[1000]`. Shortened
   * so it can go into an error message.
   */
  path: string;
};

const ARRAY = 0;
const OBJECT = 1;

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const COMMA = 0x2c;
const COLON = 0x3a;
const OPEN_BRACE = 0x7b;
const CLOSE_BRACE = 0x7d;
const OPEN_BRACKET = 0x5b;
const CLOSE_BRACKET = 0x5d;
const SPACE = 0x20;
const TAB = 0x09;
const LINE_FEED = 0x0a;
const CARRIAGE_RETURN = 0x0d;
const LOWERCASE_U = 0x75;

// Keys longer than this are never looked up in `longStringFields`.
const MAX_TRACKED_KEY_LENGTH = 64;

const MAX_PATH_SEGMENTS = 8;
const MAX_PATH_SEGMENT_LENGTH = 40;

/**
 * Checks the shape of a JSON document against `limits` without parsing it.
 *
 * Reads the text once, front to back, keeping one small record per open array
 * or object (so memory is bounded by `maxDepth`), and stops at the first limit
 * that is exceeded. Use it before `JSON.parse` on input from a client:
 * `JSON.parse` would allocate every value, and validators such as zod then do
 * work and record an issue for every value.
 *
 * Accepts the raw UTF-8 bytes of a request body or an already decoded string.
 * For bytes, string lengths count characters, not bytes.
 *
 * The scan does not validate JSON syntax. Invalid JSON can pass, and is then
 * rejected by `JSON.parse`; valid JSON is measured exactly.
 *
 * @returns `null` when the document is within the limits.
 */
export const findJsonStructureViolation = (
  input: string | Uint8Array,
  limits: JsonStructureLimits,
): JsonStructureViolation | null => {
  const isText = typeof input === 'string';
  const length = input.length;

  const { maxDepth, maxArrayLength, maxObjectKeys, maxNodes, maxStringLength } = limits;
  // A Map, so keys such as `constructor` never resolve to inherited properties.
  const longStringFields = new Map(Object.entries(limits.longStringFields ?? {}));

  // One entry per open container. `frameKeys` holds the current key of an
  // object, or the key that holds an array, for long string lookups and paths.
  const frameKinds = new Uint8Array(maxDepth + 1);
  const frameCounts = new Uint32Array(maxDepth + 1);
  const frameExpectsKey = new Uint8Array(maxDepth + 1);
  const frameKeys: Array<string | null> = new Array<string | null>(maxDepth + 1).fill(null);

  let depth = 0;
  let nodes = 0;

  let inString = false;
  let isKey = false;
  let escaped = false;
  let unicodeDigitsLeft = 0;
  let stringLength = 0;
  let stringLimit = maxStringLength;
  let keyChars: number[] | null = null;

  let inPrimitive = false;

  const buildPath = (): string => {
    const segments: string[] = [];

    for (let index = 1; index <= depth; index++) {
      if (frameKinds[index] === ARRAY) {
        segments.push(`[${Math.max(frameCounts[index] - 1, 0)}]`);
        continue;
      }

      const key = frameKeys[index];

      if (key !== null && frameCounts[index] > 0) {
        segments.push(`.${key.length > MAX_PATH_SEGMENT_LENGTH ? `${key.slice(0, MAX_PATH_SEGMENT_LENGTH)}...` : key}`);
      }
    }

    const shown = segments.length > MAX_PATH_SEGMENTS ? ['...', ...segments.slice(-MAX_PATH_SEGMENTS)] : segments;

    return shown.join('').replace(/^\./, '') || '(root)';
  };

  const violation = (reason: JsonStructureViolationReason, limit: number): JsonStructureViolation => ({
    reason,
    limit,
    path: buildPath(),
  });

  // Called at the first character of every value. Returns a violation when the
  // value is one too many.
  const onValue = (): JsonStructureViolation | null => {
    if (depth > 0 && frameKinds[depth] === ARRAY) {
      frameCounts[depth] += 1;

      if (frameCounts[depth] > maxArrayLength) {
        return violation('arrayLength', maxArrayLength);
      }
    }

    nodes += 1;

    if (nodes > maxNodes) {
      return violation('nodes', maxNodes);
    }

    return null;
  };

  for (let index = 0; index < length; index++) {
    const code = isText ? input.charCodeAt(index) : input[index];

    if (inString) {
      if (unicodeDigitsLeft > 0) {
        unicodeDigitsLeft -= 1;
        continue;
      }

      if (escaped) {
        escaped = false;

        if (code === LOWERCASE_U) {
          unicodeDigitsLeft = 4;
          // Escaped key characters are never part of a tracked field name.
          keyChars = null;
        } else if (keyChars !== null && keyChars.length < MAX_TRACKED_KEY_LENGTH) {
          keyChars.push(code);
        }
      } else if (code === BACKSLASH) {
        escaped = true;
        continue;
      } else if (code === QUOTE) {
        inString = false;

        if (isKey) {
          frameKeys[depth] =
            keyChars !== null && stringLength <= MAX_TRACKED_KEY_LENGTH ? String.fromCharCode(...keyChars) : null;
          keyChars = null;
        }

        continue;
      } else if (!isText && (code & 0xc0) === 0x80) {
        // A UTF-8 continuation byte belongs to the character before it.
        continue;
      } else if (keyChars !== null) {
        if (keyChars.length < MAX_TRACKED_KEY_LENGTH) {
          keyChars.push(code);
        } else {
          keyChars = null;
        }
      }

      stringLength += 1;

      if (stringLength > stringLimit) {
        return violation('stringLength', stringLimit);
      }

      continue;
    }

    switch (code) {
      case SPACE:
      case TAB:
      case LINE_FEED:
      case CARRIAGE_RETURN:
        inPrimitive = false;
        continue;

      case QUOTE: {
        inPrimitive = false;
        inString = true;
        escaped = false;
        unicodeDigitsLeft = 0;
        stringLength = 0;

        isKey = depth > 0 && frameKinds[depth] === OBJECT && frameExpectsKey[depth] === 1;

        if (isKey) {
          frameExpectsKey[depth] = 0;
          frameCounts[depth] += 1;
          frameKeys[depth] = null;
          keyChars = [];
          stringLimit = maxStringLength;

          if (frameCounts[depth] > maxObjectKeys) {
            return violation('objectKeys', maxObjectKeys);
          }

          continue;
        }

        keyChars = null;

        const field = depth > 0 ? frameKeys[depth] : null;

        stringLimit = (field !== null ? longStringFields.get(field) : undefined) ?? maxStringLength;

        const result = onValue();

        if (result) {
          return result;
        }

        continue;
      }

      case OPEN_BRACE:
      case OPEN_BRACKET: {
        inPrimitive = false;

        const result = onValue();

        if (result) {
          return result;
        }

        if (depth >= maxDepth) {
          return violation('depth', maxDepth);
        }

        const parentKey = depth > 0 ? frameKeys[depth] : null;

        depth += 1;
        frameKinds[depth] = code === OPEN_BRACE ? OBJECT : ARRAY;
        frameCounts[depth] = 0;
        frameExpectsKey[depth] = code === OPEN_BRACE ? 1 : 0;
        // An array is known by the key that holds it; an object starts without a key.
        frameKeys[depth] = code === OPEN_BRACE ? null : parentKey;

        continue;
      }

      case CLOSE_BRACE:
      case CLOSE_BRACKET:
        inPrimitive = false;

        if (depth > 0) {
          depth -= 1;
        }

        continue;

      case COMMA:
        inPrimitive = false;

        if (depth > 0 && frameKinds[depth] === OBJECT) {
          frameExpectsKey[depth] = 1;
        }

        continue;

      case COLON:
        inPrimitive = false;
        continue;

      default: {
        // The first character of a number, `true`, `false` or `null`.
        if (inPrimitive) {
          continue;
        }

        inPrimitive = true;

        const result = onValue();

        if (result) {
          return result;
        }
      }
    }
  }

  return null;
};

const REASON_DESCRIPTIONS: Record<JsonStructureViolationReason, (limit: number) => string> = {
  depth: (limit) => `is nested more than ${limit} levels deep`,
  arrayLength: (limit) => `has more than ${limit} items`,
  objectKeys: (limit) => `has more than ${limit} keys`,
  nodes: (limit) => `makes the input larger than ${limit} values in total`,
  stringLength: (limit) => `has a string longer than ${limit} characters`,
};

/**
 * A short, human readable description of a violation for error responses.
 */
export const describeJsonStructureViolation = ({ reason, limit, path }: JsonStructureViolation) => {
  return `The input at ${path} ${REASON_DESCRIPTIONS[reason](limit)}.`;
};
