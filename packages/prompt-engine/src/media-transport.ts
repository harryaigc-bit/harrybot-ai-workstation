import { open, lstat, realpath } from 'node:fs/promises';
import { Buffer } from 'node:buffer';
import { resolve, relative, isAbsolute, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import { assertPromptSourceId } from '@hairuibo/prompt-domain';
import type { AssetGetResult } from '@hairuibo/asset-core';
import type { ModelMediaInput } from '@prompt-skills/h3-prompt-director';

/** Host memory bound, independently overrideable; never a target-model capability claim. */
const defaultMaxBytes = 32 * 1024 * 1024;

export async function readPromptMedia(
  projectId: string,
  asset: AssetGetResult,
  projectRoot: string,
  maxBytes = defaultMaxBytes,
): Promise<ModelMediaInput> {
  assertPromptSourceId(projectId, 'projectId');
  if (asset.projectId !== projectId)
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_OWNERSHIP_MISMATCH,
      'Media source belongs to another Project.',
    );
  try {
    if (
      asset.lifecycleState !== 'ACTIVE' ||
      asset.deletedAt !== null ||
      !Number.isSafeInteger(maxBytes) ||
      maxBytes < 1
    )
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_INVALID_MEDIA,
        'Media source or host byte bound is unavailable.',
      );
    const kind = asset.mimeType.startsWith('image/')
      ? 'image'
      : asset.mimeType.startsWith('video/')
        ? 'video'
        : asset.mimeType.startsWith('audio/')
          ? 'audio'
          : undefined;
    if (!kind)
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_INVALID_MEDIA,
        'Asset has no declared media MIME type.',
      );
    const root = resolve(projectRoot);
    const file = resolve(root, asset.storagePath);
    const contained = relative(root, file);
    if (
      !contained ||
      contained === '..' ||
      contained.startsWith('..' + sep) ||
      isAbsolute(contained)
    )
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_INVALID_MEDIA,
        'Media path leaves Project scope.',
      );
    let ancestor = root;
    for (const component of ['', ...contained.split(sep)]) {
      ancestor = resolve(ancestor, component);
      if ((await lstat(ancestor)).isSymbolicLink())
        throw new HairuiboError(
          PROMPT_ERROR_CODES.PROMPT_INVALID_MEDIA,
          'Media path contains a symbolic link or junction.',
        );
    }
    const canonicalRoot = await realpath(root);
    const canonicalFile = await realpath(file);
    const canonicalRelative = relative(canonicalRoot, canonicalFile);
    if (
      canonicalRelative.startsWith('..' + sep) ||
      canonicalRelative === '..' ||
      isAbsolute(canonicalRelative)
    )
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_INVALID_MEDIA,
        'Media path resolves outside Project.',
      );
    const handle = await open(canonicalFile, 'r');
    try {
      const before = await handle.stat();
      if (
        !before.isFile() ||
        before.size <= 0 ||
        before.size > maxBytes ||
        before.size !== asset.sizeBytes
      )
        throw new HairuiboError(
          PROMPT_ERROR_CODES.PROMPT_INVALID_MEDIA,
          'Media size is invalid or no longer matches its source.',
        );
      // Read at most the observed size plus one byte, even if the file grows.
      const buffer = Buffer.alloc(before.size + 1);
      let length = 0;
      while (length < buffer.length) {
        const chunk = await handle.read(buffer, length, buffer.length - length, length);
        if (!chunk.bytesRead) break;
        length += chunk.bytesRead;
      }
      const bytes = buffer.subarray(0, length);
      const after = await handle.stat();
      if (
        bytes.length > maxBytes ||
        bytes.length !== before.size ||
        before.mtimeMs !== after.mtimeMs ||
        createHash('sha256').update(bytes).digest('hex') !== asset.hashSha256
      )
        throw new HairuiboError(
          PROMPT_ERROR_CODES.PROMPT_INVALID_MEDIA,
          'Media bytes changed since source selection.',
        );
      return { kind, mimeType: asset.mimeType, data: bytes.toString('base64') };
    } finally {
      await handle.close();
    }
  } catch {
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_INVALID_MEDIA,
      'Media cannot be read safely from the current Project.',
    );
  }
}
