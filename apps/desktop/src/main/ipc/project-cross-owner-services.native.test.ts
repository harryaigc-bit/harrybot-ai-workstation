import { describe, expect, it } from 'vitest';
import { DatabaseClient, DATABASE_SCOPES } from '@hairuibo/database';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { registerAssetContributors } from '@hairuibo/asset-core';
import { registerCharacterContributors } from '@hairuibo/character-core';
import { registerStoryContributors } from '@hairuibo/story-engine';
import { registerLocationContributors } from '@hairuibo/location-core';
import { registerScreenplayContributors } from '@hairuibo/screenplay-engine';
import {
  ProjectDuplicateService,
  ProjectBackupService,
  ProjectRestoreService,
  ProjectExportService,
  ProjectImportService,
  ProjectManifestService,
  ProjectRepository,
} from '@hairuibo/project-core';
import { useCrossOwnerNativeFixture } from './testing/project-cross-owner-native-fixture';

describe('H03 populated cross-owner references (native)', () => {
  const fixture = useCrossOwnerNativeFixture();
  it.each(['clone', 'import'] as const)(
    'actual %s services preserve every owner and reference',
    async (operation) => {
      const db = fixture.client.getDb();
      db.prepare("DELETE FROM t_project WHERE id='new'").run();
      db.prepare(
        "UPDATE t_project SET storage_path=? WHERE id='11111111-1111-4111-8111-111111111111'",
      ).run(fixture.root);
      const project = new ProjectRepository(db).findById('11111111-1111-4111-8111-111111111111')!;
      const manifests = new ProjectManifestService();
      manifests.writeManifest(fixture.root, manifests.createManifestFromProject(project));
      mkdirSync(join(fixture.root, 'assets'), { recursive: true });
      writeFileSync(join(fixture.root, 'assets/image.png'), 'original asset payload');
      const services = [
        new ProjectDuplicateService(),
        new ProjectBackupService(),
        new ProjectRestoreService(),
        new ProjectExportService(),
        new ProjectImportService(),
      ] as const;
      for (const register of [
        registerAssetContributors,
        registerCharacterContributors,
        registerStoryContributors,
        registerLocationContributors,
        registerScreenplayContributors,
      ])
        register(...services);
      const tables = (
        db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 't_%' AND name!='t_project'",
          )
          .all() as Array<{ name: string }>
      ).map((row) => row.name);
      db.exec(
        `INSERT INTO t_asset(id,project_id,type,name,mime_type,storage_path,size_bytes,hash_sha256,lifecycle_state) VALUES ('trash','11111111-1111-4111-8111-111111111111','IMAGE','trash','image/png','assets/trash.png',1,'hash','RECYCLED'); INSERT INTO t_temporary_asset_result(id,project_id,temp_path,type,expires_at) VALUES ('temp','11111111-1111-4111-8111-111111111111','temp/missing.png','IMAGE','2099-01-01')`,
      );
      const counts = new Map(
        tables.map((table) => [table, db.prepare(`SELECT COUNT(*) n FROM ${table}`).get()]),
      );
      counts.set('t_asset', { n: 1 });
      counts.set('t_temporary_asset_result', { n: 0 });
      const outputDir = join(dirname(fixture.root), 'results');
      const result =
        operation === 'clone'
          ? await services[0].duplicate({
              sourceProjectId: '11111111-1111-4111-8111-111111111111',
              sourceProjectRoot: fixture.root,
              targetParent: outputDir,
            })
          : await services[4].importProject({
              archivePath: (
                await services[3].exportProject({
                  projectRoot: fixture.root,
                  outputDir,
                  appVersion: '1.0.0',
                })
              ).exportPath,
              targetParent: outputDir,
            });
      const target = new DatabaseClient({
        scope: DATABASE_SCOPES.PROJECT,
        directoryPath: result.projectRoot,
        readonly: true,
      });
      target.connect();
      try {
        const copy = target.getDb();
        for (const table of tables)
          expect(copy.prepare(`SELECT COUNT(*) n FROM ${table}`).get()).toEqual(counts.get(table));
        expect(
          copy
            .prepare(
              `SELECT COUNT(*) n FROM t_scene_character_reference r LEFT JOIN t_character c ON c.id=r.character_id WHERE c.id IS NULL`,
            )
            .get(),
        ).toEqual({ n: 0 });
        expect(
          copy
            .prepare(
              `SELECT COUNT(*) n FROM t_script_document d LEFT JOIN t_story s ON s.id=d.story_id WHERE s.id IS NULL`,
            )
            .get(),
        ).toEqual({ n: 0 });
        expect(
          copy
            .prepare(
              `SELECT COUNT(*) n FROM t_script_block b LEFT JOIN t_story_scene s ON s.id=b.scene_id WHERE s.id IS NULL`,
            )
            .get(),
        ).toEqual({ n: 0 });
        expect(
          copy
            .prepare(
              `SELECT COUNT(*) n FROM t_script_reference r LEFT JOIN t_character c ON c.id=r.entity_id WHERE c.id IS NULL`,
            )
            .get(),
        ).toEqual({ n: 0 });
        expect(copy.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
        expect(copy.prepare('SELECT text FROM t_script_block').get()).toEqual({
          text: 'scene character asset 原文',
        });
        expect(copy.prepare('SELECT snapshot,checksum FROM t_script_version').get()).toEqual({
          snapshot:
            '{"documentId":"document","sceneId":"scene","projectId":"11111111-1111-4111-8111-111111111111"}',
          checksum: 'snapshot-hash',
        });
        expect(readFileSync(join(result.projectRoot, 'assets/image.png'), 'utf-8')).toBe(
          'original asset payload',
        );
        expect(
          db.prepare("SELECT story_id FROM t_script_document WHERE id='document'").get(),
        ).toEqual({ story_id: 'story' });
        expect(copy.prepare('SELECT id FROM t_script_document').get()).not.toEqual({
          id: 'document',
        });
      } finally {
        target.dispose();
      }
    },
  );
});
