import { APP_DOCUMENT_UPLOAD_SIZE_LIMIT } from '@documenso/lib/constants/app';
import {
  BRANDING_LOGO_ALLOWED_TYPES,
  BRANDING_LOGO_MAX_SIZE_BYTES,
  BRANDING_LOGO_MAX_SIZE_MB,
} from '@documenso/lib/constants/branding';
import {
  APP_CONTENT_IMAGE_MIME_TYPES,
  APP_CONTENT_IMAGE_UPLOAD_SIZE_LIMIT,
} from '@documenso/lib/constants/envelope-content';
import { MULTIPART_MAX_PARTS, MULTIPART_TEXT_FIELD_MAX_LENGTH } from '@documenso/lib/constants/request-body-limits';
import { REQUEST_INPUT_LIMITS } from '@documenso/lib/constants/request-input-limits';
import { describeJsonStructureViolation, findJsonStructureViolation } from '@documenso/lib/universal/json-structure';
import { megabytesToBytes } from '@documenso/lib/universal/unit-convertions';
import type { ZodRawShape } from 'zod';
import z from 'zod';
import { zfd } from 'zod-form-data';

/**
 * A `zfd.file()` schema with a max file size constraint based on
 * `APP_DOCUMENT_UPLOAD_SIZE_LIMIT`. Use this instead of bare `zfd.file()`
 * to ensure server-side file size validation.
 */
export const zfdFile = () => {
  const maxBytes = megabytesToBytes(APP_DOCUMENT_UPLOAD_SIZE_LIMIT);

  return zfd.file().refine((file) => file.size <= maxBytes, {
    message: `File cannot be larger than ${APP_DOCUMENT_UPLOAD_SIZE_LIMIT}MB`,
  });
};

/**
 * A `zfd.file()` schema constrained to branding-logo images: size-limited and
 * restricted to a MIME allowlist. Use for server-side branding logo uploads.
 */
export const zfdBrandingImageFile = () => {
  return zfd
    .file()
    .refine((file) => file.size <= BRANDING_LOGO_MAX_SIZE_BYTES, {
      message: `File cannot be larger than ${BRANDING_LOGO_MAX_SIZE_MB}MB`,
    })
    .refine((file) => BRANDING_LOGO_ALLOWED_TYPES.includes(file.type), {
      message: 'File must be a JPG, PNG, or WebP image',
    });
};

/**
 * The declared MIME type is client controlled so this is only an early
 * rejection; the bytes are verified while the image is normalized.
 */
export const zfdContentImageFile = () => {
  return zfd
    .file()
    .refine((file) => file.size <= megabytesToBytes(APP_CONTENT_IMAGE_UPLOAD_SIZE_LIMIT), {
      message: `File cannot be larger than ${APP_CONTENT_IMAGE_UPLOAD_SIZE_LIMIT}MB`,
    })
    .refine((file) => APP_CONTENT_IMAGE_MIME_TYPES.some((accepted) => accepted === file.type), {
      message: 'File must be a PNG, JPEG or WebP image',
    });
};

// A text part that starts like a JSON object or array.
const JSON_TEXT_START = /^\s*[[{]/;

const getFormValues = (data: unknown): unknown[] => {
  if (data instanceof FormData) {
    return Array.from(data.values());
  }

  if (typeof data !== 'object' || data === null) {
    return [];
  }

  return Object.values(data).flatMap((value) => (Array.isArray(value) ? value : [value]));
};

/**
 * Upload routes accept bodies far above the default request limit for their
 * files. Rejecting oversized text parts, part counts and over-limit JSON parts
 * here, before the inner schema runs, stops that allowance from carrying a
 * large JSON payload or a flood of parts into zod (which records one issue per
 * invalid element).
 */
const assertFormDataWithinLimits = (data: unknown, ctx: z.RefinementCtx) => {
  const values = getFormValues(data);

  if (values.length > MULTIPART_MAX_PARTS) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `A request can have at most ${MULTIPART_MAX_PARTS} form fields`,
      fatal: true,
    });

    return false;
  }

  const hasOversizedText = values.some(
    (value) => typeof value === 'string' && value.length > MULTIPART_TEXT_FIELD_MAX_LENGTH,
  );

  if (hasOversizedText) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Form text fields cannot be longer than ${MULTIPART_TEXT_FIELD_MAX_LENGTH} characters`,
      fatal: true,
    });

    return false;
  }

  // JSON parts (the `payload` of upload routes) get the same shape limits as a
  // JSON body, before `zfd.json` parses them.
  for (const value of values) {
    if (typeof value !== 'string' || !JSON_TEXT_START.test(value)) {
      continue;
    }

    const violation = findJsonStructureViolation(value, REQUEST_INPUT_LIMITS);

    if (violation) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: describeJsonStructureViolation(violation),
        fatal: true,
      });

      return false;
    }
  }

  return true;
};

/**
 * This helper takes the place of the `z.object` at the root of your schema.
 * It wraps your schema in a `z.preprocess` that extracts all the data out of a `FormData`
 * and transforms it into a regular object.
 * If the `FormData` contains multiple entries with the same field name,
 * it will automatically turn that field into an array.
 *
 * This is used instead of `zfd.formData()` because it receives `undefined`
 * somewhere in the pipeline of our openapi schema generation and throws
 * an error. This provides the same functionality as `zfd.formData()` but
 * can be considered somewhat safer.
 */
export const zodFormData = <T extends ZodRawShape>(schema: T) => {
  return z.preprocess((data, ctx) => {
    if (!assertFormDataWithinLimits(data, ctx)) {
      return z.NEVER;
    }

    if (data instanceof FormData) {
      const formData: Record<string, unknown> = {};

      for (const key of data.keys()) {
        const values = data.getAll(key);

        formData[key] = values.length > 1 ? values : values[0];
      }

      return formData;
    }

    return data;
  }, z.object(schema));
};
