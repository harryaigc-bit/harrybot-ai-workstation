/**
 * Asset Workflow Integration Tests
 *
 * M04 Asset Engine — cross-service workflow integration tests.
 * Tests multi-service scenarios that span AssetService, AssetReferenceService,
 * AssetTagService, TemporaryAssetService, GenerationProvenanceService, and
 * ExternalAssetLinkService working together with a real in-memory database.
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import { createAssetTables } from './test-helpers/asset-schema';
import { AssetService } from './asset-service';
import { AssetReferenceService } from './asset-reference-service';
import { AssetTagService } from './asset-tag-service';
import { TemporaryAssetService } from './temporary-asset-service';
import { GenerationProvenanceService } from './generation-provenance-service';
import { ExternalAssetLinkService } from './external-asset-link-service';

describe('Asset Workflow Integration', () => {
  let db: BetterSqlite3Database;
  let assetService: AssetService;
  let refService: AssetReferenceService;
  let tagService: AssetTagService;
  let tempService: TemporaryAssetService;
  let provenanceService: GenerationProvenanceService;
  let linkService: ExternalAssetLinkService;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    createAssetTables(db);
    assetService = new AssetService(db as any);
    refService = new AssetReferenceService(db as any);
    tagService = new AssetTagService(db as any);
    tempService = new TemporaryAssetService(db as any);
    provenanceService = new GenerationProvenanceService(db as any);
    linkService = new ExternalAssetLinkService(db as any);
  });

  afterEach(() => {
    db.close();
  });

  // Helper: create a test asset via service
  function importAsset(
    overrides: Record<string, unknown> = {},
  ): ReturnType<AssetService['import']> {
    const name =
      (typeof overrides['name'] === 'string' ? overrides['name'] : null) ?? 'test-asset.png';
    const hash =
      (typeof overrides['hash'] === 'string' ? overrides['hash'] : null) ??
      `hash-${Math.random().toString(36).substring(2, 9)}`;
    const type = (typeof overrides['type'] === 'string' ? overrides['type'] : null) ?? 'image';
    return assetService.import(
      'proj-1',
      '/path/to/file.png',
      name,
      'image/png',
      1024,
      hash,
      type,
      '/storage/test-asset.png',
      overrides['description'] as string | undefined,
      overrides['tags'] as readonly string[] | undefined,
      overrides['duplicateDecision'] as string | undefined,
    );
  }

  // ---- Full Asset Lifecycle ----

  describe('full asset lifecycle: import → replace → restoreVersion → recycle → restore → purge', () => {
    it('should complete the full lifecycle successfully', () => {
      // 1. Import
      const imported = importAsset({ name: 'lifecycle.png', hash: 'lifecycle-hash' });
      expect(imported.duplicateDetected).toBe(false);
      expect(imported.lifecycleState).toBe('ACTIVE');

      const original = assetService.get('proj-1', imported.assetId);
      // 2. Replace
      const replaced = assetService.replace(
        'proj-1',
        imported.assetId,
        '/storage/v2.png',
        'lifecycle-hash-v2',
        2048,
        'image/png',
      );
      expect(replaced.previousVersionId).toBe(original.currentVersionId);
      expect(replaced.lifecycleState).toBe('ACTIVE');

      // 3. Replace again (creates version chain)
      const replaced2 = assetService.replace(
        'proj-1',
        imported.assetId,
        '/storage/v3.png',
        'lifecycle-hash-v3',
        3072,
        'image/png',
      );
      expect(replaced2.previousVersionId).not.toBeNull(); // Has previous version

      // 4. Restore version
      const restored = assetService.restoreVersion('proj-1', imported.assetId);
      expect(restored.currentVersionId).toBe(replaced2.previousVersionId);
      expect(restored.previousVersionId).not.toBeNull();

      // 5. Recycle
      const recycled = assetService.recycle('proj-1', imported.assetId);
      expect(recycled.recycled).toBe(true);
      expect(recycled.referenceCount).toBe(0);

      // 6. Restore from recycle
      const restoredFromRecycle = assetService.restoreFromRecycle('proj-1', imported.assetId);
      expect(restoredFromRecycle.lifecycleState).toBe('ACTIVE');

      // 7. Recycle again and purge
      assetService.recycle('proj-1', imported.assetId);
      const purged = assetService.purge('proj-1', imported.assetId);
      expect(purged.purged).toBe(true);

      // 8. Verify asset is now PURGED
      const asset = assetService.get('proj-1', imported.assetId);
      expect(asset.lifecycleState).toBe('PURGED');
    });
  });

  // ---- Duplicate Detection & Fork ----

  describe('duplicate detection → fork with reference migration', () => {
    it('should detect duplicate, then fork and migrate references', () => {
      // 1. Import first asset
      const first = importAsset({ name: 'original.png', hash: 'dup-hash' });

      // 2. Try to import duplicate (no decision)
      const duplicate = importAsset({ name: 'duplicate.png', hash: 'dup-hash' });
      expect(duplicate.duplicateDetected).toBe(true);
      expect(duplicate.assetId).toBe(first.assetId); // Returns existing

      // 3. Import with KEEP_BOTH
      const kept = importAsset({
        name: 'kept-both.png',
        hash: 'dup-hash',
        duplicateDecision: 'KEEP_BOTH',
      });
      expect(kept.duplicateDetected).toBe(false); // New asset created
      expect(kept.assetId).not.toBe(first.assetId);

      // 4. Attach references to first asset
      const ref1 = refService.attach('proj-1', first.assetId, 'scene', 'shot', 'shot-1', 'primary');
      refService.attach('proj-1', first.assetId, 'scene', 'shot', 'shot-2', 'secondary');

      // 5. Fork first asset and move ref1 to forked
      const forked = assetService.fork('proj-1', first.assetId, [ref1.referenceId], 'Forked Asset');
      expect(forked.name).toBe('Forked Asset');
      expect(forked.movedReferenceCount).toBe(1);

      // 6. Verify references are correctly distributed
      const sourceRefs = refService.list('proj-1', first.assetId);
      expect(sourceRefs.total).toBe(1); // Only ref2 remains
      expect(sourceRefs.references[0]!.targetId).toBe('shot-2');

      const forkedRefs = refService.list('proj-1', forked.assetId);
      expect(forkedRefs.total).toBe(1); // ref1 moved to forked
      expect(forkedRefs.references[0]!.targetId).toBe('shot-1');
    });
  });

  // ---- Recycle with Reference Guard → ForceDelete ----

  describe('recycle guard → force delete with references', () => {
    it('should block recycling when references exist, then force delete', () => {
      // 1. Import asset
      const asset = importAsset({ name: 'guarded.png' });

      // 2. Attach references
      refService.attach('proj-1', asset.assetId, 'scene', 'shot', 'shot-1', 'primary');
      refService.attach('proj-1', asset.assetId, 'scene', 'shot', 'shot-2', 'secondary');

      // 3. Try to recycle - should be blocked
      const result = assetService.recycle('proj-1', asset.assetId);
      expect(result.recycled).toBe(false);
      expect(result.referenceCount).toBe(2);
      expect(result.allowedActions).toContain('FORCE_DELETE');
      expect(result.allowedActions).toContain('FORK');

      // 4. Verify asset is still ACTIVE
      const stillActive = assetService.get('proj-1', asset.assetId);
      expect(stillActive.lifecycleState).toBe('ACTIVE');

      // 5. Force delete
      const forceDeleted = assetService.forceDelete('proj-1', asset.assetId, 'references exist');
      expect(forceDeleted.forceDeleted).toBe(true);
      expect(forceDeleted.tombstonedReferences).toBe(2);

      // 6. Verify asset is PURGED
      const purged = assetService.get('proj-1', asset.assetId);
      expect(purged.lifecycleState).toBe('PURGED');
    });
  });

  // ---- Temporary Asset → Promote → Provenance ----

  describe('temporary asset → promote → provenance chain', () => {
    it('should create temp, promote to asset, and create provenance', () => {
      // 1. Create temporary asset
      const temp = tempService.create(
        'proj-1',
        '/tmp/gen-image.png',
        'image',
        'image/png',
        new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(), // 24h from now
        { prompt: 'a beautiful sunset', generationType: 'txt2img', providerId: 'provider-1' },
      );
      expect(temp.tempResultId).toBeDefined();
      expect(temp.status).toBe('ACTIVE');

      // 2. Promote to permanent asset
      const promoted = tempService.promote(
        'proj-1',
        temp.tempResultId,
        'Sunset Image',
        '/storage/sunset.png',
        2048,
        'promoted-hash',
        'image/png',
        'AI-generated sunset',
        undefined, // width
        undefined, // height
        undefined, // durationMs
        // Explicit provenance data
        {
          generationType: 'txt2img',
          prompt: 'a beautiful sunset',
          providerId: 'provider-1',
        },
      );
      expect(promoted.assetId).toBeDefined();
      expect(promoted.name).toBe('Sunset Image');
      expect(promoted.lifecycleState).toBe('ACTIVE');

      // 3. Verify provenance was created
      const provenance = provenanceService.get('proj-1', promoted.assetId);
      expect(provenance).not.toBeNull();
      expect(provenance!.generationType).toBe('txt2img');
      expect(provenance!.prompt).toBe('a beautiful sunset');
    });
  });

  // ---- External Link Lifecycle ----

  describe('external link lifecycle: create → update → disconnect', () => {
    it('should manage link state transitions correctly', () => {
      // 1. Import asset for linking
      const asset = importAsset({ name: 'linked.png' });

      // 2. Create external link
      const linkId = linkService.create(
        'proj-1',
        asset.assetId,
        'figma',
        'file',
        'figma-file-123',
        'synced',
      );
      expect(linkId).toBeDefined();

      // 3. List links
      const links = linkService.list('proj-1', asset.assetId, 'figma');
      expect(links.total).toBe(1);
      expect(links.links[0]!.linkState).toBe('LINKED');
      expect(links.links[0]!.externalEntityId).toBe('figma-file-123');

      // 4. Update link state to SYNCING
      const updated = linkService.update('proj-1', linkId, 'SYNCING');
      expect(updated.linkState).toBe('SYNCING');

      // 5. Update to SYNCED
      const synced = linkService.update('proj-1', linkId, 'SYNCED', 'local-hash', 'ext-hash');
      expect(synced.linkState).toBe('SYNCED');

      // 6. Disconnect
      const disconnected = linkService.disconnect('proj-1', linkId);
      expect(disconnected).toBe(true);

      // 7. Verify DISCONNECTED cannot transition back
      expect(() => {
        linkService.update('proj-1', linkId, 'SYNCING');
      }).toThrow();

      // 8. List all links (should still show disconnected link)
      const allLinks = linkService.list('proj-1', asset.assetId);
      expect(allLinks.total).toBe(1);
    });
  });

  // ---- Tag + Asset Integration ----

  describe('asset with tags: import → add tags → list → remove', () => {
    it('should manage tags on an asset throughout its lifecycle', () => {
      // 1. Import with tags
      const asset = importAsset({
        name: 'tagged.png',
        tags: ['style:anime', 'type:background'],
      });

      // 2. List tags (should have the import tags)
      const tags = tagService.list('proj-1', asset.assetId);
      expect(tags.length).toBe(2);

      // 3. Add another tag
      const newTagId = tagService.add('proj-1', asset.assetId, 'source', 'ai-gen');
      expect(newTagId).toBeDefined();

      // 4. List again
      const allTags = tagService.list('proj-1', asset.assetId);
      expect(allTags.length).toBe(3);

      // 5. Remove a tag
      const removed = tagService.remove('proj-1', newTagId);
      expect(removed).toBe(true);

      // 6. Verify removal
      const remainingTags = tagService.list('proj-1', asset.assetId);
      expect(remainingTags.length).toBe(2);
    });
  });

  // ---- Cross-Project Isolation ----

  describe('cross-project isolation', () => {
    it('should isolate assets between projects', () => {
      // 1. Import asset in proj-1
      importAsset({ name: 'proj1-asset.png', hash: 'proj1-hash' });

      // 2. Import asset in proj-2 (using same hash but different project)
      const asset2 = assetService.import(
        'proj-2',
        '/path/to/file.png',
        'proj2-asset.png',
        'image/png',
        1024,
        'proj1-hash',
        'image',
        '/storage/proj2.png',
      );
      expect(asset2.duplicateDetected).toBe(false); // Different project, no duplicate

      // 3. List assets per project
      const proj1Assets = assetService.list('proj-1');
      const proj2Assets = assetService.list('proj-2');
      expect(proj1Assets.total).toBe(1);
      expect(proj2Assets.total).toBe(1);
      expect(proj1Assets.assets[0]!.assetId).not.toBe(proj2Assets.assets[0]!.assetId);
    });

    it('should isolate references between projects', () => {
      // 1. Create assets in both projects
      const asset1 = importAsset({ name: 'proj1-asset.png', hash: 'p1-hash' });
      const asset2 = assetService.import(
        'proj-2',
        '/path/to/file.png',
        'proj2-asset.png',
        'image/png',
        1024,
        'p2-hash',
        'image',
        '/storage/p2.png',
      );

      // 2. Attach reference in proj-1
      refService.attach('proj-1', asset1.assetId, 'scene', 'shot', 'shot-1', 'primary');

      // 3. Verify proj-2 asset has no references
      const proj2Refs = refService.list('proj-2', asset2.assetId);
      expect(proj2Refs.total).toBe(0);
    });
  });

  // ---- Cleanup Expired Temporary Assets ----

  describe('cleanup expired temporary assets', () => {
    it('should clean up expired temps but keep active ones', () => {
      // 1. Create expired temp (past expiry)
      tempService.create(
        'proj-1',
        '/tmp/expired.png',
        'image',
        'image/png',
        new Date(Date.now() - 1000).toISOString(), // Already expired
      );

      // 2. Create active temp (future expiry)
      const activeTemp = tempService.create(
        'proj-1',
        '/tmp/active.png',
        'image',
        'image/png',
        new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(), // 24h from now
      );

      // 3. Cleanup expired
      const result = tempService.cleanupExpired('proj-1');
      expect(result.cleanedCount).toBeGreaterThanOrEqual(1);

      // 4. Active temp should still exist (not cleaned)
      // Verify by trying to promote the active one
      const promoted = tempService.promote(
        'proj-1',
        activeTemp.tempResultId,
        'Active Promoted',
        '/storage/active.png',
        1024,
        'active-hash',
        'image/png',
      );
      expect(promoted.assetId).toBeDefined();
    });
  });
});
