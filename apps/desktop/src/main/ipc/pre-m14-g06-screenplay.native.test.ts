/**
 * Pre-M14 G-06 — Screenplay (writing desk) IPC against REAL services (native)
 *
 * Real handlers, the real Project database (production migrations), the real Story / Character /
 * Location / Asset modules for the references and scenes a script points at.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('electron', async () => (await import('./native-harness')).electronMock);

import {
  CHARACTER_CHANNELS,
  LOCATION_CHANNELS,
  PROJECT_CHANNELS,
  SCREENPLAY_SERVED_CHANNELS as S,
  SCREENPLAY_UNSERVED_CHANNELS,
  SCREENPLAY_WRITE_CHANNELS,
  STORY_CHANNELS,
} from '@hairuibo/ipc-contracts';
import { PROJECT_ERROR_CODES, SCRIPT_ERROR_CODES } from '@hairuibo/error-codes';
import { registerProjectHandlers } from './project-handlers';
import { registerStoryHandlers } from './story-handlers';
import { registerCharacterHandlers } from './character-handlers';
import { registerDatabaseEntryHandlers } from './database-entry-handlers';
import { registerScreenplayHandlers } from './screenplay-handlers';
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

describe('Pre-M14 G-06 screenplay → real services (native)', () => {
  const base = newBase('g06');
  let P: string;
  let storyId: string;
  let sceneA: string;
  let sceneB: string;
  let docId: string;
  let characterId: string;
  let locationId: string;

  beforeAll(async () => {
    const paths = usePaths(base);
    registerProjectHandlers();
    registerStoryHandlers();
    registerCharacterHandlers();
    registerDatabaseEntryHandlers();
    registerScreenplayHandlers();
    ({ projectId: P } = await createProject(paths.parent, '剧本测试', 'SHORT_DRAMA'));
    storyId = (await call(STORY_CHANNELS.STORY_CREATE, { projectId: P, title: '雾港' })).story.id;
    const act = (await call(STORY_CHANNELS.ACT_CREATE, { projectId: P, storyId, title: '第一幕' }))
      .act;
    const seq = (
      await call(STORY_CHANNELS.SEQUENCE_CREATE, { projectId: P, actId: act.id, title: '序列一' })
    ).sequence;
    sceneA = (
      await call(STORY_CHANNELS.SCENE_CREATE, { projectId: P, sequenceId: seq.id, title: '码头' })
    ).scene.id;
    sceneB = (
      await call(STORY_CHANNELS.SCENE_CREATE, { projectId: P, sequenceId: seq.id, title: '仓库' })
    ).scene.id;
    const collection = await call(CHARACTER_CHANNELS.COLLECTION_CREATE, {
      projectId: P,
      name: '主角',
    });
    characterId = (
      await call(CHARACTER_CHANNELS.CHARACTER_CREATE, {
        projectId: P,
        collectionId: collection.collection.id,
        name: '林夏',
      })
    ).character.id;
    locationId = (await call(LOCATION_CHANNELS.LOCATION_CREATE, { projectId: P, name: '灯塔' })).id;
  });
  afterAll(async () => {
    await call(PROJECT_CHANNELS.CLOSE).catch(() => undefined);
    expectNoLeaks(base);
  });

  const addBlock = (index: number, type: string, text: string, extra: object = {}): Promise<any> =>
    call(S.BLOCK_ADD, { projectId: P, documentId: docId, index, type, text, ...extra });

  it('classification is explicit: 28 served, 8 declared-but-unserved, together the 36 declared names', () => {
    expect(Object.keys(S)).toHaveLength(28);
    expect(Object.keys(SCREENPLAY_UNSERVED_CHANNELS)).toHaveLength(8);
    for (const channel of Object.values(SCREENPLAY_UNSERVED_CHANNELS)) {
      expect(harness.handlers.has(channel)).toBe(false);
    }
    for (const channel of Object.values(S)) expect(harness.handlers.has(channel)).toBe(true);
    for (const channel of SCREENPLAY_WRITE_CHANNELS) {
      expect(Object.values(S)).toContain(channel);
    }
  });

  it('documents: create / list / get / update / MAIN uniqueness / delete needs confirmation', async () => {
    expect(await call(S.DOCUMENT_LIST, { projectId: P })).toEqual({ records: [] });
    const doc = await call(S.DOCUMENT_CREATE, { projectId: P, storyId, title: ' 雾港 · 主剧本 ' });
    docId = doc.id;
    expect(doc).toMatchObject({
      title: '雾港 · 主剧本',
      documentType: 'MAIN',
      status: 'ACTIVE',
      storyId,
    });

    expect(
      await fail(
        S.DOCUMENT_CREATE,
        call(S.DOCUMENT_CREATE, { projectId: P, storyId, title: '另一份主剧本' }),
      ),
    ).toMatchObject({ code: SCRIPT_ERROR_CODES.SCRIPT_DOCUMENT_MAIN_ALREADY_EXISTS });
    const draft = await call(S.DOCUMENT_CREATE, {
      projectId: P,
      storyId,
      title: '修订稿',
      documentType: 'REVISION_DRAFT',
    });

    expect((await call(S.DOCUMENT_LIST, { projectId: P, storyId })).records).toHaveLength(2);
    const full = await call(S.DOCUMENT_GET, { projectId: P, documentId: docId });
    expect(full).toMatchObject({ document: { id: docId }, blocks: [], references: [] });

    const renamed = await call(S.DOCUMENT_UPDATE, {
      projectId: P,
      documentId: docId,
      title: '雾港 · 终稿',
      status: 'ARCHIVED',
    });
    expect(renamed).toMatchObject({ title: '雾港 · 终稿', status: 'ARCHIVED' });
    await call(S.DOCUMENT_UPDATE, { projectId: P, documentId: docId, status: 'ACTIVE' });
    // DELETED cannot be set through update
    expect(
      (
        await fail(
          S.DOCUMENT_UPDATE,
          call(S.DOCUMENT_UPDATE, { projectId: P, documentId: docId, status: 'DELETED' }),
        )
      ).code,
    ).toBe(PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID);

    expect(
      await fail(
        S.DOCUMENT_DELETE,
        call(S.DOCUMENT_DELETE, { projectId: P, documentId: draft.id, confirm: false }),
      ),
    ).toMatchObject({ message: '删除剧本需要二次确认' });
    expect(
      await call(S.DOCUMENT_DELETE, { projectId: P, documentId: draft.id, confirm: true }),
    ).toEqual({ unboundBlocks: 0 });
    expect((await call(S.DOCUMENT_LIST, { projectId: P })).records.map((d: any) => d.id)).toEqual([
      docId,
    ]);
    // a deleted REVISION_DRAFT keeps its UNIQUE slot: the second one is refused readably
    expect(
      await fail(
        S.DOCUMENT_CREATE,
        call(S.DOCUMENT_CREATE, {
          projectId: P,
          storyId,
          title: '修订稿 2',
          documentType: 'REVISION_DRAFT',
        }),
      ),
    ).toMatchObject({
      code: SCRIPT_ERROR_CODES.SCRIPT_DOCUMENT_ALREADY_EXISTS,
      message: '该故事已有同类型的剧本（包括已删除的剧本），请选择其他类型',
    });
  });

  it('blocks: add / update / reorder / remove with validation', async () => {
    const heading = await addBlock(0, 'SCENE_HEADING', 'EXT. 码头 - 夜');
    const action = await addBlock(1, 'ACTION', '雾很浓。');
    const name = await addBlock(2, 'CHARACTER', '林夏');
    const line = await addBlock(3, 'DIALOGUE', '我回来了。', {
      attrsJson: JSON.stringify({ characterId }),
    });
    expect(heading).toMatchObject({
      documentId: docId,
      index: 0,
      type: 'SCENE_HEADING',
      sceneId: null,
    });

    const edited = await call(S.BLOCK_UPDATE, {
      projectId: P,
      blockId: action.id,
      text: '雾很浓，灯塔熄灭了。',
    });
    expect(edited.text).toBe('雾很浓，灯塔熄灭了。');

    const reordered = await call(S.BLOCK_REORDER, {
      projectId: P,
      documentId: docId,
      orderedBlockIds: [heading.id, name.id, line.id, action.id],
    });
    expect(reordered.blocks.map((b: any) => b.id)).toEqual([
      heading.id,
      name.id,
      line.id,
      action.id,
    ]);
    expect(reordered.blocks.map((b: any) => b.index)).toEqual([0, 1, 2, 3]);

    for (const orderedBlockIds of [
      [heading.id, name.id],
      [heading.id, heading.id, name.id, line.id],
      [heading.id, name.id, line.id, 'unknown-id'],
    ]) {
      expect(
        (
          await fail(
            S.BLOCK_REORDER,
            call(S.BLOCK_REORDER, { projectId: P, documentId: docId, orderedBlockIds }),
          )
        ).message,
      ).toMatch(/[\u4e00-\u9fff]/);
    }
    const unchanged = await call(S.DOCUMENT_GET, { projectId: P, documentId: docId });
    expect(unchanged.blocks.map((b: any) => b.id)).toEqual([
      heading.id,
      name.id,
      line.id,
      action.id,
    ]);

    // validation: bad type, bad JSON, bad index, unknown scene, other document's block
    for (const body of [
      { index: 4, type: 'NOT_A_TYPE' },
      { index: 4, type: 'ACTION', attrsJson: '{not json' },
      { index: -1, type: 'ACTION' },
      { index: 4, type: 'ACTION', sceneId: 'no-such-scene' },
    ]) {
      expect(
        (await fail(S.BLOCK_ADD, call(S.BLOCK_ADD, { projectId: P, documentId: docId, ...body })))
          .message,
      ).toMatch(/[\u4e00-\u9fff]/);
    }
    expect((await call(S.DOCUMENT_GET, { projectId: P, documentId: docId })).blocks).toHaveLength(
      4,
    );

    const extra = await addBlock(4, 'NOTE', '待删');
    expect(await call(S.BLOCK_REMOVE, { projectId: P, blockId: extra.id })).toEqual({
      removed: true,
    });
    expect(
      await fail(S.BLOCK_REMOVE, call(S.BLOCK_REMOVE, { projectId: P, blockId: extra.id })),
    ).toMatchObject({ code: SCRIPT_ERROR_CODES.SCRIPT_BLOCK_NOT_FOUND });
  });

  it('references: only real Project entities, offsets inside the block, ownership through the document', async () => {
    const blocks = (await call(S.DOCUMENT_GET, { projectId: P, documentId: docId }))
      .blocks as any[];
    const name = blocks.find((b) => b.type === 'CHARACTER');
    const ref = await call(S.REFERENCE_ADD, {
      projectId: P,
      documentId: docId,
      blockId: name.id,
      entityType: 'CHARACTER',
      entityId: characterId,
      startOffset: 0,
      endOffset: 2,
      displayText: '林夏',
    });
    expect(ref).toMatchObject({
      entityType: 'CHARACTER',
      entityId: characterId,
      startOffset: 0,
      endOffset: 2,
    });
    const loc = await call(S.REFERENCE_ADD, {
      projectId: P,
      documentId: docId,
      entityType: 'LOCATION',
      entityId: locationId,
    });
    expect(loc.blockId).toBeNull();

    for (const body of [
      { entityType: 'CHARACTER', entityId: 'no-such-character' },
      { entityType: 'CHARACTER', entityId: locationId }, // right id, wrong kind
      { entityType: 'PROP', entityId: characterId },
      {
        entityType: 'CHARACTER',
        entityId: characterId,
        blockId: name.id,
        startOffset: 0,
        endOffset: 99,
      },
      { entityType: 'CHARACTER', entityId: characterId, blockId: name.id, startOffset: 1 },
      { entityType: 'CHARACTER', entityId: characterId, startOffset: 0, endOffset: 1 },
      { entityType: 'CHARACTER', entityId: characterId, blockId: 'no-such-block' },
    ]) {
      expect(
        (
          await fail(
            S.REFERENCE_ADD,
            call(S.REFERENCE_ADD, { projectId: P, documentId: docId, ...body }),
          )
        ).message,
      ).toMatch(/[\u4e00-\u9fff]/);
    }
    expect(
      (await call(S.DOCUMENT_GET, { projectId: P, documentId: docId })).references,
    ).toHaveLength(2);

    const updated = await call(S.REFERENCE_UPDATE, {
      projectId: P,
      referenceId: ref.id,
      displayText: '林夏（主角）',
    });
    expect(updated.displayText).toBe('林夏（主角）');
    expect(
      (
        await fail(
          S.REFERENCE_UPDATE,
          call(S.REFERENCE_UPDATE, { projectId: P, referenceId: ref.id, endOffset: 99 }),
        )
      ).message,
    ).toMatch(/[\u4e00-\u9fff]/);
    expect(await call(S.REFERENCE_REMOVE, { projectId: P, referenceId: loc.id })).toEqual({
      removed: true,
    });
    expect(
      (
        await fail(
          S.REFERENCE_REMOVE,
          call(S.REFERENCE_REMOVE, { projectId: P, referenceId: loc.id }),
        )
      ).message,
    ).toBe('引用不存在');
  });

  it('versions: checkpoint, edit, restore (with a before-restore checkpoint), checksum-verified', async () => {
    const before = (
      (await call(S.DOCUMENT_GET, { projectId: P, documentId: docId })).blocks as any[]
    ).map((b) => b.text);
    const v1 = await call(S.VERSION_CHECKPOINT, { projectId: P, documentId: docId, label: '初稿' });
    expect(v1).toMatchObject({
      label: '初稿',
      reason: 'MANUAL',
      blockCount: 4,
      versionNumber: expect.any(Number),
    });
    expect(v1).not.toHaveProperty('snapshot');

    const first = (
      (await call(S.DOCUMENT_GET, { projectId: P, documentId: docId })).blocks as any[]
    )[0];
    await call(S.BLOCK_UPDATE, { projectId: P, blockId: first.id, text: 'INT. 仓库 - 日' });
    await addBlock(4, 'ACTION', '新增的一行');

    const restored = await call(S.VERSION_RESTORE, {
      projectId: P,
      documentId: docId,
      versionId: v1.id,
    });
    expect(restored.blocks.map((b: any) => b.text)).toEqual(before);
    // the character reference sits on a block whose position/type/text did not change: kept
    expect(restored).toMatchObject({ referencesKept: 1, referencesDropped: 0 });
    expect(
      (await call(S.DOCUMENT_GET, { projectId: P, documentId: docId })).references,
    ).toHaveLength(1);
    expect(restored.document.currentVersionId).toBe(v1.id);
    const list = await call(S.VERSION_LIST, { projectId: P, documentId: docId });
    expect(list.records.map((v: any) => v.reason)).toContain('BEFORE_RESTORE');
    expect(list.records.every((v: any) => !('snapshot' in v))).toBe(true);
    expect(
      await fail(
        S.VERSION_RESTORE,
        call(S.VERSION_RESTORE, { projectId: P, documentId: docId, versionId: 'no-such-version' }),
      ),
    ).toMatchObject({ code: SCRIPT_ERROR_CODES.SCRIPT_VERSION_NOT_FOUND });
  });

  it('scene binding, story-script sync and the navigator', async () => {
    const blocks = (await call(S.DOCUMENT_GET, { projectId: P, documentId: docId }))
      .blocks as any[];
    const heading = blocks[0];
    const bound = await call(S.SCENE_BIND, { projectId: P, blockId: heading.id, sceneId: sceneA });
    expect(bound).toMatchObject({ block: { sceneId: sceneA }, previousSceneId: null });
    expect(
      await fail(
        S.SCENE_BIND,
        call(S.SCENE_BIND, { projectId: P, blockId: heading.id, sceneId: sceneB }),
      ),
    ).toMatchObject({ code: SCRIPT_ERROR_CODES.SCRIPT_SCENE_ALREADY_BOUND });
    expect(
      (
        await call(S.SCENE_BIND, {
          projectId: P,
          blockId: heading.id,
          sceneId: sceneB,
          rebind: true,
        })
      ).block.sceneId,
    ).toBe(sceneB);
    await call(S.SCENE_BIND, { projectId: P, blockId: heading.id, sceneId: sceneA, rebind: true });
    expect(
      (
        await fail(
          S.SCENE_BIND,
          call(S.SCENE_BIND, {
            projectId: P,
            blockId: heading.id,
            sceneId: 'no-scene',
            rebind: true,
          }),
        )
      ).message,
    ).toMatch(/[\u4e00-\u9fff]/);

    const binding = await call(S.SCENE_GET_BINDING, { projectId: P, sceneId: sceneA });
    expect(binding.blocks.map((b: any) => b.id)).toEqual([heading.id]);

    const nav = await call(S.NAVIGATOR_GET_ITEMS, { projectId: P, storyId });
    expect(nav).toMatchObject({ totalCount: 2, boundCount: 1, storyOnlyCount: 1 });
    expect(nav.items.find((i: any) => i.sceneId === sceneA)).toMatchObject({
      bindingState: 'BOUND',
    });
    expect(nav.items.find((i: any) => i.sceneId === sceneB)).toMatchObject({
      bindingState: 'STORY_ONLY',
    });
    expect(
      (await call(S.NAVIGATOR_NAVIGATE, { projectId: P, sceneId: sceneB })).item,
    ).toMatchObject({
      bindingState: 'STORY_ONLY',
    });
    expect((await call(S.NAVIGATOR_NAVIGATE, { projectId: P, sceneId: 'ghost' })).item).toBeNull();

    // evaluation lists work; apply is decided in Main (no Renderer-supplied actions are accepted)
    const evaluation = await call(S.SYNC_EVALUATE, { projectId: P, storyId });
    expect(evaluation).toMatchObject({ storyId, totalScenes: 2 });
    expect(
      (
        await fail(
          S.SYNC_APPLY,
          call(S.SYNC_APPLY, { projectId: P, storyId, actions: evaluation.actions }),
        )
      ).message,
    ).toBe('请求参数无效：包含不支持的字段');
    const applied = await call(S.SYNC_APPLY, { projectId: P, storyId });
    expect(applied).toEqual(
      expect.objectContaining({
        applied: expect.any(Number),
        skipped: expect.any(Number),
        failed: 0,
      }),
    );

    expect(await call(S.SCENE_UNBIND, { projectId: P, blockId: heading.id })).toMatchObject({
      unboundSceneId: sceneA,
    });
    await call(S.SCENE_BIND, { projectId: P, blockId: heading.id, sceneId: sceneA });
  });

  it('search, replace (stale ranges refused) and metrics', async () => {
    const blocks = (await call(S.DOCUMENT_GET, { projectId: P, documentId: docId }))
      .blocks as any[];
    const action = blocks.find((b) => b.type === 'ACTION');
    const found = await call(S.SEARCH, {
      projectId: P,
      documentId: docId,
      text: '雾',
      scope: 'CURRENT_SCRIPT',
    });
    expect(found.records).toEqual([
      expect.objectContaining({
        blockId: action.id,
        matchedText: '雾',
        matchStart: 0,
        matchEnd: 1,
      }),
    ]);
    expect(
      (
        await call(S.SEARCH, {
          projectId: P,
          documentId: docId,
          text: '林夏',
          scope: 'CURRENT_SCENE',
          sceneId: sceneA,
        })
      ).records,
    ).toEqual([]);
    expect(
      (
        await fail(
          S.SEARCH,
          call(S.SEARCH, { projectId: P, documentId: docId, text: '雾', scope: 'ALL_SCRIPTS' }),
        )
      ).code,
    ).toBe(PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID);

    const stale = await fail(
      S.REPLACE,
      call(S.REPLACE, {
        projectId: P,
        documentId: docId,
        replacementText: '烟',
        target: {
          kind: 'MATCH',
          blockId: action.id,
          matchStart: 0,
          matchEnd: 1,
          expectedText: '灯',
        },
      }),
    );
    expect(stale.message).toBe('要替换的文字已发生变化，请重新搜索后再替换');
    expect(
      (await call(S.DOCUMENT_GET, { projectId: P, documentId: docId })).blocks.find(
        (b: any) => b.id === action.id,
      ).text,
    ).toBe(action.text);

    expect(
      await call(S.REPLACE, {
        projectId: P,
        documentId: docId,
        replacementText: '烟',
        target: {
          kind: 'MATCH',
          blockId: action.id,
          matchStart: 0,
          matchEnd: 1,
          expectedText: '雾',
        },
      }),
    ).toEqual({ count: 1, affectedBlockIds: [action.id] });
    const all = await call(S.REPLACE, {
      projectId: P,
      documentId: docId,
      replacementText: '「我」',
      target: { kind: 'ALL', text: '我', scope: 'CURRENT_SCRIPT' },
    });
    expect(all.count).toBeGreaterThanOrEqual(1);
    expect(
      (
        await fail(
          S.REPLACE,
          call(S.REPLACE, {
            projectId: P,
            documentId: docId,
            replacementText: 'x',
            target: { kind: 'WHAT' },
          }),
        )
      ).message,
    ).toMatch(/[\u4e00-\u9fff]/);

    const metrics = await call(S.METRICS_GET, {
      projectId: P,
      documentId: docId,
      currentSceneId: sceneA,
    });
    expect(metrics.totalWordCount).toBeGreaterThan(0);
    expect(metrics.characterDialogueCounts).toBeTypeOf('object');
  });

  it('import / export carry text only; a replaced document keeps a restore point', async () => {
    const exported = await call(S.EXPORT, { projectId: P, documentId: docId, format: 'fountain' });
    expect(exported.fileNameHint).toBe('雾港 · 终稿.fountain');
    expect(exported.content).toContain('林夏');
    expect(JSON.stringify(exported)).not.toContain(base);
    const json = await call(S.EXPORT, { projectId: P, documentId: docId, format: 'json' });
    expect(json.fileNameHint.endsWith('.json')).toBe(true);

    const second = await call(S.DOCUMENT_CREATE, {
      projectId: P,
      storyId,
      title: '导入稿',
      documentType: 'ALTERNATE_DRAFT',
    });
    const report = await call(S.IMPORT, {
      projectId: P,
      documentId: second.id,
      format: 'fountain',
      content: 'INT. 酒馆 - 夜\n\n老板擦着杯子。\n\n老板\n你来晚了。\n',
    });
    expect(report.totalBlocks).toBeGreaterThan(0);
    const imported = await call(S.DOCUMENT_GET, { projectId: P, documentId: second.id });
    expect(imported.blocks.length).toBe(report.totalBlocks);
    expect(
      (await call(S.VERSION_LIST, { projectId: P, documentId: second.id })).records.length,
    ).toBe(1);

    // references on imported blocks: kept when the same content is imported again, dropped (and
    // reported) when the block changed
    const firstBlock = imported.blocks[0];
    await call(S.REFERENCE_ADD, {
      projectId: P,
      documentId: second.id,
      blockId: firstBlock.id,
      entityType: 'LOCATION',
      entityId: locationId,
    });
    const same = await call(S.IMPORT, {
      projectId: P,
      documentId: second.id,
      format: 'fountain',
      content: 'INT. 酒馆 - 夜\n\n老板擦着杯子。\n\n老板\n你来晚了。\n',
    });
    expect(same).toMatchObject({ referencesKept: 1, referencesDropped: 0 });
    const different = await call(S.IMPORT, {
      projectId: P,
      documentId: second.id,
      format: 'fountain',
      content: 'EXT. 屋顶 - 日\n\n风很大。\n',
    });
    expect(different).toMatchObject({ referencesKept: 0, referencesDropped: 1 });
    expect(
      (await call(S.DOCUMENT_GET, { projectId: P, documentId: second.id })).references,
    ).toEqual([]);

    expect(
      (
        await fail(
          S.IMPORT,
          call(S.IMPORT, { projectId: P, documentId: second.id, format: 'docx', content: 'x' }),
        )
      ).code,
    ).toBe(PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID);
    expect(
      (
        await fail(
          S.IMPORT,
          call(S.IMPORT, {
            projectId: P,
            documentId: second.id,
            format: 'plain_text',
            content: 'x'.repeat(5 * 1024 * 1024 + 1),
          }),
        )
      ).code,
    ).toBe(PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID);
    // a path is just text content: nothing is read from disk
    const asPath = await call(S.IMPORT, {
      projectId: P,
      documentId: second.id,
      format: 'plain_text',
      content: 'C:\\Windows\\win.ini',
    });
    expect(asPath.totalBlocks).toBeGreaterThan(0);
  });

  it('AI writing is honestly unavailable', async () => {
    expect(await call(S.AI_WRITING_GET_CAPABILITIES, { projectId: P })).toEqual({
      available: false,
      reasonCode: 'NOT_IMPLEMENTED',
      reason: '剧本 AI 写作功能暂未开放，当前不会生成或修改任何内容',
      operations: [],
    });
  });

  it('security: sender, project, read-only and exact schemas for every served channel', async () => {
    const samples: Record<string, object> = {
      [S.DOCUMENT_LIST]: {},
      [S.DOCUMENT_GET]: { documentId: docId },
      [S.DOCUMENT_CREATE]: { storyId, title: 't' },
      [S.DOCUMENT_UPDATE]: { documentId: docId, title: 't' },
      [S.DOCUMENT_DELETE]: { documentId: docId, confirm: true },
      [S.BLOCK_ADD]: { documentId: docId, index: 0, type: 'ACTION' },
      [S.BLOCK_UPDATE]: { blockId: 'b', text: 't' },
      [S.BLOCK_REMOVE]: { blockId: 'b' },
      [S.BLOCK_REORDER]: { documentId: docId, orderedBlockIds: [] },
      [S.REFERENCE_ADD]: { documentId: docId, entityType: 'CHARACTER', entityId: characterId },
      [S.REFERENCE_REMOVE]: { referenceId: 'r' },
      [S.REFERENCE_UPDATE]: { referenceId: 'r', displayText: 't' },
      [S.VERSION_CHECKPOINT]: { documentId: docId },
      [S.VERSION_RESTORE]: { documentId: docId, versionId: 'v' },
      [S.VERSION_LIST]: { documentId: docId },
      [S.SCENE_BIND]: { blockId: 'b', sceneId: sceneA },
      [S.SCENE_UNBIND]: { blockId: 'b' },
      [S.SCENE_GET_BINDING]: { sceneId: sceneA },
      [S.SYNC_EVALUATE]: { storyId },
      [S.SYNC_APPLY]: { storyId },
      [S.NAVIGATOR_GET_ITEMS]: { storyId },
      [S.NAVIGATOR_NAVIGATE]: { sceneId: sceneA },
      [S.SEARCH]: { documentId: docId, text: 'x', scope: 'CURRENT_SCRIPT' },
      [S.REPLACE]: {
        documentId: docId,
        replacementText: 'x',
        target: { kind: 'ALL', text: 'x', scope: 'CURRENT_SCRIPT' },
      },
      [S.METRICS_GET]: { documentId: docId },
      [S.IMPORT]: { documentId: docId, format: 'plain_text', content: 'x' },
      [S.EXPORT]: { documentId: docId, format: 'json' },
      [S.AI_WRITING_GET_CAPABILITIES]: {},
    };
    expect(Object.keys(samples).sort()).toEqual(Object.values(S).sort());
    const blocksBefore = (await call(S.DOCUMENT_GET, { projectId: P, documentId: docId })).blocks
      .length;

    for (const [channel, body] of Object.entries(samples)) {
      expect(
        await fail(channel, callAs(harness.untrusted, channel, { projectId: P, ...body })),
      ).toEqual({
        code: PROJECT_ERROR_CODES.PROJECT_IPC_SENDER_INVALID,
        message: '请求来源无效',
      });
      expect(
        await fail(channel, call(channel, { projectId: 'another-project', ...body })),
      ).toMatchObject({
        code: PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH,
        message: '请求的项目与当前打开的项目不一致',
      });
      expect(await fail(channel, call(channel, { ...body }))).toMatchObject({
        code: PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID,
      });
      expect(
        await fail(channel, call(channel, { projectId: P, ...body, pathToFile: 'C:\\x' })),
      ).toMatchObject({ message: '请求参数无效：包含不支持的字段' });
      expect((await fail(channel, call(channel, 'x'))).code).toBe('IPC_REQUEST_INVALID');
    }
    expect((await call(S.DOCUMENT_GET, { projectId: P, documentId: docId })).blocks).toHaveLength(
      blocksBefore,
    );

    // read-only reopen: reads answer, every write is refused and nothing changes
    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P, readOnly: true });
    const roBefore = await call(S.DOCUMENT_GET, { projectId: P, documentId: docId });
    for (const channel of SCREENPLAY_WRITE_CHANNELS) {
      expect(await fail(channel, call(channel, { projectId: P, ...samples[channel] }))).toEqual({
        code: PROJECT_ERROR_CODES.PROJECT_PATH_NOT_WRITABLE,
        message: '当前项目以只读方式打开，不能修改',
        context: { channel },
      });
    }
    expect(await call(S.DOCUMENT_GET, { projectId: P, documentId: docId })).toEqual(roBefore);
    await call(S.EXPORT, { projectId: P, documentId: docId, format: 'json' });
    await call(S.METRICS_GET, { projectId: P, documentId: docId });
    await call(PROJECT_CHANNELS.CLOSE);
  });

  it('persists across restart: a fresh open sees documents, blocks, references and versions', async () => {
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
    const full = await call(S.DOCUMENT_GET, { projectId: P, documentId: docId });
    expect(full.blocks.length).toBeGreaterThan(0);
    expect(full.references).toHaveLength(1);
    expect(
      (await call(S.VERSION_LIST, { projectId: P, documentId: docId })).records.length,
    ).toBeGreaterThanOrEqual(2);
    await call(PROJECT_CHANNELS.CLOSE);
  });
});
