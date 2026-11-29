import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createTestDatabase,
  initSqlJsOnce,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import { insertProjectRow, runProjectMigrations } from './test-helpers/migration-setup';
import { StoryCastService } from './story-cast-service';
import { StoryService } from './story-service';

const PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const NOW = '2026-11-27T12:00:00.000Z';

describe('StoryCastService bound collection sync', () => {
  let db: BetterSqlite3Database;
  let stories: StoryService;
  let cast: StoryCastService;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    runProjectMigrations(db);
    insertProjectRow(db, PROJECT_ID, '栖霞里测试项目');
    stories = new StoryService(db as any);
    cast = new StoryCastService(db as any);
  });

  it('backfills bound collection characters into t_cast_member when syncBoundCollection is true', () => {
    const linkedStory = stories.createStory({ projectId: PROJECT_ID, title: '栖霞里19号' });
    const unlinkedStory = stories.createStory({ projectId: PROJECT_ID, title: '未绑定作品' });

    const collId = '22222222-2222-4222-8222-222222222222';
    db.prepare(
      `INSERT INTO t_character_collection (id, project_id, name, sort_order, created_at, updated_at)
       VALUES (?, ?, '栖霞里19号', 0, ?, ?)`,
    ).run(collId, PROJECT_ID, NOW, NOW);
    db.prepare(
      `INSERT INTO t_work_link (id, project_id, story_id, category, collection_id, locked_at, created_at, updated_at)
       VALUES ('33333333-3333-4333-8333-333333333333', ?, ?, 'MOVIE', ?, ?, ?, ?)`,
    ).run(PROJECT_ID, linkedStory.id, collId, NOW, NOW, NOW);

    for (const [idx, [id, name, role]] of [
      ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '林见月', '主角'],
      ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', '顾长风', '主角'],
      ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', '街道办干事', '配角'],
    ].entries()) {
      db.prepare(
        `INSERT INTO t_character (id, project_id, collection_id, name, role_label, default_state_id, archive_status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`,
      ).run(id, PROJECT_ID, collId, name, role, `state-${idx}`, NOW, NOW);
    }

    // Without sync flag, existing cast is empty; with syncBoundCollection, all 3 sync cleanly.
    expect(cast.list(PROJECT_ID, linkedStory.id)).toHaveLength(0);
    const synced = cast.list(PROJECT_ID, linkedStory.id, { syncBoundCollection: true });
    expect(synced.map((m) => m.name)).toEqual(['林见月', '顾长风', '街道办干事']);

    // Subsequent normal list keeps all 3 persisted rows, while unlinked story remains untouched.
    expect(cast.list(PROJECT_ID, linkedStory.id)).toHaveLength(3);
    expect(cast.list(PROJECT_ID, unlinkedStory.id, { syncBoundCollection: true })).toHaveLength(0);

    // Creating/adding a 4th character to the bound collection mirrors it into t_cast_member.
    const extraId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
    db.prepare(
      `INSERT INTO t_character (id, project_id, collection_id, name, role_label, default_state_id, archive_status, created_at, updated_at)
       VALUES (?, ?, ?, '门房大爷', '配角', 'state-4', 'ACTIVE', ?, ?)`,
    ).run(extraId, PROJECT_ID, collId, NOW, NOW);
    expect(cast.syncCharacterToBoundWork(PROJECT_ID, collId, extraId)).toBe(true);
    expect(cast.syncCharacterToBoundWork(PROJECT_ID, collId, extraId)).toBe(false);
    expect(cast.list(PROJECT_ID, linkedStory.id).map((m) => m.name)).toContain('门房大爷');
  });
});
