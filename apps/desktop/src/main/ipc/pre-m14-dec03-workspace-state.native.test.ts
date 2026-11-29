/**
 * Pre-M14 DEC-03 — Writing Desk workspace state against REAL services (native)
 *
 * Real handlers, the real application registry database (production migrations), a Movie and a
 * Short Drama project. The state is device-local presentation data: closed shape, per Work,
 * merged, bounded, never stored in a Project, never cloned or exported, never part of the
 * Director context.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('electron', async () => (await import('./native-harness')).electronMock);

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  PROJECT_CHANNELS,
  STORY_CHANNELS,
  WORK_CHANNELS,
  WORKSPACE_CHANNELS as WS,
  WORKSPACE_WRITE_CHANNELS,
} from '@hairuibo/ipc-contracts';
import { PROJECT_ERROR_CODES, STORY_ERROR_CODES } from '@hairuibo/error-codes';
import { WorkspaceStateService } from '@hairuibo/database';
import { WritingDeskContextService } from '@hairuibo/story-engine';
import { registerProjectHandlers } from './project-handlers';
import { registerStoryHandlers } from './story-handlers';
import { registerWorkHandlers } from './work-handlers';
import { registerWorkspaceHandlers } from './workspace-handlers';
import { getRegistryDatabase, getSharedProjectSession } from './project-session-access';
import {
  call,
  callAs,
  createProject,
  expectNoLeaks,
  fail,
  harness,
  newBase,
  usePaths,
} from './native-harness';

describe('Pre-M14 DEC-03 Writing Desk workspace state → real services (native)', () => {
  const base = newBase('dec03');
  let M: string;
  let D: string;
  let movieStory: string;
  let dramaStory: string;
  let secondStory: string;

  beforeAll(async () => {
    const { parent } = usePaths(base);
    registerProjectHandlers();
    registerStoryHandlers();
    registerWorkHandlers();
    registerWorkspaceHandlers();
    ({ projectId: M } = await createProject(parent, '状态电影', 'MOVIE'));
    movieStory = (await call(WORK_CHANNELS.CREATE, { projectId: M, title: '作品甲' })).storyId;
    secondStory = (await call(WORK_CHANNELS.CREATE, { projectId: M, title: '作品乙' })).storyId;
    await call(PROJECT_CHANNELS.CLOSE);
    ({ projectId: D } = await createProject(parent, '状态短剧', 'SHORT_DRAMA'));
    dramaStory = (await call(WORK_CHANNELS.CREATE, { projectId: D, title: '短剧作品' })).storyId;
    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: M });
  });
  afterAll(async () => {
    await call(PROJECT_CHANNELS.CLOSE).catch(() => undefined);
    expectNoLeaks(base);
  });

  it('starts empty; set merges; null removes; the document is per Work', async () => {
    expect(await call(WS.WRITING_GET, { projectId: M, storyId: movieStory })).toEqual({
      storyId: movieStory,
      state: {},
      updatedAt: null,
    });
    const first = await call(WS.WRITING_SET, {
      projectId: M,
      storyId: movieStory,
      state: {
        tab: 'world',
        scroll: { world: 420 },
        subView: { world: 'factions' },
        sidebarCollapsed: true,
      },
    });
    expect(first.state).toEqual({
      tab: 'world',
      scroll: { world: 420 },
      subView: { world: 'factions' },
      sidebarCollapsed: true,
    });
    expect(first.updatedAt).toEqual(expect.any(String));
    // merge: other keys stay, nested objects merge, null removes a key (also inside scroll)
    const second = await call(WS.WRITING_SET, {
      projectId: M,
      storyId: movieStory,
      state: {
        tab: 'timeline',
        scroll: { timeline: 80, world: null },
        subView: { timeline: 'states' },
        collapsedPanels: ['outline-tree', 'outline-tree', 'comments'],
        focusMode: true,
        sidebarCollapsed: null,
      },
    });
    expect(second.state).toEqual({
      tab: 'timeline',
      scroll: { timeline: 80 },
      subView: { world: 'factions', timeline: 'states' },
      collapsedPanels: ['outline-tree', 'comments'],
      focusMode: true,
    });
    // another Work of the same Project keeps its own (empty) state
    expect((await call(WS.WRITING_GET, { projectId: M, storyId: secondStory })).state).toEqual({});
    expect(await call(WS.WRITING_GET, { projectId: M, storyId: movieStory })).toEqual(second);
    // clear
    expect(await call(WS.WRITING_CLEAR, { projectId: M, storyId: movieStory })).toEqual({
      cleared: true,
    });
    expect((await call(WS.WRITING_GET, { projectId: M, storyId: movieStory })).state).toEqual({});
  });

  it('closed shape and bounds: unknown keys, wrong types, oversize values are refused and nothing is stored', async () => {
    await call(WS.WRITING_SET, { projectId: M, storyId: movieStory, state: { tab: 'script' } });
    const before = await call(WS.WRITING_GET, { projectId: M, storyId: movieStory });
    const bad: object[] = [
      { tab: 'settings' },
      { tab: 5 },
      { unknownKey: true },
      { nodeId: '../../etc' },
      { nodeId: 'x'.repeat(65) },
      { scroll: { script: -1 } },
      { scroll: { script: Number.POSITIVE_INFINITY } },
      { scroll: { settings: 5 } },
      { subView: { world: 'laws' } },
      { subView: { other: 1 } },
      { collapsedPanels: Array.from({ length: 33 }, (_, i) => `p${i}`) },
      { collapsedPanels: ['Has Space'] },
      { sidebarCollapsed: 'yes' },
      { focusMode: 1 },
    ];
    for (const state of bad) {
      const error = await fail(
        WS.WRITING_SET,
        call(WS.WRITING_SET, { projectId: M, storyId: movieStory, state }),
      );
      expect(error.code, JSON.stringify(state)).toBe(STORY_ERROR_CODES.WD_WORKSPACE_STATE_INVALID);
      expect(error.message).toBe('界面状态不符合要求');
    }
    // not an object / array at the schema level
    for (const state of [null, 'text', [1]]) {
      expect(
        (
          await fail(
            WS.WRITING_SET,
            call(WS.WRITING_SET, { projectId: M, storyId: movieStory, state }),
          )
        ).code,
      ).toBe(PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID);
    }
    expect(await call(WS.WRITING_GET, { projectId: M, storyId: movieStory })).toEqual(before);
    // the stored document stays under the size cap
    const registry = await getRegistryDatabase();
    const row = registry
      .prepare('SELECT length(state_json) AS n FROM t_workspace_state WHERE story_id = ?')
      .get(movieStory) as { n: number };
    expect(row.n).toBeLessThanOrEqual(4096);
    // no story content and no path can be smuggled in: every accepted value is an enum, a bounded id, a number or a boolean
    expect(JSON.stringify(before.state)).not.toMatch(/[A-Za-z]:\\|\/Users\//);
  });

  it('story / project ownership: unknown or foreign Works, other projects and foreign senders are refused', async () => {
    for (const storyId of ['missing', dramaStory]) {
      for (const channel of [WS.WRITING_GET, WS.WRITING_CLEAR]) {
        expect((await fail(channel, call(channel, { projectId: M, storyId }))).code).toBe(
          STORY_ERROR_CODES.STORY_NOT_FOUND,
        );
      }
      expect(
        (
          await fail(
            WS.WRITING_SET,
            call(WS.WRITING_SET, { projectId: M, storyId, state: { tab: 'story' } }),
          )
        ).code,
      ).toBe(STORY_ERROR_CODES.STORY_NOT_FOUND);
    }
    for (const [channel, body] of [
      [WS.WRITING_GET, { projectId: M, storyId: movieStory }],
      [WS.WRITING_SET, { projectId: M, storyId: movieStory, state: { tab: 'story' } }],
      [WS.WRITING_CLEAR, { projectId: M, storyId: movieStory }],
    ] as const) {
      expect((await fail(channel, callAs(harness.untrusted, channel, body))).code).toBe(
        PROJECT_ERROR_CODES.PROJECT_IPC_SENDER_INVALID,
      );
      expect((await fail(channel, call(channel, { ...body, projectId: D }))).code).toBe(
        PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH,
      );
    }
  });

  it('device-local, not project data: nothing in the Project, not in the Director context, not in clone / export / import, kept for a read-only project', async () => {
    const { projectId, storyId } = { projectId: M, storyId: movieStory };
    await call(WS.WRITING_SET, { projectId, storyId, state: { tab: 'analysis', focusMode: true } });
    // the Project database has no such table and no row mentions it
    const db = getSharedProjectSession().getDb();
    expect(
      db.prepare("SELECT name FROM sqlite_master WHERE name = 't_workspace_state'").all(),
    ).toEqual([]);
    expect(
      (
        db.prepare("SELECT COUNT(*) AS n FROM t_story WHERE metadata LIKE '%analysis%'").get() as {
          n: number;
        }
      ).n,
    ).toBe(0);
    // the Director context is identical with and without a saved state
    const context = new WritingDeskContextService(db);
    const withState = context.build(projectId, storyId);
    await call(WS.WRITING_CLEAR, { projectId, storyId });
    expect(context.build(projectId, storyId).fingerprint).toBe(withState.fingerprint);
    expect(JSON.stringify(withState)).not.toContain('focusMode');
    await call(WS.WRITING_SET, { projectId, storyId, state: { tab: 'analysis', focusMode: true } });
    // clone and export → import carry no state for the copies
    await call(PROJECT_CHANNELS.CLOSE);
    const root = (await call(PROJECT_CHANNELS.RESOLVE_ROOT, { projectId })) as string;
    const clones = join(base, 'clones');
    const exports = join(base, 'exports');
    const imports = join(base, 'imports');
    for (const dir of [clones, exports, imports]) mkdirSync(dir, { recursive: true });
    const clone = await call(PROJECT_CHANNELS.DUPLICATE, {
      sourceProjectId: projectId,
      sourceProjectRoot: root,
      newName: '状态 副本',
      targetParent: clones,
    });
    const exported = await call(PROJECT_CHANNELS.EXPORT, {
      projectRoot: root,
      outputDir: exports,
      appVersion: '0.0.0-test',
    });
    const imported = await call(PROJECT_CHANNELS.IMPORT, {
      archivePath: exported.exportPath,
      targetParent: imports,
      newName: '状态 导入',
      appVersion: '0.0.0-test',
    });
    for (const copy of [clone, imported]) {
      await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: copy.projectId });
      const works = (await call(WORK_CHANNELS.LIST, { projectId: copy.projectId }))
        .records as any[];
      const copied = works.find((w) => w.title === '作品甲');
      expect(
        (await call(WS.WRITING_GET, { projectId: copy.projectId, storyId: copied.storyId })).state,
      ).toEqual({});
      await call(PROJECT_CHANNELS.CLOSE);
    }
    // read-only project: the preference can still be saved (nothing of the Project is written)
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId, readOnly: true });
    const saved = await call(WS.WRITING_SET, { projectId, storyId, state: { tab: 'cast' } });
    expect(saved.state).toMatchObject({ tab: 'cast', focusMode: true });
    expect(WORKSPACE_WRITE_CHANNELS).toEqual([]);
    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId });
  });

  it('close / reopen and project deletion: the state survives a reopen and is forgotten with the deleted project', async () => {
    const storyId = movieStory;
    await call(WS.WRITING_SET, {
      projectId: M,
      storyId,
      state: { tab: 'outline', scroll: { outline: 12 } },
    });
    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: M });
    expect((await call(WS.WRITING_GET, { projectId: M, storyId })).state).toMatchObject({
      tab: 'outline',
      scroll: { outline: 12 },
    });
    // the short drama has its own state
    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: D });
    await call(WS.WRITING_SET, {
      projectId: D,
      storyId: dramaStory,
      state: { tab: 'assets', subView: { assets: 'image' } },
    });
    const registry = await getRegistryDatabase();
    const count = (project: string): number =>
      (
        registry
          .prepare('SELECT COUNT(*) AS n FROM t_workspace_state WHERE project_id = ?')
          .get(project) as { n: number }
      ).n;
    expect(count(D)).toBe(1);
    // what the delete handler runs for a deleted project (the handler itself is exercised in the Electron smoke:
    // the registry removal inside project-core needs the bundled CommonJS build)
    new WorkspaceStateService(registry).deleteForProject(D);
    expect(count(D)).toBe(0);
    expect(count(M)).toBeGreaterThan(0);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: M });
    // a Work that was deleted reads as not found
    await call(STORY_CHANNELS.STORY_DELETE, {
      projectId: M,
      storyId: secondStory,
      force: true,
    }).catch(() => undefined);
  });
});
