import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, sep } from 'node:path';
const MAX_FILE_BYTES = 16_384;
function isInsideRoot(realFile: string, realRoot: string): boolean {
  const normFile = process.platform === 'win32' ? realFile.toLowerCase() : realFile;
  const normRoot = process.platform === 'win32' ? realRoot.toLowerCase() : realRoot;
  const rel = relative(normRoot, normFile);
  return Boolean(rel) && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}
/** Validate the opened object, then read only that descriptor (also bound concurrent growth). */
export function readCredentialFile(file: string, root: string): Buffer {
  const prior = lstatSync(file);
  if (
    !prior.isFile() ||
    prior.isSymbolicLink() ||
    prior.size > MAX_FILE_BYTES ||
    !isInsideRoot(realpathSync(file), realpathSync(root))
  )
    throw new Error('Invalid credential file');
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const opened = fstatSync(fd);
    if (!opened.isFile() || opened.dev !== prior.dev || opened.ino !== prior.ino ||
      opened.size > MAX_FILE_BYTES) throw new Error('Credential file changed');
    const buffer = Buffer.alloc(MAX_FILE_BYTES + 1);
    let length = 0;
    while (length < buffer.length) {
      const read = readSync(fd, buffer, length, buffer.length - length, length);
      if (!read) break;
      length += read;
    }
    if (length > MAX_FILE_BYTES) throw new Error('Credential file too large');
    return buffer.subarray(0, length);
  } finally { closeSync(fd); }
}
