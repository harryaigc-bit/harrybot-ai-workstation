/**
 * Screenplay (写作台 剧本) IPC handlers — Pre-M14 G-06.
 *
 * Thin handlers over the EXISTING Screenplay Engine (ScriptService, ScriptVersionService,
 * SceneBindingService, StoryScriptSyncService, SceneNavigatorService, SearchReplaceService,
 * ScriptMetricsService, ScriptImportExportService). There is no second engine.
 *
 * Added here (the engine alone does not guarantee them for an IPC caller):
 * - sender / open-Project / project-id / read-only checks and exact request schemas
 *   (project-scoped-ipc.ts);
 * - ownership: search, replace and metrics take a document id the engine does not check against
 *   the Project, so the document is resolved through the Project first; references are checked
 *   through their document;
 * - reference targets must really exist in the Project (character / location / asset / scene);
 *   offsets must lie inside the block text;
 * - a stale single-match replace is refused (the caller states the text it saw);
 * - sync-apply re-evaluates in Main — a Renderer-supplied evaluation is never trusted;
 * - import takes TEXT (≤ 5 MiB) and export returns TEXT: no file path crosses.
 *
 * Not served (see ipc-contracts/screenplay.ts): script:autosave-* and the aiwriting operations
 * other than get-capabilities.
 */

