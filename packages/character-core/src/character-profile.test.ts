/**
 * M14 C-1 extended character profile — persistence, validation, copy compatibility, legacy states.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createTestDatabase,
  initSqlJsOnce,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import {
  createCharacterTables,
  createProjectTable,
  insertTestProject,
} from './test-helpers/character-schema';
import { CharacterService } from './character-service';
import { PROFILE_FIELD_DEFINITIONS, PROFILE_FIELD_KEYS } from './character-profile-fields';

describe('extended character profile (M14 C-1)', () => {
  let db: BetterSqlite3Database;
  let service: CharacterService;
  const projectId = 'proj-test-1';
  let characterId = '';
  let stateId = '';

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    createProjectTable(db);
    createCharacterTables(db);
    insertTestProject(db, projectId);
    db.exec('PRAGMA foreign_keys = OFF');
    service = new CharacterService(db as never);
    const collection = service.createCollection({ projectId, name: '短剧台', sortOrder: 0 });
    const created = service.createCharacter({
      projectId,
      collectionId: collection.id,
      name: '林见月',
    });
    characterId = created.character.id;
    stateId = created.defaultState.id;
  });

  afterEach(() => db.close());

  it('defines exactly the 25 approved extended fields, each with a Chinese label and a limit', () => {
    expect(PROFILE_FIELD_KEYS).toHaveLength(25);
    expect(PROFILE_FIELD_DEFINITIONS.map((d) => d.label)).toEqual([
      '性别',
      '身份',
      '身高',
      '体型',
      '肤色',
      '发型',
      '发色',
      '面部',
      '五官',
      '身体特征',
      '上衣',
      '裤 / 裙',
      '鞋',
      '饰品',
      '道具',
      '优点',
      '缺点',
      '恐惧',
      '欲望',
      '动机',
      '语速',
      '口头禅',
      '音色',
      '情绪动作',
      '标志性动作',
    ]);
  });

  it('a historical state has no extended fields and nothing is invented', () => {
    expect(service.getState(projectId, stateId).profileFields).toBeNull();
    expect(service.getEffectiveProfile(projectId, characterId).profileFields).toBeNull();
  });

  it('stores, reads back and updates fields; unsent keys keep their value, null and blank clear', () => {
    service.updateState(projectId, stateId, {
      profileFields: { gender: '女', height: '168 cm', hairColor: ' 深棕 ' },
    });
    expect(service.getState(projectId, stateId).profileFields).toEqual({
      gender: '女',
      height: '168 cm',
      hairColor: '深棕',
    });

    service.updateState(projectId, stateId, { profileFields: { height: '170 cm', gender: null } });
    expect(service.getState(projectId, stateId).profileFields).toEqual({
      height: '170 cm',
      hairColor: '深棕',
    });

    service.updateState(projectId, stateId, { profileFields: { height: '   ' } });
    expect(service.getEffectiveProfile(projectId, characterId).profileFields).toEqual({
      hairColor: '深棕',
    });
  });

  it('removes the row when every field is cleared', () => {
    service.updateState(projectId, stateId, { profileFields: { gender: '女' } });
    service.updateState(projectId, stateId, { profileFields: { gender: null } });
    expect(service.getState(projectId, stateId).profileFields).toBeNull();
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_char_profile').get()).toEqual({ n: 0 });
  });

  it('updates the profile together with the existing columns in one call', () => {
    service.updateState(projectId, stateId, {
      ageLabel: '32',
      coreBiographyOverride: '调查记者',
      profileFields: { identity: '记者' },
    });
    const state = service.getState(projectId, stateId);
    expect([state.ageLabel, state.coreBiographyOverride, state.profileFields]).toEqual([
      '32',
      '调查记者',
      { identity: '记者' },
    ]);
  });

  it('refuses unknown keys, non-text values and over-long values with a Chinese message and writes nothing', () => {
    expect(() =>
      service.updateState(projectId, stateId, { ageLabel: '99', profileFields: { nickname: 'x' } }),
    ).toThrow('角色资料不符合要求：包含不支持的字段');
    expect(() =>
      service.updateState(projectId, stateId, { profileFields: { gender: 5 as never } }),
    ).toThrow('「性别」必须是文字');
    expect(() =>
      service.updateState(projectId, stateId, { profileFields: { gender: 'x'.repeat(101) } }),
    ).toThrow('「性别」最多 100 个字符');
    expect(() =>
      service.updateState(projectId, stateId, { profileFields: { face: '面'.repeat(501) } }),
    ).toThrow('「面部」最多 500 个字符');
    expect(() => service.updateState(projectId, stateId, { profileFields: [] as never })).toThrow(
      '扩展资料必须是对象',
    );
    const state = service.getState(projectId, stateId);
    expect(state.ageLabel).toBeNull();
    expect(state.profileFields).toBeNull();
  });

  it('counts characters, not bytes, against a limit', () => {
    service.updateState(projectId, stateId, { profileFields: { gender: '女'.repeat(100) } });
    expect(service.getState(projectId, stateId).profileFields?.['gender']).toHaveLength(100);
  });

  it('a copied state and a copied character carry their own independent profile', () => {
    service.updateState(projectId, stateId, { profileFields: { gender: '女', fears: '被水淹没' } });
    const copyState = service.copyState(projectId, stateId, '少年');
    expect(copyState.profileFields).toEqual({ gender: '女', fears: '被水淹没' });
    service.updateState(projectId, copyState.id, { profileFields: { fears: null } });
    expect(service.getState(projectId, stateId).profileFields?.['fears']).toBe('被水淹没');

    const copy = service.copyCharacter(projectId, characterId, undefined, '林见月 副本');
    const copiedState = copy.states.find(
      (s) => s.name === service.getState(projectId, stateId).name,
    );
    expect(copiedState?.profileFields).toEqual({ gender: '女', fears: '被水淹没' });
    expect(copiedState?.id).not.toBe(stateId);
    service.updateState(projectId, copy.defaultStateId, { profileFields: { gender: '男' } });
    expect(service.getState(projectId, stateId).profileFields?.['gender']).toBe('女');
  });

  it('deleting a state removes its profile with it', () => {
    const extra = service.createState({ projectId, characterId, name: '成年' });
    service.updateState(projectId, extra.id, { profileFields: { gender: '女' } });
    db.exec('PRAGMA foreign_keys = ON');
    service.deleteState(projectId, extra.id);
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_char_profile').get()).toEqual({ n: 0 });
  });

  it('a state can only be updated inside its own project (ownership)', () => {
    expect(() =>
      service.updateState('another-project', stateId, { profileFields: { gender: '女' } }),
    ).toThrow();
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_char_profile').get()).toEqual({ n: 0 });
  });
});
