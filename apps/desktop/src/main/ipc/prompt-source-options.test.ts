import { expect, it, vi } from 'vitest';
import { StoryService } from '@hairuibo/story-engine';
import { usePromptFactFixture } from '../../../../../packages/prompt-engine/src/testing/fact-fixture';
import { readPromptSourceOptions } from './prompt-source-options';
const active = vi.hoisted<{
  current: { projectId: string; sessionId: string; readOnly: boolean } | null;
  db: unknown;
  library: Record<string, { id: string; label: string }[]>;
}>(() => ({
  current: null,
  db: null,
  library: {},
}));
vi.mock('./project-session-access', () => ({
  getSharedProjectSession: () => ({
    getCurrentContext: () => active.current,
    getDb: () => active.db,
  }),
  // the app database: one canned answer per library table
  getGlobalDatabase: async () => ({
    prepare: (sql: string) => ({
      all: () =>
        Object.entries(active.library).find(([table]) => sql.includes(`FROM ${table}`))?.[1] ?? [],
    }),
  }),
}));
const fixture = usePromptFactFixture();
it('returns actual bounded selected Project names/IDs without paths or replacement facts', async () => {
  active.current = { projectId: fixture.projectId, sessionId: 'session-options', readOnly: true };
  active.db = fixture.projectDb;
  const request = {
    projectId: fixture.projectId,
    sessionId: 'session-options',
    revision: 0,
    requestId: fixture.projectId,
    storyId: fixture.selection.storyId,
  };
  const result = await readPromptSourceOptions(request);
  expect(result.characters.some((item) => item.id === fixture.character.id)).toBe(true);
  expect(result.characters.some((item) => item.id === fixture.foreignCharacter.id)).toBe(false);
  expect(result.scripts.some((item) => item.id === fixture.script.document.id)).toBe(true);
  expect(result.scenes.some((item) => item.id === fixture.scene.id)).toBe(true);
  expect(result.limit).toBe(100);
  expect(JSON.stringify(result)).not.toMatch(
    /projectRoot|storagePath|projectDbPath|apiKey|sourceFingerprint/,
  );
  active.current = null;
  await expect(readPromptSourceOptions(request)).rejects.toThrow();
});

it('offers the user’s own expressions, action sequences, dialogue cases and idioms for @ references', async () => {
  active.current = { projectId: fixture.projectId, sessionId: 'session-options', readOnly: false };
  active.db = fixture.projectDb;
  active.library = {
    t_expression: [{ id: 'e-1', label: '克制的笑' }],
    't_action_sequence s': [{ id: 's-1', label: '转身离开' }],
    t_dialogue_case: [{ id: 'd-1', label: '雨夜告别' }],
    t_database_entry: [{ id: 'i-1', label: '躺平' }],
  };
  const result = await readPromptSourceOptions({
    projectId: fixture.projectId,
    sessionId: 'session-options',
    revision: 0,
    requestId: fixture.projectId,
  });
  expect(result.expressions).toEqual([{ id: 'e-1', label: '克制的笑' }]);
  expect(result.actionSequences).toEqual([{ id: 's-1', label: '转身离开' }]);
  expect(result.dialogueCases).toEqual([{ id: 'd-1', label: '雨夜告别' }]);
  expect(result.idioms).toEqual([{ id: 'i-1', label: '躺平' }]);
  active.current = null;
  active.library = {};
});

it('indexes work library scenes, props, and costumes filtered by project and story', async () => {
  active.current = {
    projectId: fixture.projectId,
    sessionId: 'session-work-entries',
    readOnly: true,
  };
  active.db = fixture.projectDb;
  fixture.projectDb
    .prepare(
      `INSERT INTO t_work_entry (id, project_id, work_id, library_key, category_path, name, description, fields_json, tags_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      'we-scene-1',
      fixture.projectId,
      fixture.selection.storyId,
      'SCENE',
      '/场景',
      '雨夜街头',
      '',
      '{}',
      '[]',
      '2026-01-01',
      '2026-01-03',
    );
  fixture.projectDb
    .prepare(
      `INSERT INTO t_work_entry (id, project_id, work_id, library_key, category_path, name, description, fields_json, tags_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      'we-prop-1',
      fixture.projectId,
      fixture.selection.storyId,
      'PROP',
      '/道具',
      '青铜古剑',
      '',
      '{}',
      '[]',
      '2026-01-01',
      '2026-01-02',
    );
  fixture.projectDb
    .prepare(
      `INSERT INTO t_work_entry (id, project_id, work_id, library_key, category_path, name, description, fields_json, tags_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      'we-costume-1',
      fixture.projectId,
      fixture.selection.storyId,
      'COSTUME',
      '/服装',
      '黑色风衣',
      '',
      '{}',
      '[]',
      '2026-01-01',
      '2026-01-01',
    );
  const otherStory = new StoryService(fixture.projectDb).createStory({
    projectId: fixture.projectId,
    title: '另一部作品',
  });
  fixture.projectDb
    .prepare(
      `INSERT INTO t_work_entry (id, project_id, work_id, library_key, category_path, name, description, fields_json, tags_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      'we-other-story',
      fixture.projectId,
      otherStory.id,
      'PROP',
      '/道具',
      '他作道具',
      '',
      '{}',
      '[]',
      '2026-01-01',
      '2026-01-04',
    );

  const result = await readPromptSourceOptions({
    projectId: fixture.projectId,
    sessionId: 'session-work-entries',
    revision: 0,
    requestId: fixture.projectId,
    storyId: fixture.selection.storyId,
  });
  expect(result.workEntries).toEqual([
    { id: 'we-scene-1', label: '雨夜街头', libraryKey: 'SCENE' },
    { id: 'we-prop-1', label: '青铜古剑', libraryKey: 'PROP' },
    { id: 'we-costume-1', label: '黑色风衣', libraryKey: 'COSTUME' },
  ]);
  active.current = null;
});