import {
  FountainExportAdapter,
  FountainImportAdapter,
  JsonExportAdapter,
  JsonImportAdapter,
  PlainTextExportAdapter,
  PlainTextImportAdapter,
  SceneBindingService,
  SceneNavigatorService,
  ScriptImportExportService,
  ScriptMetricsService,
  ScriptService,
  ScriptVersionService,
  SearchReplaceService,
  StoryScriptSyncService,
  screenplayDocumentCodec,
  type ScriptBlock,
  type ScriptReference,
  type ScriptVersion,
} from '@hairuibo/screenplay-engine';
import { createHash } from 'node:crypto';
import { OutlineService, SceneCharacterReferenceRepository } from '@hairuibo/story-engine';
import { CharacterRepository } from '@hairuibo/character-core';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import { renderDouyinSubmission } from './douyin-screenplay-export';
import { HairuiboError, SCRIPT_ERROR_CODES, DB_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import {
  SCREENPLAY_SERVED_CHANNELS as C,
  SCREENPLAY_WRITE_CHANNELS,
  type ScriptExportRequest,
  type ScriptVersionSummaryDto,
} from '@hairuibo/ipc-contracts';
import {
  bool,
  id,
  int,
  jsonText,
  listOf,
  nullable,
  oneOf,
  str,
  text,
  validateRequest,
  type Schema,
} from './request-schema';
import {
  createProjectScopedRegistrar,
  defaultProjectScopedDeps,
  type ProjectCall,
  type ProjectDatabase,
  type ProjectScopedDeps,
} from './project-scoped-ipc';

const DOCUMENT_TYPES = ['MAIN', 'ALTERNATE_DRAFT', 'REVISION_DRAFT', 'EPISODE_SCRIPT', 'CUSTOM'];
const BLOCK_TYPES = [
  'SCENE_HEADING',
  'ACTION',
  'CHARACTER',
  'DIALOGUE',
  'PARENTHETICAL',
  'TRANSITION',
  'SHOT',
  'NOTE',
];
const ENTITY_TYPES = ['CHARACTER', 'LOCATION', 'ASSET', 'PROP', 'SCENE'];
const FORMATS = ['json', 'fountain', 'plain_text'];
const SCOPES = ['CURRENT_SCENE', 'CURRENT_SCRIPT', 'ALL_SCRIPTS'] as const;
const MAX_IMPORT_CHARS = 5 * 1024 * 1024;

const silentLogger: ILogger = {
  trace: () => undefined,
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/** Hash of the serialized blocks: the checksum scheme the version service verifies on restore. */
const versionCodec = {
  serializeBlocks: (blocks: ScriptBlock[]): string =>
    screenplayDocumentCodec.serializeBlocks(blocks),
  computeChecksum: (data: string): string =>
    createHash('sha256').update(data, 'utf8').digest('hex'),
};

function invalid(message: string, field?: string): HairuiboError {
  return new HairuiboError(
    SCRIPT_ERROR_CODES.SCRIPT_BLOCK_INVALID_TYPE,
    message,
    field ? { field } : undefined,
  );
}

function summary(version: ScriptVersion): ScriptVersionSummaryDto {
  let blockCount: number;
  try {
    const parsed: unknown = JSON.parse(version.snapshot);
    blockCount = Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    blockCount = 0;
  }
  return {
    id: version.id,
    documentId: version.documentId,
    versionNumber: version.versionNumber,
    label: version.label,
    reason: version.reason,
    checksum: version.checksum,
    blockCount,
    createdAt: version.createdAt,
  };
}

function fileNameHint(title: string, format: string): string {
  const base =
    title
      // eslint-disable-next-line no-control-regex
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || 'screenplay';
  const extension = format === 'fountain' ? 'fountain' : format === 'json' ? 'json' : 'txt';
  return `${base}${format === 'douyin_submission' ? ' - 抖音送审稿' : ''}.${extension}`;
}

/** Does the entity exist in this Project? (soft references are validated here, not in the engine) */
function entityExists(
  db: ProjectDatabase,
  entityType: string,
  entityId: string,
  projectId: string,
): boolean {
  const queries: Record<string, string | undefined> = {
    CHARACTER: 'SELECT 1 FROM t_character WHERE id = ? AND project_id = ?',
    LOCATION: 'SELECT 1 FROM t_location WHERE id = ? AND project_id = ?',
    ASSET: 'SELECT 1 FROM t_asset WHERE id = ? AND project_id = ? AND deleted_at IS NULL',
    SCENE: 'SELECT 1 FROM t_story_scene WHERE id = ? AND project_id = ? AND deleted_at IS NULL',
  };
  const sql = queries[entityType];
  if (sql === undefined) return false;
  return db.prepare(sql).get(entityId, projectId) !== undefined;
}

/** Register the screenplay channels. Returns a disposer (tests). */
export function registerScreenplayHandlers(
  deps: ProjectScopedDeps = defaultProjectScopedDeps(),
): () => void {
  const registrar = createProjectScopedRegistrar(deps);
  const writes = new Set<string>(SCREENPLAY_WRITE_CHANNELS);

  const handle = <TRequest, TResponse>(
    channel: string,
    schema: Schema,
    run: (call: ProjectCall<TRequest>, script: ScriptService) => Promise<TResponse> | TResponse,
  ): void => {
    registrar.handle<TRequest, TResponse>(channel, schema, { write: writes.has(channel) }, (call) =>
      run(call, new ScriptService(call.db)),
    );
  };

  /**
   * Version restore and import replace every block of a document with NEW block ids, and the
   * block-anchored references cascade-delete with the old blocks. Capture them first and re-attach
   * the ones whose block (same position, same type, identical text) is unchanged, in one
   * transaction; report how many were kept and dropped instead of losing them silently.
   */
  const preservingReferences = <T>(
    db: ProjectDatabase,
    script: ScriptService,
    documentId: string,
    operation: () => T,
  ): { result: T; kept: number; dropped: number } =>
    db.transaction(() => {
      const before = script.listBlocks(documentId);
      const indexOfBlock = new Map(before.map((b, position) => [b.id, position]));
      const anchored = script
        .listReferences(documentId)
        .filter((reference) => reference.blockId !== null);
      const result = operation();
      const after = script.listBlocks(documentId);
      const surviving = new Set(script.listReferences(documentId).map((reference) => reference.id));
      let kept = 0;
      for (const reference of anchored) {
        if (surviving.has(reference.id)) {
          kept += 1;
          continue;
        }
        const position = indexOfBlock.get(reference.blockId as string);
        const old = position === undefined ? undefined : before[position];
        const next = position === undefined ? undefined : after[position];
        if (old === undefined || next === undefined) continue;
        if (old.type !== next.type || old.text !== next.text) continue;
        script.getReferenceRepository().insert({
          documentId,
          blockId: next.id,
          entityType: reference.entityType,
          entityId: reference.entityId,
          ...(reference.startOffset !== null ? { startOffset: reference.startOffset } : {}),
          ...(reference.endOffset !== null ? { endOffset: reference.endOffset } : {}),
          ...(reference.displayText !== null ? { displayText: reference.displayText } : {}),
          ...(reference.metadataJson !== null ? { metadataJson: reference.metadataJson } : {}),
        });
        kept += 1;
      }
      return { result, kept, dropped: anchored.length - kept };
    })();

  const versionServiceFor = (script: ScriptService): ScriptVersionService =>
    new ScriptVersionService(
      script.getVersionRepository(),
      script.getDocumentRepository(),
      script.getBlockRepository(),
      script.getReferenceRepository(),
      versionCodec,
    );

  // ---- Documents ----

  handle(C.DOCUMENT_LIST, { optional: { storyId: id } }, ({ request }, script) => {
    const r = request as unknown as { projectId: string; storyId?: string };
    const records =
      r.storyId === undefined
        ? script.listDocumentsByProject(r.projectId)
        : script.listDocumentsByStory(r.projectId, r.storyId);
    return { records: records.filter((d) => d.status !== 'DELETED') };
  });

  handle(C.DOCUMENT_GET, { required: { documentId: id } }, ({ request }, script) => {
    const r = request as unknown as { projectId: string; documentId: string };
    return script.getDocumentFull(r.documentId, r.projectId);
  });

  handle(
    C.DOCUMENT_CREATE,
    {
      required: { storyId: id, title: str(200) },
      optional: { documentType: oneOf(DOCUMENT_TYPES), metadata: jsonText() },
    },
    ({ request }, script) => {
      const r = request as unknown as {
        projectId: string;
        storyId: string;
        title: string;
        documentType?: 'MAIN';
        metadata?: string;
      };
      try {
        return script.createDocument({
          projectId: r.projectId,
          storyId: r.storyId,
          title: r.title.trim(),
          ...(r.documentType !== undefined ? { documentType: r.documentType } : {}),
          ...(r.metadata !== undefined ? { metadata: r.metadata } : {}),
        });
      } catch (error) {
        // UNIQUE(project, story, type) also counts a deleted document of that type.
        if ((error as { code?: unknown }).code === 'SQLITE_CONSTRAINT_UNIQUE') {
          throw new HairuiboError(
            SCRIPT_ERROR_CODES.SCRIPT_DOCUMENT_ALREADY_EXISTS,
            '该故事已有同类型的剧本（包括已删除的剧本），请选择其他类型',
            { storyId: r.storyId },
          );
        }
        throw error;
      }
    },
  );

  handle(
    C.DOCUMENT_UPDATE,
    {
      required: { documentId: id },
      optional: {
        title: str(200),
        documentType: oneOf(DOCUMENT_TYPES),
        status: oneOf(['ACTIVE', 'ARCHIVED']),
        metadata: nullable(jsonText()),
      },
    },
    ({ request }, script) => {
      const r = request as unknown as {
        projectId: string;
        documentId: string;
        title?: string;
        documentType?: 'MAIN';
        status?: 'ACTIVE';
        metadata?: string | null;
      };
      try {
        return script.updateDocument(r.documentId, r.projectId, {
          ...(r.title !== undefined ? { title: r.title.trim() } : {}),
          ...(r.documentType !== undefined ? { documentType: r.documentType } : {}),
          ...(r.status !== undefined ? { status: r.status } : {}),
          ...(r.metadata !== undefined ? { metadata: r.metadata } : {}),
        });
      } catch (error) {
        if ((error as { code?: unknown }).code === 'SQLITE_CONSTRAINT_UNIQUE') {
          throw new HairuiboError(
            SCRIPT_ERROR_CODES.SCRIPT_DOCUMENT_ALREADY_EXISTS,
            '该故事已有同类型的剧本，不能改成此类型',
            { documentId: r.documentId },
          );
        }
        throw error;
      }
    },
  );

  handle(
    C.DOCUMENT_DELETE,
    { required: { documentId: id, confirm: bool } },
    ({ request }, script) => {
      const r = request as unknown as { projectId: string; documentId: string; confirm: boolean };
      if (r.confirm !== true) throw invalid('删除剧本需要二次确认', 'confirm');
      return { unboundBlocks: script.deleteDocument(r.documentId, r.projectId) };
    },
  );

  // ---- Blocks ----

  handle(
    C.BLOCK_ADD,
    {
      required: { documentId: id, index: int(0, 1_000_000), type: oneOf(BLOCK_TYPES) },
      optional: {
        text: text(),
        sceneId: id,
        attrsJson: jsonText(),
        marksJson: jsonText(),
        metadataJson: jsonText(),
      },
    },
    ({ request }, script) => {
      const r = request as unknown as { projectId: string } & Record<string, unknown>;
      const { projectId, ...input } = r;
      return script.addBlock(projectId, input as never);
    },
  );

  handle(
    C.BLOCK_UPDATE,
    {
      required: { blockId: id },
      optional: {
        index: int(0, 1_000_000),
        type: oneOf(BLOCK_TYPES),
        text: text(),
        sceneId: nullable(id),
        attrsJson: nullable(jsonText()),
        marksJson: nullable(jsonText()),
        metadataJson: nullable(jsonText()),
      },
    },
    ({ request }, script) => {
      const r = request as unknown as { projectId: string; blockId: string } & Record<
        string,
        unknown
      >;
      const { projectId, blockId, ...input } = r;
      return script.updateBlock(blockId, projectId, input);
    },
  );

  handle(C.BLOCK_REMOVE, { required: { blockId: id } }, ({ request }, script) => {
    const r = request as unknown as { projectId: string; blockId: string };
    script.removeBlock(r.blockId, r.projectId);
    return { removed: true };
  });

  handle(
    C.BLOCK_REORDER,
    { required: { documentId: id, orderedBlockIds: listOf(id) } },
    ({ request, db }, script) => {
      const r = request as unknown as {
        projectId: string;
        documentId: string;
        orderedBlockIds: string[];
      };
      script.getDocument(r.documentId, r.projectId);
      const current = script.listBlocks(r.documentId);
      const wanted = new Set(r.orderedBlockIds);
      if (
        wanted.size !== r.orderedBlockIds.length ||
        wanted.size !== current.length ||
        !current.every((b) => wanted.has(b.id))
      ) {
        throw invalid('排序列表必须恰好包含该剧本的全部段落且不能重复', 'orderedBlockIds');
      }
      db.transaction(() => {
        r.orderedBlockIds.forEach((blockId, index) => {
          script.getBlockRepository().update(blockId, { index });
        });
      })();
      return { blocks: script.listBlocks(r.documentId) };
    },
  );

  // ---- References ----

  const checkReferenceShape = (
    script: ScriptService,
    projectId: string,
    documentId: string,
    blockId: string | null | undefined,
    startOffset: number | null | undefined,
    endOffset: number | null | undefined,
  ): void => {
    let block: ScriptBlock | null = null;
    if (blockId !== undefined && blockId !== null) {
      block = script.getBlock(blockId, projectId);
      if (block.documentId !== documentId) {
        throw new HairuiboError(
          SCRIPT_ERROR_CODES.SCRIPT_BLOCK_DOCUMENT_MISMATCH,
          '段落不属于该剧本',
          { blockId },
        );
      }
    }
    if (
      (startOffset === undefined || startOffset === null) !==
      (endOffset === undefined || endOffset === null)
    ) {
      throw invalid('起止位置必须同时提供', 'startOffset');
    }
    if (
      startOffset !== undefined &&
      startOffset !== null &&
      endOffset !== undefined &&
      endOffset !== null
    ) {
      if (block === null) throw invalid('指定文字范围时必须指定段落', 'blockId');
      if (startOffset < 0 || startOffset > endOffset || endOffset > block.text.length) {
        throw invalid('文字范围超出段落内容', 'startOffset');
      }
    }
  };

  handle(
    C.REFERENCE_ADD,
    {
      required: { documentId: id, entityType: oneOf(ENTITY_TYPES), entityId: id },
      optional: {
        blockId: id,
        startOffset: int(0, 10_000_000),
        endOffset: int(0, 10_000_000),
        displayText: str(200),
        metadataJson: jsonText(),
      },
    },
    ({ request, db }, script) => {
      const r = request as unknown as {
        projectId: string;
        documentId: string;
        blockId?: string;
        entityType: string;
        entityId: string;
        startOffset?: number;
        endOffset?: number;
      } & Record<string, unknown>;
      script.getDocument(r.documentId, r.projectId);
      checkReferenceShape(script, r.projectId, r.documentId, r.blockId, r.startOffset, r.endOffset);
      if (r.entityType === 'PROP') {
        throw new HairuiboError(
          SCRIPT_ERROR_CODES.SCRIPT_REFERENCE_INVALID_ENTITY,
          '道具引用暂未开放：道具库尚未建立',
        );
      }
      if (!entityExists(db, r.entityType, r.entityId, r.projectId)) {
        throw new HairuiboError(
          SCRIPT_ERROR_CODES.SCRIPT_REFERENCE_INVALID_ENTITY,
          '被引用的对象不存在或不属于当前项目',
          { entityType: r.entityType },
        );
      }
      const { projectId, ...input } = r;
      return script.addReference(projectId, input as never);
    },
  );

  const referenceOf = (
    script: ScriptService,
    projectId: string,
    referenceId: string,
  ): ScriptReference => {
    const reference = script.getReferenceRepository().findById(referenceId);
    if (reference === null) {
      throw new HairuiboError(DB_ERROR_CODES.RECORD_NOT_FOUND, '引用不存在', { referenceId });
    }
    script.getDocument(reference.documentId, projectId); // the document must belong to this Project
    return reference;
  };

  handle(C.REFERENCE_REMOVE, { required: { referenceId: id } }, ({ request }, script) => {
    const r = request as unknown as { projectId: string; referenceId: string };
    referenceOf(script, r.projectId, r.referenceId);
    script.removeReference(r.referenceId);
    return { removed: true };
  });

  handle(
    C.REFERENCE_UPDATE,
    {
      required: { referenceId: id },
      optional: {
        blockId: nullable(id),
        startOffset: nullable(int(0, 10_000_000)),
        endOffset: nullable(int(0, 10_000_000)),
        displayText: nullable(str(200)),
        metadataJson: nullable(jsonText()),
      },
    },
    ({ request }, script) => {
      const r = request as unknown as {
        projectId: string;
        referenceId: string;
        blockId?: string | null;
        startOffset?: number | null;
        endOffset?: number | null;
      } & Record<string, unknown>;
      const existing = referenceOf(script, r.projectId, r.referenceId);
      const blockId = r.blockId !== undefined ? r.blockId : existing.blockId;
      const start = r.startOffset !== undefined ? r.startOffset : existing.startOffset;
      const end = r.endOffset !== undefined ? r.endOffset : existing.endOffset;
      checkReferenceShape(script, r.projectId, existing.documentId, blockId, start, end);
      const { projectId, referenceId, ...input } = r;
      void projectId;
      return script.updateReference(referenceId, input);
    },
  );

  // ---- Versions ----

  handle(
    C.VERSION_CHECKPOINT,
    { required: { documentId: id }, optional: { label: str(120) } },
    ({ request }, script) => {
      const r = request as unknown as { projectId: string; documentId: string; label?: string };
      return summary(
        versionServiceFor(script).createManualCheckpoint(r.documentId, r.projectId, r.label),
      );
    },
  );

  handle(
    C.VERSION_RESTORE,
    { required: { documentId: id, versionId: id } },
    ({ request, db }, script) => {
      const r = request as unknown as { projectId: string; documentId: string; versionId: string };
      const { result, kept, dropped } = preservingReferences(db, script, r.documentId, () =>
        versionServiceFor(script).restoreVersion(r.versionId, r.documentId, r.projectId),
      );
      return {
        document: result.document,
        blocks: script.listBlocks(r.documentId),
        beforeRestoreVersionId: result.beforeRestoreVersionId,
        referencesKept: kept,
        referencesDropped: dropped,
      };
    },
  );

  handle(C.VERSION_LIST, { required: { documentId: id } }, ({ request }, script) => {
    const r = request as unknown as { projectId: string; documentId: string };
    return { records: script.listVersions(r.documentId, r.projectId).map(summary) };
  });

  // ---- Scene binding / sync / navigator ----

  handle(
    C.SCENE_BIND,
    { required: { blockId: id, sceneId: id }, optional: { rebind: bool } },
    ({ request, db }) => {
      const r = request as unknown as {
        projectId: string;
        blockId: string;
        sceneId: string;
        rebind?: boolean;
      };
      const binding = new SceneBindingService(db);
      return r.rebind === true
        ? binding.rebind(r.blockId, r.sceneId, r.projectId)
        : binding.bind(r.blockId, r.sceneId, r.projectId);
    },
  );

  handle(C.SCENE_UNBIND, { required: { blockId: id } }, ({ request, db }) => {
    const r = request as unknown as { projectId: string; blockId: string };
    return new SceneBindingService(db).unbind(r.blockId, r.projectId);
  });

  handle(C.SCENE_GET_BINDING, { required: { sceneId: id } }, ({ request, db }) => {
    const r = request as unknown as { projectId: string; sceneId: string };
    return new SceneBindingService(db).getSceneBindingSummary(r.sceneId, r.projectId);
  });

  handle(C.SYNC_EVALUATE, { required: { storyId: id } }, ({ request, db }) => {
    const r = request as unknown as { projectId: string; storyId: string };
    return new StoryScriptSyncService(db).evaluateSync(r.projectId, r.storyId);
  });

  // Re-evaluate and apply in Main: the Renderer never supplies the actions to apply.
  handle(C.SYNC_APPLY, { required: { storyId: id } }, ({ request, db }) => {
    const r = request as unknown as { projectId: string; storyId: string };
    return new StoryScriptSyncService(db).sync(r.projectId, r.storyId);
  });

  handle(C.NAVIGATOR_GET_ITEMS, { required: { storyId: id } }, ({ request, db }) => {
    const r = request as unknown as { projectId: string; storyId: string };
    return new SceneNavigatorService(db).getNavigation(r.projectId, r.storyId);
  });

  handle(C.NAVIGATOR_NAVIGATE, { required: { sceneId: id } }, ({ request, db }) => {
    const r = request as unknown as { projectId: string; sceneId: string };
    return { item: new SceneNavigatorService(db).getSceneNavigation(r.sceneId, r.projectId) };
  });

  // ---- Search / replace / metrics (document ownership checked first) ----

  handle(
    C.SEARCH,
    {
      required: { documentId: id, text: str(500), scope: oneOf(SCOPES) },
      optional: {
        caseSensitive: bool,
        wholeWord: bool,
        sceneId: id,
      },
    },
    async ({ request }, script) => {
      const r = request as unknown as {
        projectId: string;
        documentId: string;
        text: string;
        scope: (typeof SCOPES)[number];
        caseSensitive?: boolean;
        wholeWord?: boolean;
        sceneId?: string;
      };
      script.getDocument(r.documentId, r.projectId);
      const service = new SearchReplaceService(script.getBlockRepository(), silentLogger);
      const records = await service.search(r.documentId, {
        text: r.text,
        scope: r.scope,
        ...(r.caseSensitive !== undefined ? { caseSensitive: r.caseSensitive } : {}),
        ...(r.wholeWord !== undefined ? { wholeWord: r.wholeWord } : {}),
        ...(r.sceneId !== undefined ? { sceneId: r.sceneId } : {}),
      });
      return { records };
    },
  );

  handle(
    C.REPLACE,
    {
      required: {
        documentId: id,
        replacementText: text(5000),
        target: {
          label: '对象',
          test: (v) => typeof v === 'object' && v !== null && !Array.isArray(v),
        },
      },
    },
    async ({ request }, script) => {
      const r = request as unknown as {
        projectId: string;
        documentId: string;
        replacementText: string;
        target: Record<string, unknown>;
      };
      script.getDocument(r.documentId, r.projectId);
      const service = new SearchReplaceService(script.getBlockRepository(), silentLogger);
      const target = r.target;
      if (target['kind'] === 'MATCH') {
        const shape: Schema = {
          required: {
            kind: oneOf(['MATCH']),
            blockId: id,
            matchStart: int(0, 10_000_000),
            matchEnd: int(0, 10_000_000),
            expectedText: str(500),
          },
          optional: { scope: oneOf(['ALL_SCRIPTS']) },
        };
        validateRequest(target, shape);
        const block = script.getBlock(target['blockId'] as string, r.projectId);
        const start = target['matchStart'] as number;
        const end = target['matchEnd'] as number;
        if (block.documentId !== r.documentId &&
          (target['scope'] !== 'ALL_SCRIPTS' || script.getDocument(block.documentId, r.projectId).status !== 'ACTIVE')) {
          throw new HairuiboError(
            SCRIPT_ERROR_CODES.SCRIPT_BLOCK_DOCUMENT_MISMATCH,
            '段落不属于该剧本',
            { blockId: block.id },
          );
        }
        if (
          start >= end ||
          end > block.text.length ||
          block.text.slice(start, end) !== target['expectedText']
        ) {
          throw new HairuiboError(
            SCRIPT_ERROR_CODES.SCRIPT_BLOCK_INVALID_INDEX,
            '要替换的文字已发生变化，请重新搜索后再替换',
            { blockId: block.id },
          );
        }
        await service.replace(r.documentId, block.id, start, end, r.replacementText);
        return { count: 1, affectedBlockIds: [block.id] };
      }
      if (target['kind'] === 'ALL') {
        validateRequest(target, {
          required: { kind: oneOf(['ALL']), text: str(500), scope: oneOf(SCOPES) },
          optional: { caseSensitive: bool, wholeWord: bool, sceneId: id },
        });
        return service.replaceAll(r.documentId, {
          text: target['text'] as string,
          scope: target['scope'] as (typeof SCOPES)[number],
          replacementText: r.replacementText,
          ...(target['caseSensitive'] !== undefined
            ? { caseSensitive: target['caseSensitive'] as boolean }
            : {}),
          ...(target['wholeWord'] !== undefined
            ? { wholeWord: target['wholeWord'] as boolean }
            : {}),
          ...(target['sceneId'] !== undefined ? { sceneId: target['sceneId'] as string } : {}),
        });
      }
      throw invalid('替换方式无效', 'target');
    },
  );

  handle(
    C.METRICS_GET,
    { required: { documentId: id }, optional: { currentSceneId: id } },
    async ({ request }, script) => {
      const r = request as unknown as {
        projectId: string;
        documentId: string;
        currentSceneId?: string;
      };
      script.getDocument(r.documentId, r.projectId);
      return new ScriptMetricsService(script.getBlockRepository(), silentLogger).getMetrics(
        r.documentId,
        r.currentSceneId,
      );
    },
  );

  // ---- Import / export (text only) ----

  const importExportFor = (script: ScriptService): ScriptImportExportService =>
    new ScriptImportExportService(
      script.getBlockRepository(),
      script.getDocumentRepository(),
      [new JsonImportAdapter(), new FountainImportAdapter(), new PlainTextImportAdapter()],
      [new JsonExportAdapter(), new FountainExportAdapter(), new PlainTextExportAdapter()],
      versionServiceFor(script),
      silentLogger,
    );

  handle(
    C.IMPORT,
    {
      required: { documentId: id, format: oneOf(FORMATS), content: text(MAX_IMPORT_CHARS) },
      optional: { createCheckpoint: bool },
    },
    ({ request, db }, script) => {
      const r = request as unknown as {
        projectId: string;
        documentId: string;
        format: 'json';
        content: string;
        createCheckpoint?: boolean;
      };
      const { result, kept, dropped } = preservingReferences(db, script, r.documentId, () =>
        importExportFor(script).importDocument(r.documentId, r.projectId, r.content, r.format, {
          createCheckpoint: r.createCheckpoint !== false,
        }),
      );
      return { ...result, referencesKept: kept, referencesDropped: dropped };
    },
  );

  handle(
    C.EXPORT,
    { required: { documentId: id, format: oneOf([...FORMATS, 'douyin_submission']) } },
    ({ request, db }, script) => {
      const r = request as unknown as ScriptExportRequest;
      const document = script.getDocument(r.documentId, r.projectId);
      if (r.format === 'douyin_submission') {
        const work = new WorkLinkService(db).get(r.projectId, document.storyId);
        if (work.category !== 'SHORT_DRAMA') {
          throw new HairuiboError(SCRIPT_ERROR_CODES.SCRIPT_EXPORT_FORMAT_UNSUPPORTED, '抖音送审稿仅用于短剧作品');
        }
        const outline = new OutlineService(db).generateOutlineTree(document.storyId, r.projectId);
        const sceneCast = new SceneCharacterReferenceRepository(db);
        const characters = new CharacterRepository(db);
        const content = renderDouyinSubmission(script.listBlocks(r.documentId), outline, (sceneId) =>
          sceneCast.findByFilter({ projectId: r.projectId, sceneId }).records.flatMap((row) => {
            const character = characters.findByIdAndProject(row.characterId, r.projectId);
            return character ? [character.name] : [];
          }),
        );
        if (!content) {
          throw new HairuiboError(SCRIPT_ERROR_CODES.SCRIPT_EXPORT_FORMAT_UNSUPPORTED, '剧本暂无可导出的正文');
        }
        return { format: r.format, content, fileNameHint: fileNameHint(document.title, r.format) };
      }
      return {
        format: r.format,
        content: importExportFor(script).exportDocument(r.documentId, r.projectId, r.format),
        fileNameHint: fileNameHint(document.title, r.format),
      };
    },
  );

  // ---- AI writing: honest capability answer ----

  handle(C.AI_WRITING_GET_CAPABILITIES, {}, () => ({
    available: false as const,
    reasonCode: 'NOT_IMPLEMENTED' as const,
    reason: '剧本 AI 写作功能暂未开放，当前不会生成或修改任何内容',
    operations: [] as never[],
  }));

  return () => registrar.dispose();
}
