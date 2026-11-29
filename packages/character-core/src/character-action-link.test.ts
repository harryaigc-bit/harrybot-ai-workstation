/**
 * M14 C-1 角色库 动作联动 — snapshots of used actions, validation, copy and cascade.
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

describe('character action links (M14 C-1)', () => {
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
    const collection = service.createCollection({ projectId, name: '短剧台' });
    const created = service.createCharacter({
      projectId,
      collectionId: collection.id,
      name: '林见月',
    });
    characterId = created.character.id;
    stateId = created.defaultState.id;
  });

  afterEach(() => db.close());

  const walk = { actionId: 'a-walk', name: '拖行李行走', category: '行走', bodyRegion: '全身' };

  it('a historical state has no links', () => {
    expect(service.getState(projectId, stateId).actionLinks).toBeNull();
  });

  it('adds a link with its snapshot, keeps the first snapshot on a repeat, and removes by id', () => {
    service.updateState(projectId, stateId, { actionLinks: { add: [walk] } });
    service.updateState(projectId, stateId, {
      actionLinks: { add: [{ ...walk, name: '改过名的动作' }] },
    });
    const links = service.getState(projectId, stateId).actionLinks ?? [];
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({
      actionId: 'a-walk',
      name: '拖行李行走',
      category: '行走',
      bodyRegion: '全身',
      promptDescription: null,
    });
    service.updateState(projectId, stateId, { actionLinks: { remove: [links[0]?.id ?? ''] } });
    expect(service.getState(projectId, stateId).actionLinks).toBeNull();
  });

  it('refuses malformed patches with a Chinese message and writes nothing', () => {
    expect(() =>
      service.updateState(projectId, stateId, {
        ageLabel: '99',
        actionLinks: { add: [{ actionId: '', name: 'x' }] },
      }),
    ).toThrow('动作联动不符合要求：缺少动作编号');
    expect(() =>
      service.updateState(projectId, stateId, {
        actionLinks: { add: [{ actionId: 'a', name: '名'.repeat(201) }] },
      }),
    ).toThrow('动作名称最多 200 个字符');
    expect(() =>
      service.updateState(projectId, stateId, { actionLinks: { drop: [] } as never }),
    ).toThrow('包含不支持的字段');
    expect(service.getState(projectId, stateId).ageLabel).toBeNull();
    expect(service.getState(projectId, stateId).actionLinks).toBeNull();
  });

  it('a link can only be removed from its own state', () => {
    service.updateState(projectId, stateId, { actionLinks: { add: [walk] } });
    const otherState = service.createState({ projectId, characterId, name: '成年' });
    const linkId = service.getState(projectId, stateId).actionLinks?.[0]?.id ?? '';
    service.updateState(projectId, otherState.id, { actionLinks: { remove: [linkId] } });
    expect(service.getState(projectId, stateId).actionLinks).toHaveLength(1);
  });

  it('a copied state and a copied character carry their own independent links', () => {
    service.updateState(projectId, stateId, { actionLinks: { add: [walk] } });
    const copyState = service.copyState(projectId, stateId, '少年');
    expect(copyState.actionLinks?.map((link) => link.actionId)).toEqual(['a-walk']);
    expect(copyState.actionLinks?.[0]?.id).not.toBe(
      service.getState(projectId, stateId).actionLinks?.[0]?.id,
    );

    const copy = service.copyCharacter(projectId, characterId, undefined, '林见月 副本');
    const copiedDefault = copy.states.find((state) => state.id === copy.defaultStateId);
    expect(copiedDefault?.actionLinks?.map((link) => link.actionId)).toEqual(['a-walk']);
  });

  it('deleting a state removes its links', () => {
    const extra = service.createState({ projectId, characterId, name: '成年' });
    service.updateState(projectId, extra.id, { actionLinks: { add: [walk] } });
    db.exec('PRAGMA foreign_keys = ON');
    service.deleteState(projectId, extra.id);
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_char_action_link').get()).toEqual({ n: 0 });
  });
});
