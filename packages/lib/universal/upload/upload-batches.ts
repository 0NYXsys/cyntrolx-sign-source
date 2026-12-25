import { APP_DOCUMENT_UPLOAD_SIZE_LIMIT } from '../../constants/app';
import { megabytesToBytes } from '../unit-convertions';

/**
 * The total size of the files one upload request may carry. The server accepts
 * one maximum-size document per request (plus room for the form fields and
 * multipart framing), see `server-only/body-limit/body-limits.ts`.
 */
export const getMaxUploadBatchBytes = () => megabytesToBytes(APP_DOCUMENT_UPLOAD_SIZE_LIMIT);

/**
 * Splits files, in order, into groups whose total size fits in one upload
 * request. A file that is larger than the limit on its own gets its own group
 * (the server rejects it, so callers should filter those out first).
 *
 * Several small files share a request; large files go one per request.
 */
export const splitFilesIntoUploadBatches = <T extends { size: number }>(
  files: T[],
  maxBatchBytes: number = getMaxUploadBatchBytes(),
): T[][] => {
  const batches: T[][] = [];

  let current: T[] = [];
  let currentBytes = 0;

  for (const file of files) {
    if (current.length > 0 && currentBytes + file.size > maxBatchBytes) {
      batches.push(current);
      current = [];
      currentBytes = 0;
    }

    current.push(file);
    currentBytes += file.size;
  }

  if (current.length > 0) {
    batches.push(current);
  }

  return batches;
};
