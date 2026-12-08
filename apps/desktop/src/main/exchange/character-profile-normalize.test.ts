// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { CharacterService } from '@hairuibo/character-core';
import {
  DATABASE_SCOPES,
  DatabaseClient,
  MigrationRunner,
  getMigrationsForScope,
} from '@hairuibo/database';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import { ProjectManifestService, ProjectRepository } from '@hairuibo/project-core';
import {
  CHARACTER_PROFILE_FIELDS,
  creativeMcpPatchesSchema,
} from '@hairuibo/shared-types';
import { afterEach, describe, expect, it } from 'vitest';
import { zodToJsonSchema } from 'zod-to-json-schema';
import {
  creativeProfileFieldsSchema,
  validateCreativeCharacterProfile,
} from '../agent/creative-character-profile';
import { backfillCharacterBaseFields } from '../ipc/character-base-backfill';
import { applyExchangePatches } from './apply-patches';
import { normalizeCharacterProfileFields } from './character-profile-normalize';
import { readSopEvidence } from './sop-evidence';

const cleanups: (() => void)[] = [];

afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
});

function createCharacterProjectFixture() {
  const base = resolve('../../.tmp/m09/char-profile-normalize-tests');
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, 'case-'));
  const client = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: root });
  client.connect();
  const db = client.getDb();
  const migrated = new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT));
  expect(migrated.errors).toEqual([]);
  const projects = new ProjectRepository(db);
  const project = projects.create({ name: 'Character Profile Normalize Test', type: 'MOVIE', storagePath: root });
  const manifests = new ProjectManifestService();
  manifests.writeManifest(root, manifests.createManifestFromProject(project));
  cleanups.push(() => {
    client.disconnect();
    if (root.startsWith(base + sep)) rmSync(root, { recursive: true, force: true });
  });

  const works = new WorkLinkService(db);
  const created = works.createWithCategory(project.id, '钟表谜案', 'MOVIE');
  return { db, projectId: project.id, storyId: created.storyId, projectRoot: root };
}

