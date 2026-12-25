import { APP_DOCUMENT_UPLOAD_SIZE_LIMIT } from '@documenso/lib/constants/app';
import { msg } from '@lingui/core/macro';
import { ErrorCode, type FileRejection } from 'react-dropzone';
import { match } from 'ts-pattern';

const MAX_NAMED_FILES = 3;

const formatMegabytes = (bytes: number) => (bytes / (1024 * 1024)).toFixed(1);

/**
 * Names the file (or the first few files) that are over the upload limit and
 * says what the limit is.
 */
const describeTooLargeFiles = (fileRejections: FileRejection[]) => {
  const tooLarge = fileRejections.filter((rejection) =>
    rejection.errors.some((error) => error.code === ErrorCode.FileTooLarge),
  );

  if (tooLarge.length <= 1) {
    const fileName = tooLarge[0]?.file.name ?? fileRejections[0]?.file.name ?? '';
    const fileSize = formatMegabytes(tooLarge[0]?.file.size ?? fileRejections[0]?.file.size ?? 0);

    return msg`"${fileName}" is ${fileSize} MB. Files can be up to ${APP_DOCUMENT_UPLOAD_SIZE_LIMIT} MB.`;
  }

  const fileCount = tooLarge.length;
  const fileNames =
    tooLarge
      .slice(0, MAX_NAMED_FILES)
      .map((rejection) => `"${rejection.file.name}"`)
      .join(', ') + (tooLarge.length > MAX_NAMED_FILES ? ', ...' : '');

  return msg`${fileCount} files are larger than ${APP_DOCUMENT_UPLOAD_SIZE_LIMIT} MB, the largest file you can upload: ${fileNames}.`;
};

export const buildDropzoneRejectionDescription = (fileRejections: FileRejection[]) => {
  const errorCode = fileRejections[0]?.errors[0]?.code;

  return match(errorCode)
    .with(ErrorCode.FileTooLarge, () => describeTooLargeFiles(fileRejections))
    .with(ErrorCode.FileInvalidType, () => msg`Only PDF files are allowed`)
    .with(ErrorCode.FileTooSmall, () => msg`File is too small`)
    .with(ErrorCode.TooManyFiles, () => msg`Only one file can be uploaded at a time`)
    .otherwise(() => msg`Unknown error`);
};
