/**
 * 通用角色库 (M14) — the global character store, against REAL services (native).
 *
 * Real handlers (project, character, asset, story), real project databases and the real general-library database.
 * What must hold: a request that names GENERAL_LIBRARY_PROJECT_ID is answered from the general store — with no
 * 作品 open and with one open — and never touches the open 作品; a 作品's own calls are unchanged; the general
 * library serves only the character and asset channels; it can hold pictures like a 作品 does.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('electron', async () => (await import('./native-harness')).electronMock);

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ASSET_CHANNELS,
  CHARACTER_CHANNELS as C,
  GENERAL_LIBRARY_PROJECT_ID as G,
  PROJECT_CHANNELS,
  STORY_CHANNELS,
} from '@hairuibo/ipc-contracts';
import { PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import { configureLegacyIpcGuard } from './legacy-ipc-boundary';
import { getSharedProjectSession } from './project-session-access';
import { registerProjectHandlers } from './project-handlers';
import { registerStoryHandlers } from './story-handlers';
import { registerCharacterHandlers } from './character-handlers';
import { registerAssetHandlers } from './asset-handlers';
import { registerAssetFileHandlers } from './asset-file-handlers';
import {
  closeGeneralLibrary,
  configureGeneralLibraryRoot,
  getGeneralLibrary,
} from './general-library';
import {
  call,
  chooseFile,
  createProject,
  fail,
  harness,
  newBase,
  usePaths,
} from './native-harness';

function png(width: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, 10);
  return bytes;
}

describe('通用角色库 (native)', () => {
  const base = newBase('general-library');
  let parent: string;
  let P: string;
  let disposeFiles: () => void;

  beforeAll(async () => {
    parent = usePaths(base).parent;
    configureGeneralLibraryRoot(() => join(base, 'general-library'));
    // the guard the application configures at startup: a named projectId must be the OPEN project
    configureLegacyIpcGuard({
      isTrustedSender: (sender) => sender === harness.sender,
      getActiveProjectId: () => getSharedProjectSession().getCurrentProjectId(),
    });
    registerProjectHandlers();
    registerStoryHandlers();
    registerCharacterHandlers();
    registerAssetHandlers();
    disposeFiles = registerAssetFileHandlers();
    ({ projectId: P } = await createProject(parent, '作品甲', 'MOVIE'));
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
  });
  afterAll(async () => {
    disposeFiles();
    configureLegacyIpcGuard(null);
    await call(PROJECT_CHANNELS.CLOSE).catch(() => undefined);
    closeGeneralLibrary();
  });

  const collectionsOf = async (projectId: string): Promise<{ id: string; name: string }[]> =>
    (await call(C.COLLECTION_LIST, { projectId })).collections;
  const charactersOf = async (projectId: string): Promise<{ id: string; name: string }[]> =>
    (await call(C.CHARACTER_LIST_BY_PROJECT, { projectId })).characters;

  it('lives beside the databases, with its own schema, and is never a registered 作品', async () => {
    const general = getGeneralLibrary();
    expect(general.root).toBe(join(base, 'general-library'));
    expect(general.db.prepare('SELECT id FROM t_project').all()).toEqual([{ id: G }]);
    const listed = await call(PROJECT_CHANNELS.LIST, { limit: 50 });
    expect(JSON.stringify(listed)).not.toContain(G);
  });

  it('answers character calls from its own store while a 作品 is open, leaving the 作品 untouched', async () => {
    const own = await call(C.COLLECTION_CREATE, {
      projectId: P,
      name: '甲的合集',
      platform: 'MOVIE',
    });
    const made = await call(C.COLLECTION_CREATE, {
      projectId: G,
      name: '通用角色',
      platform: 'MOVIE',
    });
    const general = made.collection ?? made;
    expect((await collectionsOf(G)).map((item) => item.name)).toEqual(['通用角色']);
    expect((await collectionsOf(P)).map((item) => item.name)).toEqual(['甲的合集']);

    const hero = await call(C.CHARACTER_CREATE, {
      projectId: G,
      collectionId: general.id,
      name: '沈昭',
      roleLabel: '女主',
    });
    expect((await charactersOf(G)).map((item) => item.name)).toEqual(['沈昭']);
    expect(await charactersOf(P)).toEqual([]);
    // the same call for the 作品 is answered by the 作品, as before
    const mine = await call(C.CHARACTER_CREATE, {
      projectId: P,
      collectionId: (own.collection ?? own).id,
      name: '顾远',
    });
    expect((await charactersOf(P)).map((item) => item.name)).toEqual(['顾远']);
    expect((await charactersOf(G)).map((item) => item.name)).toEqual(['沈昭']);
    // the whole character form is served: states, profile, effective profile
    const character = (hero.character ?? hero).id;
    const states = await call(C.STATE_LIST, { projectId: G, characterId: character });
    expect((states.states ?? states).length).toBeGreaterThan(0);
    expect(mine).toBeDefined();
  });

  it('the stored data is in the general database file, not in the 作品’s', async () => {
    const general = getGeneralLibrary();
    const inGeneral = general.db.prepare('SELECT name FROM t_character').all() as {
      name: string;
    }[];
    expect(inGeneral.map((row) => row.name)).toEqual(['沈昭']);
  });

  it('works with no 作品 open at all', async () => {
    await call(PROJECT_CHANNELS.CLOSE);
    try {
      expect((await charactersOf(G)).map((item) => item.name)).toEqual(['沈昭']);
      const [collection] = await collectionsOf(G);
      await call(C.CHARACTER_CREATE, {
        projectId: G,
        collectionId: collection?.id,
        name: '路人甲',
      });
      expect((await charactersOf(G)).map((item) => item.name).sort()).toEqual(['沈昭', '路人甲']);
      // a 作品's own id still needs that 作品 to be open
      expect(
        (
          await fail(
            C.CHARACTER_LIST_BY_PROJECT,
            call(C.CHARACTER_LIST_BY_PROJECT, { projectId: P }),
          )
        ).code,
      ).toBe(PROJECT_ERROR_CODES.PROJECT_NOT_OPEN);
    } finally {
      await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
    }
  });

  it('serves only the character and asset channels: nothing else about a 作品 answers for its id', async () => {
    const refused = await fail(
      STORY_CHANNELS.STORY_LIST,
      call(STORY_CHANNELS.STORY_LIST, { projectId: G }),
    );
    expect(refused.code).toBe(PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH);
  });

  it('holds pictures like a 作品 does: an imported file is attached to a general character and read back', async () => {
    const [collection] = await collectionsOf(G);
    const created = await call(C.CHARACTER_CREATE, {
      projectId: G,
      collectionId: collection?.id,
      name: '有图角色',
    });
    const character = created.character ?? created;
    const stateId = (created.defaultState ?? { id: character.defaultStateId }).id;
    const external = join(base, 'external');
    mkdirSync(external, { recursive: true });
    const file = join(external, '正面.png');
    writeFileSync(file, png(40));
    chooseFile(file);
    const imported = await call(ASSET_CHANNELS.IMPORT, { projectId: G, accept: 'IMAGE' });
    expect(imported).toMatchObject({ status: 'IMPORTED', type: 'IMAGE' });
    await call(ASSET_CHANNELS.ATTACH_REFERENCE, {
      projectId: G,
      assetId: imported.assetId,
      domainType: 'CHARACTER',
      targetType: 'CHARACTER_STATE',
      targetId: stateId,
      role: 'PORTRAIT',
    });
    const references = await call(C.QUERY_STATE_REFERENCES, { projectId: G, stateId });
    expect(JSON.stringify(references)).toContain(imported.assetId);
    // the file is stored under the general library, and the 作品 has no such asset
    const general = getGeneralLibrary();
    expect(general.db.prepare('SELECT COUNT(*) AS n FROM t_asset').get()).toEqual({ n: 1 });
    expect((await call(ASSET_CHANNELS.LIST, { projectId: P })).total).toBe(0);
    const version = await call('hairuibo:asset:get', { projectId: G, assetId: imported.assetId });
    expect(version.storagePath.startsWith('assets/')).toBe(true);
  });

  it('closing and reopening keeps what the general library holds', async () => {
    closeGeneralLibrary();
    expect((await charactersOf(G)).map((item) => item.name).sort()).toEqual([
      '有图角色',
      '沈昭',
      '路人甲',
    ]);
    expect(harness.messages.join('\n')).not.toContain(base);
  });
});
