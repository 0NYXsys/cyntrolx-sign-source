import { APP_DOCUMENT_UPLOAD_SIZE_LIMIT } from '../../constants/app';
import { BRANDING_LOGO_MAX_SIZE_BYTES } from '../../constants/branding';
import { APP_CONTENT_IMAGE_UPLOAD_SIZE_LIMIT } from '../../constants/envelope-content';
import {
  AVATAR_IMAGE_BASE64_MAX_LENGTH,
  BULK_SEND_CSV_MAX_LENGTH,
  BYTES_PER_MEBIBYTE,
  DEFAULT_REQUEST_BODY_LIMIT,
  MULTIPART_REQUEST_OVERHEAD,
} from '../../constants/request-body-limits';

type TBodyKind = 'json' | 'multipart' | 'other';

type BodyLimitRule = {
  /**
   * The body type the larger limit is for. A request with any other body type
   * gets the default limit, so an upload route does not accept a large JSON body.
   */
  kind: Exclude<TBodyKind, 'other'>;
  maxSize: number;
  /**
   * For upload routes, the largest single file (in bytes) the request carries.
   * Used to tell the client that the limit is per request, not per file.
   */
  maxFileSize?: number;
};

/**
 * One document per request: the largest PDF a user may upload plus the JSON
 * payload that describes it. Routes that take several files share this total,
 * so a request carries one maximum-size document or several smaller ones.
 */
const DOCUMENT_UPLOAD: BodyLimitRule = {
  kind: 'multipart',
  maxSize: APP_DOCUMENT_UPLOAD_SIZE_LIMIT * BYTES_PER_MEBIBYTE + MULTIPART_REQUEST_OVERHEAD,
  maxFileSize: APP_DOCUMENT_UPLOAD_SIZE_LIMIT * BYTES_PER_MEBIBYTE,
};

const CONTENT_IMAGE_UPLOAD: BodyLimitRule = {
  kind: 'multipart',
  maxSize: APP_CONTENT_IMAGE_UPLOAD_SIZE_LIMIT * BYTES_PER_MEBIBYTE + MULTIPART_REQUEST_OVERHEAD,
  maxFileSize: APP_CONTENT_IMAGE_UPLOAD_SIZE_LIMIT * BYTES_PER_MEBIBYTE,
};

/**
 * Embedded authoring sends documents and content images in the same request.
 */
const EMBEDDING_UPLOAD: BodyLimitRule = {
  kind: 'multipart',
  maxSize:
    Math.max(APP_DOCUMENT_UPLOAD_SIZE_LIMIT, APP_CONTENT_IMAGE_UPLOAD_SIZE_LIMIT) * BYTES_PER_MEBIBYTE +
    MULTIPART_REQUEST_OVERHEAD,
  maxFileSize: Math.max(APP_DOCUMENT_UPLOAD_SIZE_LIMIT, APP_CONTENT_IMAGE_UPLOAD_SIZE_LIMIT) * BYTES_PER_MEBIBYTE,
};

const BRANDING_LOGO_UPLOAD: BodyLimitRule = {
  kind: 'multipart',
  maxSize: BRANDING_LOGO_MAX_SIZE_BYTES + MULTIPART_REQUEST_OVERHEAD,
  maxFileSize: BRANDING_LOGO_MAX_SIZE_BYTES,
};

/**
 * The avatar picker sends the image base64 encoded in JSON (up to 1 MiB of
 * image, so about 1.33 MiB of text).
 */
const AVATAR_IMAGE: BodyLimitRule = {
  kind: 'json',
  maxSize: AVATAR_IMAGE_BASE64_MAX_LENGTH + 64 * 1024,
};

/**
 * The bulk send CSV travels as a JSON string, first to the tRPC route and then
 * inside the job payload. The extra mebibyte covers JSON escaping, so the
 * route's own size check can answer with its error instead of a 413.
 */
const BULK_SEND_CSV: BodyLimitRule = {
  kind: 'json',
  maxSize: BULK_SEND_CSV_MAX_LENGTH + BYTES_PER_MEBIBYTE,
};

/**
 * tRPC procedures that accept more than the default limit, by procedure path.
 *
 * Every procedure whose input uses `zodFormData` with a file field must be
 * listed here, or uploads above the default limit get a 413.
 */
