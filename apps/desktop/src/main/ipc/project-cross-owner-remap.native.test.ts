import { describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync, symlinkSync } from 'node:fs';
import { join, dirname } from 'node:path';
import {
  AssetImportContributor,
  AssetBackupContributor,
  AssetExportContributor,
  AssetCloneContributor,
  AssetRestoreContributor,
} from '@hairuibo/asset-core';
import { CharacterImportContributor } from '@hairuibo/character-core';
import { StoryImportContributor } from '@hairuibo/story-engine';
import { LocationImportContributor } from '@hairuibo/location-core';
import { ScriptImportContributor } from '@hairuibo/screenplay-engine';
import { createProjectLifecycleRemap } from '@hairuibo/project-core';
import { useCrossOwnerNativeFixture } from './testing/project-cross-owner-native-fixture';

describe('H03 populated cross-owner references (native)', () => {
  const fixture = useCrossOwnerNativeFixture();
  it.each([false, true])(
    'retains live references and immutable origin snapshots regardless of owner order (reverse=%s)',
    async (reverse) => {
      const db = fixture.client.getDb();
      const contributors = [
        new AssetImportContributor(),
        new CharacterImportContributor(),
        new StoryImportContributor(),
        new LocationImportContributor(),
        new ScriptImportContributor(),
      ];
      if (reverse) contributors.reverse();
      const remap = createProjectLifecycleRemap(
        db,
        '11111111-1111-4111-8111-111111111111',
        'new',
        contributors,
      );
      for (const c of contributors)
        await c.contributeImport(
          '11111111-1111-4111-8111-111111111111',
          'new',
          fixture.root,
          db,
          remap,
        );
      const one = (table: string) =>
        db.prepare(`SELECT * FROM ${table}`).get() as Record<string, unknown>;
      const character = one('t_character'),
        story = one('t_story'),
        scene = one('t_story_scene'),
        location = one('t_location'),
        asset = one('t_asset'),
        doc = one('t_script_document'),
        block = one('t_script_block');
      expect(one('t_scene_character_reference')['character_id']).toBe(character['id']);
      expect(location['spatial_area_id']).toBe(one('t_spatial_area')['id']);
      expect(one('t_blocking_participant_slot')['preset_id']).toBe(one('t_blocking_preset')['id']);
      expect(one('t_blocking_participant_slot')['slot_id']).toBe('character');
      expect(one('t_blocking_interaction_point')['participant_slot_ids_json']).toBe(
        '["character"]',
      );
      expect(doc['story_id']).toBe(story['id']);
      expect(block['scene_id']).toBe(scene['id']);
      expect(one('t_script_reference')['entity_id']).toBe(character['id']);
      expect(one('t_asset_reference')['target_id']).toBe(character['id']);
      expect(JSON.parse(String(block['attrs_json']))).toEqual({
        blockId: block['id'],
        sceneId: scene['id'],
        note: 'scene',
      });
      expect(JSON.parse(String(location['cover_asset_ref_json']))).toEqual({
        assetId: asset['id'],
        caption: 'asset',
      });
      expect(one('t_generation_provenance')['source_project_id']).toBe(
        '11111111-1111-4111-8111-111111111111',
      );
      expect(one('t_generation_provenance')['source_scene_id']).toBe('scene');
      expect(one('t_generation_provenance')['source_asset_ids']).toBe('asset');
      expect(block['text']).toBe('scene character asset 原文');
      expect(one('t_script_version')['snapshot']).toBe(
        '{"documentId":"document","sceneId":"scene","projectId":"11111111-1111-4111-8111-111111111111"}',
      );
      expect(one('t_script_version')['checksum']).toBe('snapshot-hash');
      expect(one('t_script_recovery_snapshot')['document_id']).toBe(doc['id']);
      expect(one('t_script_recovery_snapshot')['snapshot']).toBe('{"sceneId":"scene"}');
      expect(one('t_database_entry_binding_snapshot')['link_id']).toBe(one('t_asset_link')['id']);
      expect(one('t_database_entry_binding_snapshot')['source_entry_id']).toBe('global-character');
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      for (const table of [
        't_asset',
        't_character',
        't_character_state',
        't_story',
        't_story_scene',
        't_location',
        't_script_document',
        't_script_block',
        't_script_reference',
        't_script_version',
        't_script_recovery_snapshot',
        't_asset_link',
        't_database_entry_binding_snapshot',
      ])
        expect(db.prepare(`SELECT COUNT(*) n FROM ${table}`).get()).toEqual({ n: 1 });
    },
  );

  it.each(['clone', 'import', 'restore'] as const)(
    'real Asset %s validation rejects missing required payload',
    async (operation) => {
      const id = '11111111-1111-4111-8111-111111111111';
      const result =
        operation === 'clone'
          ? await new AssetCloneContributor().validateClone(
              id,
              fixture.root,
              fixture.client.getDb(),
            )
          : operation === 'import'
            ? await new AssetImportContributor().validateImport(
                id,
                fixture.root,
                fixture.client.getDb(),
              )
            : await new AssetRestoreContributor().validateRestore(
                id,
                fixture.root,
                fixture.client.getDb(),
              );
      expect(result).toBe(false);
    },
  );

  it('rejects a real Asset backup whose DB requires a missing file', async () => {
    const contributor = new AssetBackupContributor();
    await contributor.contributeBackup(
      '11111111-1111-4111-8111-111111111111',
      fixture.root,
      fixture.root,
      fixture.client.getDb(),
    );
    expect(
      await contributor.validateBackup('11111111-1111-4111-8111-111111111111', fixture.root),
    ).toBe(false);
  });

  it('rejects required Asset payload reached through a junction outside the project root', async () => {
    const outside = join(dirname(fixture.root), 'outside-assets');
    mkdirSync(outside);
    writeFileSync(join(outside, 'image.png'), 'external bytes');
    symlinkSync(
      outside,
      join(fixture.root, 'assets'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    expect(
      await new AssetCloneContributor().validateClone(
        '11111111-1111-4111-8111-111111111111',
        fixture.root,
        fixture.client.getDb(),
      ),
    ).toBe(false);
  });

  it('rejects a real Asset export whose DB requires a missing file', async () => {
    mkdirSync(join(fixture.root, 'assets'));
    const contributor = new AssetExportContributor();
    await contributor.contributeExport(
      '11111111-1111-4111-8111-111111111111',
      fixture.root,
      fixture.root,
    );
    expect(
      await contributor.validateExport('11111111-1111-4111-8111-111111111111', fixture.root),
    ).toBe(false);
  });
});
