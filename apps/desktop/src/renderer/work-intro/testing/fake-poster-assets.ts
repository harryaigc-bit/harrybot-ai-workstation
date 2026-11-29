/** Test support only: a stateful stand-in for the Asset Engine channels the work poster uses (import, references, bytes). */
import { vi } from 'vitest';

/** A stateful stand-in for the Asset Engine channels the poster uses: import (dialog), references, exact bytes. */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- test helper; the mock shape is the inferred type
export function fakeAssets() {
  const references: { referenceId: string; assetId: string; targetId: string; role: string }[] = [];
  const assets = new Map<string, { type: string; versionId: string; mimeType: string }>();
  let counter = 0;
  let nextChoice: { assetId: string; type: string } | 'CANCEL' | 'DUPLICATE' = 'CANCEL';
  const api = {
    importAsset: vi.fn(async (request: { stagingId?: string }) => {
      if (request.stagingId !== undefined) {
        const existing = [...assets.keys()][0] as string;
        return { status: 'SKIPPED_DUPLICATE', assetId: existing, type: 'IMAGE' };
      }
      if (nextChoice === 'CANCEL') return { status: 'CANCELLED' };
      if (nextChoice === 'DUPLICATE') {
        return {
          status: 'DUPLICATE_DECISION_REQUIRED',
          stagingId: 'stage-1',
          duplicateInfo: { existingAssetId: 'a-1', existingAssetName: 'poster', hashSha256: 'x' },
          originalName: 'poster.png',
          sizeBytes: 3,
        };
      }
      assets.set(nextChoice.assetId, {
        type: nextChoice.type,
        versionId: `v-${nextChoice.assetId}`,
        mimeType: 'image/png',
      });
      return { status: 'IMPORTED', assetId: nextChoice.assetId, type: nextChoice.type };
    }),
    listAssetReferences: vi.fn(async (request: { targetId: string; role: string }) => {
      const found = references.filter(
        (item) => item.targetId === request.targetId && item.role === request.role,
      );
      return { references: found, total: found.length };
    }),
    attachAssetReference: vi.fn(
      async (request: { assetId: string; targetId: string; role: string }) => {
        counter += 1;
        references.push({ referenceId: `r-${counter}`, ...request });
        return { referenceId: `r-${counter}` };
      },
    ),
    detachAssetReference: vi.fn(async (request: { referenceId: string }) => {
      const at = references.findIndex((item) => item.referenceId === request.referenceId);
      if (at >= 0) references.splice(at, 1);
      return { detached: at >= 0 };
    }),
    getAsset: vi.fn(async (request: { assetId: string }) => ({
      assetId: request.assetId,
      currentVersionId: assets.get(request.assetId)?.versionId ?? null,
    })),
    readAssetVersionBytes: vi.fn(async (request: { assetId: string }) => ({
      bytes: new Uint8Array([137, 80, 78, 71]),
      mimeType: assets.get(request.assetId)?.mimeType ?? 'image/png',
    })),
  };
  return {
    api,
    references,
    choose: (value: typeof nextChoice) => {
      nextChoice = value;
    },
    /** A work that already has its poster (an Asset attached with the role POSTER). */
    withPoster: (storyId: string, assetId = 'a-1') => {
      assets.set(assetId, { type: 'IMAGE', versionId: `v-${assetId}`, mimeType: 'image/png' });
      counter += 1;
      references.push({ referenceId: `r-${counter}`, assetId, targetId: storyId, role: 'POSTER' });
    },
  };
}
