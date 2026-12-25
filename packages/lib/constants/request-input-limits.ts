import type { JsonStructureLimits } from '../universal/json-structure';
import { BRANDING_CSS_MAX_LENGTH } from './branding';
import {
  AVATAR_IMAGE_BASE64_MAX_LENGTH,
  BULK_SEND_CSV_MAX_LENGTH,
  DEFAULT_REQUEST_BODY_LIMIT,
} from './request-body-limits';

/**
 * Shape limits for every JSON input the API accepts (tRPC, `/api/v1`, `/api/v2`
 * and the other `/api` routes, plus JSON parts of multipart requests). Inputs
 * over a limit are rejected before they are parsed or validated.
 *
 * Why: zod 3 does work and records an issue for every invalid value, and error
 * messages, logs and responses then repeat every issue. A 1 MiB body of small
 * invalid values (`[0,0,0,...]`) became about 350,000 issues, over 1 GB of
 * transient heap and a 120 MB error response, enough for one unauthenticated
 * request to kill the server. The node and array limits bound that work no
 * matter which schema runs.
 *
 * Sized from real inputs: the largest JSON inputs seen in the API and UI e2e
 * suites (see the commit message for the numbers), with room to spare for
 * large documents and templates.
 */
export const REQUEST_INPUT_LIMITS = {
  // Largest seen: 7 (an envelope payload with recipients, fields and meta),
  // plus 2 for the tRPC batch and transformer wrappers.
  maxDepth: 32,
  maxArrayLength: 1000,
  maxObjectKeys: 1000,
  maxNodes: 10000,
  maxStringLength: 64 * 1024,
  /**
   * Fields that carry images or files as text. Every other string, including
   * every object key, is held to `maxStringLength`.
   */
  longStringFields: {
    // Signature images (data URLs) in field values: `envelope.field.sign`,
    // `field.signFieldWithToken` and `template.createDocumentFromDirectTemplate`.
    value: DEFAULT_REQUEST_BODY_LIMIT,
    // `embeddingPresign.persistEmbedSignature` and the profile signature.
    signature: DEFAULT_REQUEST_BODY_LIMIT,
    // `profile.setProfileImage`.
    bytes: AVATAR_IMAGE_BASE64_MAX_LENGTH,
    // `template.uploadBulkSend`.
    csv: BULK_SEND_CSV_MAX_LENGTH,
    // Organisation and team branding settings.
    brandingCss: BRANDING_CSS_MAX_LENGTH,
  },
} as const satisfies JsonStructureLimits;
