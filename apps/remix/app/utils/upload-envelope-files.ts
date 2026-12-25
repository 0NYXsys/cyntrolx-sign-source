import { splitFilesIntoUploadBatches } from '@documenso/lib/universal/upload/upload-batches';
import type { TCreateEnvelopePayload } from '@documenso/trpc/server/envelope-router/create-envelope.types';
import type { TCreateEnvelopeItemsPayload } from '@documenso/trpc/server/envelope-router/create-envelope-items.types';

type UploadEnvelopeFilesOptions = {
  files: File[];
  payload: TCreateEnvelopePayload;
  createEnvelope: (formData: FormData) => Promise<{ id: string }>;
  createEnvelopeItems: (formData: FormData) => Promise<unknown>;
};

export type UploadEnvelopeFilesResult = {
  envelopeId: string;
  /**
   * Files that were not added because a later request failed, in drop order.
   */
  failedFiles: File[];
  failedError?: unknown;
};

const buildFormData = (payload: unknown, files: File[]) => {
  const formData = new FormData();

  formData.append('payload', JSON.stringify(payload));

  for (const file of files) {
    formData.append('files', file);
  }

  return formData;
};

/**
 * Creates an envelope from dropped or picked files without exceeding the
 * per-request upload limit: the server accepts one maximum-size document per
 * request, so the files are split into groups that fit. The envelope is created
 * with the first group and the other groups are added to it one request at a
 * time, in order.
 *
 * Throws when the envelope cannot be created. When a later group fails, the
 * envelope is kept and the files that were not added are returned, so the
 * caller can open the envelope and say which files are missing.
 */
export const uploadEnvelopeFiles = async ({
  files,
  payload,
  createEnvelope,
  createEnvelopeItems,
}: UploadEnvelopeFilesOptions): Promise<UploadEnvelopeFilesResult> => {
  const [firstBatch = [], ...otherBatches] = splitFilesIntoUploadBatches(files);

  const { id: envelopeId } = await createEnvelope(buildFormData(payload, firstBatch));

  for (const [index, batch] of otherBatches.entries()) {
    try {
      await createEnvelopeItems(buildFormData({ envelopeId } satisfies TCreateEnvelopeItemsPayload, batch));
    } catch (error) {
      // Stop here so the files that were added keep the order they were dropped in.
      return {
        envelopeId,
        failedFiles: otherBatches.slice(index).flat(),
        failedError: error,
      };
    }
  }

  return { envelopeId, failedFiles: [] };
};
