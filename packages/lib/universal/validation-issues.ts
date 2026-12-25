/**
 * Most validation issues returned to a client or written to a log for one
 * request. zod reports one issue per invalid value; the rest are counted.
 */
export const MAX_REPORTED_VALIDATION_ISSUES = 10;

/**
 * Longest error message returned to a client.
 */
export const MAX_ERROR_MESSAGE_LENGTH = 1000;

const MAX_ISSUE_MESSAGE_LENGTH = 200;
const MAX_ISSUE_PATH_SEGMENTS = 10;
const MAX_ISSUE_PATH_SEGMENT_LENGTH = 64;
const MAX_ISSUE_TYPE_NAME_LENGTH = 32;
const ISSUES_IN_SUMMARY = 3;

type TValidationIssueLike = {
  code?: unknown;
  path?: unknown;
  message?: unknown;
  expected?: unknown;
  received?: unknown;
};

export type TReportedValidationIssue = {
  code: string;
  path: Array<string | number>;
  message: string;
  expected?: string;
  received?: string;
};

// Issue counts from before `boundValidationIssues` dropped the rest.
const originalIssueCounts = new WeakMap<object, number>();

export const truncateErrorText = (value: string, maxLength = MAX_ERROR_MESSAGE_LENGTH) => {
  return value.length > maxLength ? `${value.slice(0, maxLength)}...` : value;
};

/**
 * The issues of a zod error, or `null` for anything else. Checked by shape
 * rather than `instanceof` so errors from any copy of zod are recognised.
 */
export const getValidationIssues = (error: unknown): TValidationIssueLike[] | null => {
  if (typeof error !== 'object' || error === null) {
    return null;
  }

  const { name, issues } = error as { name?: unknown; issues?: unknown };

  if (name !== 'ZodError' || !Array.isArray(issues)) {
    return null;
  }

  return issues as TValidationIssueLike[];
};

export const getValidationIssueCount = (error: unknown): number => {
  if (typeof error === 'object' && error !== null && originalIssueCounts.has(error)) {
    return originalIssueCounts.get(error) ?? 0;
  }

  return getValidationIssues(error)?.length ?? 0;
};

const toPathSegment = (segment: unknown): string | number => {
  if (typeof segment === 'number') {
    return segment;
  }

  return truncateErrorText(String(segment), MAX_ISSUE_PATH_SEGMENT_LENGTH);
};

/**
 * Reduces an issue to its code, path and message. Values from the input (such
 * as `received` on an enum issue, the keys of an `unrecognized_keys` issue or
 * the nested errors of a union) are dropped, so an issue never echoes input.
 */
export const toReportedValidationIssue = (issue: TValidationIssueLike): TReportedValidationIssue => {
  const path = Array.isArray(issue.path) ? issue.path : [];

  const reported: TReportedValidationIssue = {
    code: typeof issue.code === 'string' ? issue.code : 'custom',
    path: path.slice(0, MAX_ISSUE_PATH_SEGMENTS).map(toPathSegment),
    message: truncateErrorText(
      typeof issue.message === 'string' ? issue.message : 'Invalid input',
      MAX_ISSUE_MESSAGE_LENGTH,
    ),
  };

  // Type names such as "number" are kept; anything else could be input.
  if (issue.code === 'invalid_type') {
    if (typeof issue.expected === 'string' && issue.expected.length <= MAX_ISSUE_TYPE_NAME_LENGTH) {
      reported.expected = issue.expected;
    }

    if (typeof issue.received === 'string' && issue.received.length <= MAX_ISSUE_TYPE_NAME_LENGTH) {
      reported.received = issue.received;
    }
  }

  return reported;
};

/**
 * Shrinks a zod error in place to its first `MAX_REPORTED_VALIDATION_ISSUES`
 * issues, each reduced by `toReportedValidationIssue`. Does nothing for other
 * errors, or when the error was already bounded.
 *
 * zod builds `error.message` by pretty-printing every issue, and responses and
 * loggers echo `issues`, so an input with many invalid values turns into
 * megabytes of text unless the error is bounded before anything reads it.
 */
export const boundValidationIssues = (error: unknown) => {
  const issues = getValidationIssues(error);

  if (!issues || originalIssueCounts.has(error as object)) {
    return;
  }

  originalIssueCounts.set(error as object, issues.length);

  const reported = issues.slice(0, MAX_REPORTED_VALIDATION_ISSUES).map(toReportedValidationIssue);

  issues.length = 0;
  issues.push(...reported);
};

const formatIssuePath = (path: unknown) => {
  if (!Array.isArray(path) || path.length === 0) {
    return '(root)';
  }

  return path
    .map((segment, index) => (typeof segment === 'number' ? `[${segment}]` : `${index === 0 ? '' : '.'}${segment}`))
    .join('');
};

/**
 * A short message for a zod error, such as
 * `Invalid input: fieldValue.value[0]: Expected number, received string (and 999 more issues)`.
 */
export const summarizeValidationIssues = (error: unknown): string => {
  const issues = getValidationIssues(error) ?? [];
  const total = getValidationIssueCount(error);

  const shown = issues.slice(0, ISSUES_IN_SUMMARY).map((issue) => {
    const { path, message } = toReportedValidationIssue(issue);

    return `${formatIssuePath(path)}: ${message}`;
  });

  let summary = `Invalid input: ${shown.join('; ') || 'the input did not match the expected shape'}`;

  if (total > shown.length) {
    const more = total - shown.length;

    summary += ` (and ${more} more ${more === 1 ? 'issue' : 'issues'})`;
  }

  return truncateErrorText(summary);
};
