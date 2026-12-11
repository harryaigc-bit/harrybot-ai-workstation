import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AssetReferenceService, AssetRepository, AssetVersionRepository } from '@hairuibo/asset-core';
import { CharacterService } from '@hairuibo/character-core';
import {
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
} from '@hairuibo/database';
import { WorkEntryService, WorkLinkService } from '@hairuibo/portfolio-production';
import { ProjectRepository } from '@hairuibo/project-core';
import { StoryCastService, WritingWorldService } from '@hairuibo/story-engine';
import { decodeWorldSection, WORLD_BIBLE_PREFIX, WORLD_SECTIONS } from '../../shared/world-bible';
import { buildWorkspaceDraft, initialPromptWorkspace } from './prompt-context-builder';
import { createPromptFactReaders } from './prompt-fact-readers';
import { SeriesBibleService, formatSeriesPartTitle } from './series-bible-service';

describe('SeriesBibleService materialization & compatibility', () => {
  let root: string;
  let db: Database.Database;
  let projectId: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'series-bible-svc-'));
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    expect(
      new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT)).errors,
    ).toEqual([]);
    const project = new ProjectRepository(db).create({
      name: '系列统筹测试工程',
      type: 'MOVIE',
      storagePath: root,
    });
    projectId = project.id;
  });

  afterEach(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });

  it('preserves compact zero-padded titles, avoids forced rename on blank subtitle, syncs 7-section world bible & cross-part cast idempotently', async () => {
    const works = new WorkLinkService(db);
    const chars = new CharacterService(db);
    const part1 = works.createWithCategory(projectId, '白渊契：第01部·初契', 'MOVIE');

    const srcCollection = chars.createCollection({
      projectId,
      name: '源角色库',
      platform: 'MOVIE',
    });
    const hero = chars.createCharacter({
      projectId,
      collectionId: srcCollection.id,
      name: '林渊',
      roleLabel: '主角',
    });
    chars.createState({ projectId, characterId: hero.character.id, name: '青年·风衣' });
    const sourceLook = chars.createState({ projectId, characterId: hero.character.id, name: '潜行·夜装' });
    const roles = ['TURNAROUND', 'FACE_CLOSEUP', 'PORTRAIT', 'SIDE_VIEW', 'BACK_VIEW'];
    const lookRefs = new AssetReferenceService(db);
    const assetRepo = new AssetRepository(db);
    const assetVersions = new AssetVersionRepository(db);
    for (const [index, role] of roles.entries()) {
      const content = {
        mimeType: 'image/png', storagePath: `assets/look-${index}.png`, sizeBytes: 16,
        hashSha256: String(index + 1).repeat(64),
      };
      const asset = assetRepo.create({ ...content, projectId, type: 'IMAGE', name: role });
      const version = assetVersions.create({ ...content, assetId: asset.id, versionNumber: 1, createdByOperation: 'IMPORT' });
      assetRepo.update(asset.id, { currentVersionId: version.id });
      lookRefs.attach(projectId, asset.id, 'CHARACTER', 'CHARACTER_STATE', sourceLook.id, role);
    }

    const svc = new SeriesBibleService(db);
    svc.save({
      projectId,
      platform: 'MOVIE',
      seriesName: '白渊契',
      targetPartsCount: 2,
      genre: '奇幻悬疑',
      tone: '冷峻克制',
      sharedWorld: {
        'time-place': {
          era: '新历304年秋',
          scope: '北境孤城白渊港',
          history: '十年前潮汐断裂带灾难后港城孤立',
        },
        order: {
          power: '守夜议会掌控港口通行印章',
          limits: '严禁未报备私造钟表核心',
        },
      },
      castMatrix: [
        {
          characterKey: hero.character.id,
          characterName: '林渊',
          roleLabel: '第一主角',
          partBindings: [
            { ordinal: 1, lookName: '青年·风衣' },
            { ordinal: 2, lookName: '潜行·夜装' },
          ],
        },
      ],
      partsPlan: [
        {
          ordinal: 1,
          subtitle: '',
          targetMinutes: 120,
          targetEpisodes: null,
          synopsis: '第1部梗概',
          hookNote: '',
          boundStoryId: part1.storyId,
        },
        {
          ordinal: 2,
          subtitle: '风起',
          targetMinutes: 120,
          targetEpisodes: null,
          synopsis: '第2部风起梗概',
          hookNote: '',
          boundStoryId: null,
        },
      ],
    });

    const materialized = await svc.materializeParts({
      projectId,
      platform: 'MOVIE',
      seriesName: '白渊契',
    });

    expect(materialized.createdStoryIds).toHaveLength(1);
    const part2Id = materialized.createdStoryIds[0]!;
    const part1After = works.get(projectId, part1.storyId);
    const part2After = works.get(projectId, part2Id);

    // Part 1 already has custom subtitle "初契" and plan subtitle was blank -> never forcibly renamed
    expect(part1After.title).toBe('白渊契：第01部·初契');
    // Part 2 inherits the existing series compact zero-padded style
    expect(part2After.title).toBe('白渊契：第02部·风起');
    expect(formatSeriesPartTitle('白渊契', 3, '', { compact: true, padDigits: 2 })).toBe(
      '白渊契：第03部·待定篇',
    );

    // World Bible 7-section entries synced to both parts cleanly
    const worldSvc = new WritingWorldService(db);
    const p2World = worldSvc.list(projectId, part2Id, { kind: 'SETTING' });
    const timeSection = WORLD_SECTIONS.find((s) => s.id === 'time-place')!;
    const p2TimeEntry = p2World.find((e) => e.subtype === `${WORLD_BIBLE_PREFIX}time-place`);
    expect(p2TimeEntry).toBeDefined();
    expect(decodeWorldSection(p2TimeEntry!.body, timeSection).fields['era']).toBe('新历304年秋');

    // Modify Part 2 world entry locally and re-run materializeParts: local edits must NOT be overwritten
    worldSvc.update(projectId, p2TimeEntry!.id, {
      body: JSON.stringify({
        format: 'hairuibo.world-bible/v1',
        sectionId: 'time-place',
        fields: { era: '新历305年冬', scope: '白渊港内城', history: '本地微调历史' },
      }),
    });

    // Cross-part cast sync + look state creation into target work collection & t_cast_member
    const p2Chars = chars.listCharacters(projectId, {
      collectionId: part2After.collectionId!,
      archiveFilter: 'ACTIVE',
    });
    expect(p2Chars.map((c) => c.name)).toContain('林渊');
    const p2Hero = p2Chars.find((c) => c.name === '林渊')!;
    const p2States = chars.listStates(projectId, p2Hero.id);
    const copiedLook = p2States.find((st) => st.name === '潜行·夜装');
    expect(copiedLook).toBeDefined();
    expect(lookRefs.list(projectId, undefined, 'CHARACTER_STATE', copiedLook!.id).references.map(({ role }) => role).sort())
      .toEqual([...roles].sort());
    const castRows = new StoryCastService(db).list(projectId, part2Id);
    expect(castRows.find((m) => m.characterId === p2Hero.id)).toMatchObject({ positioning: null });

    // Re-run materializeParts is idempotent (no duplicate characters, preserves local world edits)
    await svc.materializeParts({
      projectId,
      platform: 'MOVIE',
      seriesName: '白渊契',
    });
    const p2CharsAfter = chars.listCharacters(projectId, {
      collectionId: part2After.collectionId!,
      archiveFilter: 'ACTIVE',
    });
    expect(p2CharsAfter.filter((c) => c.name === '林渊')).toHaveLength(1);
    const p2WorldAfter = worldSvc
      .list(projectId, part2Id, { kind: 'SETTING' })
      .find((e) => e.subtype === `${WORLD_BIBLE_PREFIX}time-place`);
    expect(decodeWorldSection(p2WorldAfter!.body, timeSection).fields['era']).toBe('新历305年冬');
  });

  it('resolves WorkEntry + direct IMAGE sharedAssetIds only when non-t2v and matched in text or explicitly selected', async () => {
    const works = new WorkLinkService(db);
    const part1 = works.createWithCategory(projectId, '白渊契：第01部·初契', 'MOVIE');

    const assets = new AssetRepository(db);
    const refs = new AssetReferenceService(db);
    const seedImg = (name: string): string => {
      const vid = randomUUID();
      const asset = assets.create({
        projectId,
        type: 'IMAGE',
        name,
        mimeType: 'image/png',
        storagePath: `assets/${vid}.png`,
        sizeBytes: 64,
        hashSha256: 'c'.repeat(64),
        lifecycleState: 'ACTIVE',
        healthState: 'HEALTHY',
      });
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO t_asset_version (
          id, asset_id, version_number, storage_path, hash_sha256, size_bytes, mime_type,
          width, height, duration_ms, created_by_operation, metadata_snapshot, created_at
        ) VALUES (?, ?, 1, ?, ?, 64, 'image/png', 1024, 1024, NULL, 'TEST', '{}', ?)`,
      ).run(vid, asset.id, `assets/${vid}.png`, 'c'.repeat(64), now);
      db.prepare('UPDATE t_asset SET current_version_id = ? WHERE id = ?').run(vid, asset.id);
      return asset.id;
    };

    const teaHouseImgId = seedImg('老茶室参考图.png');
    const clockTowerImgId = seedImg('钟楼.png');
    const workEntry = new WorkEntryService(db).create(projectId, part1.storyId, 'SCENE', {
      name: '老茶室',
    });
    refs.attach(projectId, teaHouseImgId, 'portfolio', 'WORK_ENTRY', workEntry.id, 'REFERENCE');

    const svc = new SeriesBibleService(db);
    const saved = svc.save({
      projectId,
      platform: 'MOVIE',
      seriesName: '白渊契',
      targetPartsCount: 1,
      sharedAssetIds: [workEntry.id, clockTowerImgId],
    }).record;

    const globalDb = new Database(':memory:');
    expect(
      new MigrationRunner().run(globalDb, getMigrationsForScope(DATABASE_SCOPES.GLOBAL)).errors,
    ).toEqual([]);
    try {
      const readers = createPromptFactReaders(db, globalDb);
      const baseState = await initialPromptWorkspace(projectId);
      const resolveSeriesSharedAssets = (
        projId: string,
        sharedIds: readonly string[],
      ) => {
        const out: Array<{ assetId: string; name: string; libraryKey?: string }> = [];
        for (const id of sharedIds) {
          if (id === workEntry.id) {
            out.push({ assetId: teaHouseImgId, name: '老茶室', libraryKey: 'SCENE' });
          } else if (id === clockTowerImgId) {
            out.push({ assetId: clockTowerImgId, name: '钟楼' });
          }
        }
        return projId === projectId ? out : [];
      };
      const deps = {
        readers,
        media: async () =>
          ({ kind: 'image', mimeType: 'image/png', data: 'AA==' }) as never,
        seriesBible: () => saved,
        resolveSeriesSharedAssets,
      };

      // t2v skips all series shared assets even when search text mentions 老茶室
      const t2vState = await buildWorkspaceDraft(
        baseState,
        {
          configuration: { ...baseState.configuration, generationMode: 't2v', creativeProfile: 'MOVIE' },
          selection: { characters: [], assets: [], storyId: part1.storyId },
          controls: {},
          assetSelections: [],
          materialPlacements: [],
          input: { kind: 'NATURAL_LANGUAGE', text: '老茶室门内夜谈' },
        },
        deps,
        () => undefined,
      );
      expect(t2vState.selection.assets).toEqual([]);

      // r2v merges matched WorkEntry asset (老茶室 -> teaHouseImgId), leaves unmatched (钟楼) out
      const r2vState = await buildWorkspaceDraft(
        baseState,
        {
          configuration: { ...baseState.configuration, generationMode: 'r2v', creativeProfile: 'MOVIE' },
          selection: { characters: [], assets: [], storyId: part1.storyId },
          controls: {},
          assetSelections: [],
          materialPlacements: [],
          input: { kind: 'NATURAL_LANGUAGE', text: '老茶室门内夜谈' },
        },
        deps,
        () => undefined,
      );
      expect(r2vState.selection.assets).toEqual([teaHouseImgId]);
    } finally {
      globalDb.close();
    }
  });
});