const TRPC_PROCEDURE_RULES: Record<string, BodyLimitRule> = {
  'document.create': DOCUMENT_UPLOAD,
  'template.createTemplate': DOCUMENT_UPLOAD,
  'envelope.create': DOCUMENT_UPLOAD,
  'envelope.use': DOCUMENT_UPLOAD,
  'envelope.item.createMany': DOCUMENT_UPLOAD,
  'envelope.item.replacePdf': DOCUMENT_UPLOAD,
  'envelope.content.uploadImage': CONTENT_IMAGE_UPLOAD,
  'embeddingPresign.createEmbeddingEnvelope': EMBEDDING_UPLOAD,
  'embeddingPresign.updateEmbeddingEnvelope': EMBEDDING_UPLOAD,
  'organisation.settings.updateBrandingLogo': BRANDING_LOGO_UPLOAD,
  'team.settings.updateBrandingLogo': BRANDING_LOGO_UPLOAD,
  'template.uploadBulkSend': BULK_SEND_CSV,
  'profile.setProfileImage': AVATAR_IMAGE,
};

/**
 * The same procedures as exposed by the public API (`/api/v2` and `/api/v2-beta`).
 */
const OPENAPI_PATH_RULES: Record<string, BodyLimitRule> = {
  '/document/create': DOCUMENT_UPLOAD,
  '/template/create': DOCUMENT_UPLOAD,
  '/envelope/create': DOCUMENT_UPLOAD,
  '/envelope/use': DOCUMENT_UPLOAD,
  '/envelope/item/create-many': DOCUMENT_UPLOAD,
};

const TRPC_PREFIX = '/api/trpc/';
const OPENAPI_PREFIXES = ['/api/v2/', '/api/v2-beta/'];
const JOBS_PREFIX = '/api/jobs/';

const getBodyKind = (contentType: string | undefined): TBodyKind => {
  const mediaType = (contentType ?? '').split(';')[0].trim().toLowerCase();

  if (mediaType === 'multipart/form-data') {
    return 'multipart';
  }

  if (mediaType === 'application/json' || mediaType.endsWith('+json')) {
    return 'json';
  }

  return 'other';
};

const decodePathSegment = (segment: string): string | null => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
};

const findRule = (path: string): BodyLimitRule | undefined => {
  if (path === '/api/files/upload-pdf') {
    return DOCUMENT_UPLOAD;
  }

  // Job payloads are internal requests; the largest is the bulk send CSV.
  if (path.startsWith(JOBS_PREFIX)) {
    return BULK_SEND_CSV;
  }

  if (path.startsWith(TRPC_PREFIX)) {
    const procedurePath = decodePathSegment(path.slice(TRPC_PREFIX.length));

    // A batch (`a,b?batch=1`) never gets a larger limit, so a public procedure
    // cannot borrow one by being batched with an upload procedure.
    if (!procedurePath || procedurePath.includes(',')) {
      return undefined;
    }

    return TRPC_PROCEDURE_RULES[procedurePath];
  }

  const openApiPrefix = OPENAPI_PREFIXES.find((prefix) => path.startsWith(prefix));

  if (openApiPrefix) {
    return OPENAPI_PATH_RULES[path.slice(openApiPrefix.length - 1)];
  }

  return undefined;
};

type ResolveRequestBodyLimitOptions = {
  method: string;
  /**
   * Request path without the app's base path, e.g. `/api/trpc/envelope.create`.
   */
  path: string;
  contentType: string | undefined;
};

export type TRequestBodyLimit = {
  /**
   * Largest body, in bytes.
   */
  maxSize: number;
  /**
   * For upload routes, the largest single file the body carries.
   */
  maxFileSize?: number;
};

/**
 * Returns the body limit for an `/api/*` request.
 */
export const resolveRequestBodyLimitRule = ({
  method,
  path,
  contentType,
}: ResolveRequestBodyLimitOptions): TRequestBodyLimit => {
  if (method.toUpperCase() !== 'POST') {
    return { maxSize: DEFAULT_REQUEST_BODY_LIMIT };
  }

  const rule = findRule(path);

  if (!rule || rule.kind !== getBodyKind(contentType)) {
    return { maxSize: DEFAULT_REQUEST_BODY_LIMIT };
  }

  return {
    maxSize: Math.max(rule.maxSize, DEFAULT_REQUEST_BODY_LIMIT),
    ...(rule.maxFileSize !== undefined && { maxFileSize: rule.maxFileSize }),
  };
};

/**
 * Returns the largest body, in bytes, accepted for an `/api/*` request.
 */
export const resolveRequestBodyLimit = (options: ResolveRequestBodyLimitOptions): number => {
  return resolveRequestBodyLimitRule(options).maxSize;
};
