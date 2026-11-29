/**
 * Real bundle: validate a Runtime Integration Bundle built from the real sealed
 * PACK-v001. Runs against the bundle the desktop app ships (real-bundle-dir.ts) or the one
 * HAIRUIBO_FACS_KNOWLEDGE_BUNDLE_DIR points to; skipped only if there is none.
 * No production path is hard-coded.
 */

import { describe, expect, it } from 'vitest';
import { createDirectoryPackSource } from '../directory-pack-source';
import { KnowledgePackLoader } from '../knowledge-pack-loader';
import { realBundleDir } from './real-bundle-dir';

const bundleDir = realBundleDir();

describe.skipIf(!bundleDir)('real sealed PACK-v001 runtime bundle', () => {
  it('loads as READY with the pinned production identity', () => {
    const loader = new KnowledgePackLoader();
    const result = loader.load(createDirectoryPackSource(bundleDir ?? ''));
    expect(result).toMatchObject({ ok: true, state: 'READY' });
    expect(loader.getStatus().active).toMatchObject({
      sourcePackId: 'PACK-v001',
      formatVersion: 1,
      schemaVersion: 1,
    });
  });
});