describe('character basic profile smart routing, atomic normalization, backfill guard & SOP check', () => {
  it('routes misplaced top-level, nested appearance/clothing/personalityDetail, synonyms, and personality object cleanly in schema', () => {
    const overLongPace = `${'语速偏慢但重音清楚，关键转折前常停顿半拍。'.repeat(6)}末尾多出若干冗余字符`;
    const parsed = creativeMcpPatchesSchema.parse({
      characterPatches: [
        {
          op: 'upsert',
          characterId: null,
          stage: 'formal_archive',
          name: '顾临',
          roleLabel: '男主',
          profileTier: 'CORE',
          appearance: {
            height: '182cm',
            physique: '体态修长挺拔',
            complexion: '冷白偏苍',
            hairStyle: '乌黑短碎发',
            hairColor: '乌黑',
            face: '下颌线锋利冷峻',
            facialFeatures: '单眼皮狭长，鼻梁高挺',
            bodyTraits: '左锁骨旧疤',
          },
          clothing: {
            topWear: '深灰毛呢大衣',
            bottomWear: '黑色西装长裤',
          },
          personality: {
            core: '冷静克制，外冷内热',
            strengths: '洞察力极强',
            flaws: '过度防备他人',
            fears: '失去唯一证据',
            desires: '揭开十年前真相',
            motivation: '追查旧案到底',
          },
          profileFields: {
            speechPace: overLongPace,
            age: '33岁',
            speechStyle: '言简意赅，很少废话',
          },
        },
      ],
    });

    const patch = parsed.characterPatches![0]!;
    expect(patch.personality).toBe('冷静克制，外冷内热');
    expect(patch.age).toBe('33岁');
    expect(patch.speechStyle).toBe('言简意赅，很少废话');
    expect(patch.profileFields).toMatchObject({
      height: '182cm',
      bodyType: '体态修长挺拔',
      skinTone: '冷白偏苍',
      hairStyle: '乌黑短碎发',
      hairColor: '乌黑',
      face: '下颌线锋利冷峻',
      features: '单眼皮狭长，鼻梁高挺',
      bodyTraits: '左锁骨旧疤',
      topWear: '深灰毛呢大衣',
      bottomWear: '黑色西装长裤',
      strengths: '洞察力极强',
      weaknesses: '过度防备他人',
      fears: '失去唯一证据',
      desires: '揭开十年前真相',
      motives: '追查旧案到底',
    });
    expect(Array.from(patch.profileFields!.speechPace!).length).toBeLessThanOrEqual(100);
  });

  it('exposes exact per-field maxLength and Chinese atomic descriptions in exported MCP JSON Schema', () => {
    const jsonSchema = zodToJsonSchema(creativeMcpPatchesSchema, {
      $refStrategy: 'none',
      strictUnions: true,
      pipeStrategy: 'input',
    }) as Record<string, unknown>;
    const charItems = (jsonSchema as any).properties.characterPatches.anyOf[0].items;
    const props = charItems.properties.profileFields.properties;
    for (const def of CHARACTER_PROFILE_FIELDS) {
      expect(props[def.key].maxLength).toBe(def.maxLength);
      expect(props[def.key].description).toContain('最多');
      expect(creativeProfileFieldsSchema.properties[def.key]!.description).toBe(def.label);
    }
  });

  it('atomically splits height/hairColor/features, strips demographic prefix & transient tails, without overwriting existing fields', () => {
    const split = normalizeCharacterProfileFields(
      {
        bodyType: '身高182cm，体态修长挺拔，肩线克制内敛',
        hairStyle: '乌黑略长的碎发，发梢带少许夜雾潮气',
        face: '33岁东亚男性，骨相冷峻深邃，单眼皮狭长锐利，鼻梁高挺，薄唇微抿，神情疏离清醒，初醒无皮肉外伤',
        bodyTraits: '左锁骨陈旧疤痕，右臂新伤渗血',
      },
      { isDefaultState: true },
    );

    expect(split['height']).toBe('182cm');
    expect(split['bodyType']).toBe('体态修长挺拔，肩线克制内敛');
    expect(split['hairColor']).toBe('乌黑');
    expect(split['hairStyle']).toBe('乌黑略长的碎发');
    expect(split['features']).toBe('单眼皮狭长锐利，鼻梁高挺，薄唇微抿');
    expect(split['face']).toBe('骨相冷峻深邃，神情疏离清醒');
    expect(split['bodyTraits']).toBe('左锁骨陈旧疤痕');

    const preserved = normalizeCharacterProfileFields(
      {
        height: '185cm',
        bodyType: '身高182cm，健硕',
        hairColor: '深棕',
        hairStyle: '乌黑短发',
        features: '桃花眼与浅笑涡',
        face: '圆润温和，浓眉大眼',
      },
      { isDefaultState: true },
    );
    expect(preserved['height']).toBe('185cm');
    expect(preserved['hairColor']).toBe('深棕');
    expect(preserved['features']).toBe('桃花眼与浅笑涡');
  });

  it('prevents look clothing and transient states from polluting default state during backfill and cleans up legacy mixed rows idempotently', () => {
    const { db, projectId, storyId } = createCharacterProjectFixture();
    const service = new CharacterService(db);
    const col = service.listCollections(projectId)[0] ?? service.createCollection({ projectId, name: '主合集', platform: 'MOVIE' });
    db.prepare('UPDATE t_work_link SET collection_id = ? WHERE project_id = ? AND story_id = ?').run(col.id, projectId, storyId);

    const created = service.createCharacter({ projectId, collectionId: col.id, name: '陈屿' });
    service.updateState(projectId, created.defaultState.id, {
      profileFields: {
        bodyType: '身高178cm，消瘦沉稳',
        hairStyle: '银白齐肩碎发，发梢沾满雨水',
        face: '38岁男性，轮廓削瘦，眉眼压低、鼻梁微弯，夜雾潮气，初醒无皮肉外伤',
      },
    });
    const look = service.createState({ projectId, characterId: created.character.id, name: '暴雨夜追逐造型' });
    service.updateState(projectId, look.id, {
      profileFields: {
        skinTone: '苍白略带冷青',
        bodyTraits: '右眉骨新伤血污未擦净',
        topWear: '湿透黑色冲锋衣',
        bottomWear: '带泥点深灰工装裤',
        props: '染血手电筒',
      },
    });

    backfillCharacterBaseFields(db, projectId, created.character.id);
    const afterFirst = service.getState(projectId, created.defaultState.id).profileFields!;
    expect(afterFirst['height']).toBe('178cm');
    expect(afterFirst['bodyType']).toBe('消瘦沉稳');
    expect(afterFirst['hairColor']).toBe('银白');
    expect(afterFirst['hairStyle']).toBe('银白齐肩碎发');
    expect(afterFirst['features']).toBe('眉眼压低、鼻梁微弯');
    expect(afterFirst['face']).toBe('轮廓削瘦');
    expect(afterFirst['skinTone']).toBe('苍白略带冷青');
    expect(afterFirst['bodyTraits']).toBeUndefined();
    expect(afterFirst['topWear']).toBeUndefined();
    expect(afterFirst['bottomWear']).toBeUndefined();
    expect(afterFirst['props']).toBeUndefined();

    // Idempotent second call leaves all fields unchanged
    backfillCharacterBaseFields(db, projectId, created.character.id);
    expect(service.getState(projectId, created.defaultState.id).profileFields).toEqual(afterFirst);
  });

  it('normalizes updateCharacterState misplaced fields and flags missing CORE appearance 8 + personality 5 in SOP evidence', () => {
    const { db, projectId, storyId, projectRoot } = createCharacterProjectFixture();
    const project = {
      db,
      projectId,
      projectRoot,
      sessionId: randomUUID(),
      readOnly: false,
      check: () => {},
    };
    const stateParams: Record<string, unknown> = {
      stateId: 'st-1',
      appearance: { height: '170cm', bodyType: '纤细' },
      facialFeatures: '杏眼含水',
      personality: {
        core: '敏锐勇敢',
        strengths: '行动力极强',
        flaws: '有时急躁',
      },
      profileFields: {
        complexion: '暖象牙白',
        ageLabel: '24岁',
      },
    };
    validateCreativeCharacterProfile('updateCharacterState', stateParams, project);
    expect(stateParams['corePersonalityOverride']).toBe('敏锐勇敢');
    expect(stateParams['ageLabel']).toBe('24岁');
    expect(stateParams['profileFields']).toEqual({
      height: '170cm',
      bodyType: '纤细',
      features: '杏眼含水',
      skinTone: '暖象牙白',
      strengths: '行动力极强',
      weaknesses: '有时急躁',
    });

    const works = new WorkLinkService(db);
    const colId = works.get(projectId, storyId).collectionId!;
    const { character } = new CharacterService(db).createCharacter({
      projectId,
      collectionId: colId,
      name: '林夏',
      roleLabel: '女主',
    });
    expect(character.id).toBeTruthy();

    applyExchangePatches(db, projectId, storyId, {
      characterPatches: [
        {
          op: 'upsert',
          characterId: character.id,
          stage: 'formal_archive',
          name: '林夏',
          roleLabel: '女主',
          profileTier: 'CORE',
          gender: '女',
          age: '26岁',
          identity: '文物修复师',
          personality: '沉静专注',
          profileFields: {
            face: '鹅蛋脸，气质温润安静',
            bodyType: '身高166cm，清瘦柔和',
            hairStyle: '栗棕色低挽长发',
          },
        },
      ],
    });

    const evidence = readSopEvidence(db, projectId, storyId);
    expect(evidence.missingSlotsToFill).toContain('characterPatches·林夏·profileFields.features');
    expect(evidence.missingSlotsToFill).toContain('characterPatches·林夏·profileFields.strengths');
    expect(evidence.missingSlotsToFill).toContain('characterPatches·林夏·profileFields.motives');
    expect(evidence.missingSlotsToFill).not.toContain('characterPatches·林夏·profileFields.height');
    expect(evidence.missingSlotsToFill).not.toContain('characterPatches·林夏·profileFields.hairColor');
  });
});
