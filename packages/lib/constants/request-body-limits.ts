const KIB = 1024;
const MIB = 1024 * KIB;

/**
 * Largest request body accepted on `/api/*` unless a route has its own limit
 * in `server-only/body-limit/body-limits.ts`.
 *
 * Sized for the largest JSON request the app sends in normal use: a signing
 * request that carries an uploaded signature image. The signature pad exports
 * a PNG of at most 928x406 pixels, which comes to roughly 0.6 MB for a photo
 * of a signature on paper and 50 KB for a drawn one. Persisted embed
 * signatures are capped at the same 1 MiB.
 *
 * The limit exists because zod 3 records one issue per invalid array element,
 * so routes that validate input before authenticating turned a 5 MiB body into
 * more than 1.7 GB of heap.
 */
export const DEFAULT_REQUEST_BODY_LIMIT = 1 * MIB;

/**
 * Longest text part (such as the JSON `payload`) accepted in a multipart
 * request. Upload routes allow bodies far larger than the default limit for
 * their files, so this keeps the JSON next to the files within the default.
 */
export const MULTIPART_TEXT_FIELD_MAX_LENGTH = DEFAULT_REQUEST_BODY_LIMIT;

/**
 * Most parts accepted in one multipart request. Each part becomes at least
 * one zod issue when it is invalid, so the count is capped as well as the size.
 */
export const MULTIPART_MAX_PARTS = 1000;

/**
 * Room for multipart boundaries, part headers and the JSON `payload` part that
 * travel with the files of an upload request.
 */
export const MULTIPART_REQUEST_OVERHEAD = DEFAULT_REQUEST_BODY_LIMIT + 64 * KIB;

/**
 * Longest base64 avatar image (`profile.setProfileImage`): the avatar picker
 * accepts files up to 1 MiB and sends them base64 encoded, 4 characters for
 * every 3 bytes.
 */
export const AVATAR_IMAGE_BASE64_MAX_LENGTH = Math.ceil(MIB / 3) * 4;

/**
 * Longest CSV (in characters) accepted by the template bulk send upload.
 */
export const BULK_SEND_CSV_MAX_LENGTH = 4 * MIB;

export const BYTES_PER_MEBIBYTE = MIB;
