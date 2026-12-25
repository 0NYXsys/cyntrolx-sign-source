import { describe, expect, it } from 'vitest';

import { splitFilesIntoUploadBatches } from './upload-batches';

const MIB = 1024 * 1024;

const file = (name: string, megabytes: number) => ({ name, size: Math.round(megabytes * MIB) });

const names = (batches: Array<Array<{ name: string }>>) => batches.map((batch) => batch.map(({ name }) => name));

describe('splitFilesIntoUploadBatches', () => {
  it('keeps small files in one request', () => {
    expect(names(splitFilesIntoUploadBatches([file('a', 1), file('b', 2), file('c', 3)], 50 * MIB))).toEqual([
      ['a', 'b', 'c'],
    ]);
  });

  it('sends several large files one per request, in order', () => {
    expect(names(splitFilesIntoUploadBatches([file('a', 40), file('b', 45), file('c', 50)], 50 * MIB))).toEqual([
      ['a'],
      ['b'],
      ['c'],
    ]);
  });

  it('fills each request up to the limit', () => {
    expect(
      names(splitFilesIntoUploadBatches([file('a', 20), file('b', 20), file('c', 20), file('d', 5)], 50 * MIB)),
    ).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });

  it('puts a file over the limit in a request of its own', () => {
    expect(names(splitFilesIntoUploadBatches([file('a', 1), file('big', 60), file('b', 1)], 50 * MIB))).toEqual([
      ['a'],
      ['big'],
      ['b'],
    ]);
  });

  it('never puts more than the limit in one request', () => {
    const files = Array.from({ length: 40 }, (_, index) => file(`f${index}`, (index % 7) * 4 + 0.5));

    for (const batch of splitFilesIntoUploadBatches(files, 50 * MIB)) {
      const total = batch.reduce((sum, { size }) => sum + size, 0);

      expect(batch.length === 1 || total <= 50 * MIB).toBe(true);
    }

    expect(splitFilesIntoUploadBatches(files, 50 * MIB).flat()).toEqual(files);
  });

  it('returns no requests for no files', () => {
    expect(splitFilesIntoUploadBatches([], 50 * MIB)).toEqual([]);
  });
});
