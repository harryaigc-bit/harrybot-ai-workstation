/**
 * M14 C-2 — 电影台 and 短剧台 collections are logically independent.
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

describe('character platform independence (M14 C-2)', () => {
  let db: BetterSqlite3Database;
  let service: CharacterService;
  const projectId = 'proj-test-1';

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
  });

  afterEach(() => db.close());

  it('a collection created under a platform reports that platform', () => {
    const movie = service.createCollection({ projectId, name: '电影合集', platform: 'MOVIE' });
    const drama = service.createCollection({
      projectId,
      name: '短剧合集',
      platform: 'SHORT_DRAMA',
    });
    expect(movie.platform).toBe('MOVIE');
    expect(drama.platform).toBe('SHORT_DRAMA');
    const listed = Object.fromEntries(
      service.listCollections(projectId).map((c) => [c.name, c.platform]),
    );
    expect(listed).toEqual({ 电影合集: 'MOVIE', 短剧合集: 'SHORT_DRAMA' });
  });

  it('a historical collection (no platform row) follows the project type without writing anything', () => {
    const legacy = service.createCollection({ projectId, name: '旧合集' });
    expect(service.getCollection(projectId, legacy.id).platform).toBe('MOVIE');
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_char_collection_scope').get()).toEqual({ n: 0 });
  });

  it('refuses to move a character between platforms and keeps it where it was', () => {
    const movie = service.createCollection({ projectId, name: '电影合集', platform: 'MOVIE' });
    const drama = service.createCollection({
      projectId,
      name: '短剧合集',
      platform: 'SHORT_DRAMA',
    });
    const { character } = service.createCharacter({
      projectId,
      collectionId: movie.id,
      name: '林见月',
    });
    expect(() => service.moveCharacter(projectId, character.id, drama.id)).toThrow(
      '电影台与短剧台的角色互相独立',
    );
    expect(service.getCharacter(projectId, character.id).collectionId).toBe(movie.id);
  });

  it('refuses to copy a character into the other platform but copies within one platform', () => {
    const movie = service.createCollection({ projectId, name: '电影合集', platform: 'MOVIE' });
    const movie2 = service.createCollection({ projectId, name: '电影合集二', platform: 'MOVIE' });
    const drama = service.createCollection({
      projectId,
      name: '短剧合集',
      platform: 'SHORT_DRAMA',
    });
    const { character } = service.createCharacter({
      projectId,
      collectionId: movie.id,
      name: '林见月',
    });
    expect(() => service.copyCharacter(projectId, character.id, drama.id, '副本')).toThrow(
      '电影台与短剧台的角色互相独立',
    );
    const copy = service.copyCharacter(projectId, character.id, movie2.id, '副本');
    expect(copy.character.collectionId).toBe(movie2.id);
  });
});
