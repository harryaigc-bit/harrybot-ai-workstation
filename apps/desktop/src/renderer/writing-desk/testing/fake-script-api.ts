/**
 * Stateful stand-in for the Screenplay Engine Preload methods the Writing Desk uses: documents,
 * blocks (every command persists at once), versions. Rules mirrored from the engine: a block's
 * scene must exist, `index` is only a sort key (adding does not shift others), reordering needs
 * exactly the document's blocks, restoring a version keeps the current text as a new version first.
 * Test support only.
 */
import { vi } from 'vitest';
import type {
  ScriptBlockDto,
  ScriptBlockTypeDto,
  ScriptDocumentDto,
  ScriptDocumentTypeDto,
  ScriptVersionSummaryDto,
} from '@hairuibo/ipc-contracts';

const NOW = '2026-10-20T00:00:00.000Z';

function reject(code: string, message: string): Error {
  return new Error(JSON.stringify({ code, message }));
}

export interface ScriptFakeContext {
  readonly projectId: string;
  readonly guardWrite: () => void;
  readonly nextId: (prefix: string) => string;
  readonly sceneExists: (sceneId: string) => boolean;
}

export interface StoredVersion {
  readonly summary: ScriptVersionSummaryDto;
  readonly blocks: readonly ScriptBlockDto[];
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- test helper; the mock shape is the inferred type
export function createScriptFake(context: ScriptFakeContext) {
  const docs: ScriptDocumentDto[] = [];
  const blocks: ScriptBlockDto[] = [];
  const versions: StoredVersion[] = [];

  const doc = (documentId: string): ScriptDocumentDto => {
    const found = docs.find((item) => item.id === documentId);
    if (!found) throw reject('SCRIPT_DOCUMENT_NOT_FOUND', '剧本不存在');
    return found;
  };
  const block = (blockId: string): ScriptBlockDto => {
    const found = blocks.find((item) => item.id === blockId);
    if (!found) throw reject('SCRIPT_BLOCK_NOT_FOUND', '段落不存在');
    return found;
  };
  const sorted = (documentId: string): ScriptBlockDto[] =>
    blocks.filter((item) => item.documentId === documentId).sort((a, b) => a.index - b.index);
  const store = (next: ScriptBlockDto): ScriptBlockDto => {
    blocks[blocks.findIndex((item) => item.id === next.id)] = next;
    return next;
  };
  const checkScene = (sceneId: string | null | undefined): void => {
    if (sceneId && !context.sceneExists(sceneId)) throw reject('SCENE_NOT_FOUND', '场景不存在');
  };
  const checkpoint = (documentId: string, label: string | null, reason: string): StoredVersion => {
    const current = sorted(documentId);
    const summary: ScriptVersionSummaryDto = {
      id: context.nextId('ver'),
      documentId,
      versionNumber: versions.filter((item) => item.summary.documentId === documentId).length + 1,
      label,
      reason,
      checksum: 'x',
      blockCount: current.length,
      createdAt: NOW,
    };
    const stored = { summary, blocks: current.map((item) => ({ ...item })) };
    versions.push(stored);
    return stored;
  };

  const api = {
    listScriptDocuments: vi.fn(async (request: { storyId?: string }) => ({
      records: docs.filter(
        (item) =>
          item.status !== 'DELETED' && (!request.storyId || item.storyId === request.storyId),
      ),
    })),
    getScriptDocument: vi.fn(async (request: { documentId: string }) => ({
      document: doc(request.documentId),
      blocks: sorted(request.documentId),
      references: [],
    })),
    createScriptDocument: vi.fn(
      async (request: { storyId: string; title: string; documentType?: ScriptDocumentTypeDto }) => {
        context.guardWrite();
        const created: ScriptDocumentDto = {
          id: context.nextId('doc'),
          projectId: context.projectId,
          storyId: request.storyId,
          title: request.title,
          documentType: request.documentType ?? 'MAIN',
          schemaVersion: 1,
          contentVersion: 1,
          status: 'ACTIVE',
          currentVersionId: null,
          metadata: null,
          createdAt: NOW,
          updatedAt: NOW,
        };
        docs.push(created);
        return created;
      },
    ),
    addScriptBlock: vi.fn(
      async (request: {
        documentId: string;
        index: number;
        type: ScriptBlockTypeDto;
        text?: string;
        sceneId?: string;
        attrsJson?: string;
      }) => {
        context.guardWrite();
        doc(request.documentId);
        checkScene(request.sceneId);
        const created: ScriptBlockDto = {
          id: context.nextId('blk'),
          documentId: request.documentId,
          sceneId: request.sceneId ?? null,
          index: request.index,
          type: request.type,
          text: request.text ?? '',
          attrsJson: request.attrsJson ?? null,
          marksJson: null,
          metadataJson: null,
          createdAt: NOW,
          updatedAt: NOW,
        };
        blocks.push(created);
        return created;
      },
    ),
    updateScriptBlock: vi.fn(
      async (
        request: { blockId: string } & Partial<
          Pick<ScriptBlockDto, 'type' | 'text' | 'sceneId' | 'attrsJson' | 'index'>
        >,
      ) => {
        context.guardWrite();
        const found = block(request.blockId);
        checkScene(request.sceneId);
        return store({
          ...found,
          ...(request.type !== undefined ? { type: request.type } : {}),
          ...(request.text !== undefined ? { text: request.text } : {}),
          ...(request.sceneId !== undefined ? { sceneId: request.sceneId } : {}),
          ...(request.attrsJson !== undefined ? { attrsJson: request.attrsJson } : {}),
          ...(request.index !== undefined ? { index: request.index } : {}),
        });
      },
    ),
    removeScriptBlock: vi.fn(async (request: { blockId: string }) => {
      context.guardWrite();
      block(request.blockId);
      blocks.splice(
        blocks.findIndex((item) => item.id === request.blockId),
        1,
      );
      return { removed: true };
    }),
    reorderScriptBlocks: vi.fn(
      async (request: { documentId: string; orderedBlockIds: readonly string[] }) => {
        context.guardWrite();
        const current = sorted(request.documentId);
        const wanted = new Set(request.orderedBlockIds);
        if (
          wanted.size !== request.orderedBlockIds.length ||
          wanted.size !== current.length ||
          !current.every((item) => wanted.has(item.id))
        ) {
          throw reject('WD_INVALID', '排序列表必须恰好包含该剧本的全部段落且不能重复');
        }
        request.orderedBlockIds.forEach((id, index) => store({ ...block(id), index }));
        return { blocks: sorted(request.documentId) };
      },
    ),
    listScriptVersions: vi.fn(async (request: { documentId: string }) => ({
      records: versions
        .filter((item) => item.summary.documentId === request.documentId)
        .map((item) => item.summary)
        .reverse(),
    })),
    createScriptCheckpoint: vi.fn(async (request: { documentId: string; label?: string }) => {
      context.guardWrite();
      doc(request.documentId);
      return checkpoint(request.documentId, request.label ?? null, 'MANUAL').summary;
    }),
    restoreScriptVersion: vi.fn(async (request: { documentId: string; versionId: string }) => {
      context.guardWrite();
      const target = versions.find((item) => item.summary.id === request.versionId);
      if (!target) throw reject('SCRIPT_VERSION_NOT_FOUND', '版本不存在');
      const before = checkpoint(request.documentId, null, 'BEFORE_RESTORE');
      for (let index = blocks.length - 1; index >= 0; index -= 1) {
        if (blocks[index]?.documentId === request.documentId) blocks.splice(index, 1);
      }
      for (const old of target.blocks) {
        blocks.push({ ...old, id: context.nextId('blk') });
      }
      return {
        document: doc(request.documentId),
        blocks: sorted(request.documentId),
        beforeRestoreVersionId: before.summary.id,
        referencesKept: 0,
        referencesDropped: 0,
      };
    }),
  };

  /** Adds a MAIN script with these blocks (the engine ids are assigned here). */
  function seedScript(
    storyId: string,
    seeds: readonly {
      type: ScriptBlockTypeDto;
      text?: string;
      sceneId?: string | null;
      attrsJson?: string | null;
    }[],
    title = '剧本',
  ): ScriptDocumentDto {
    const created: ScriptDocumentDto = {
      id: context.nextId('doc'),
      projectId: context.projectId,
      storyId,
      title,
      documentType: 'MAIN',
      schemaVersion: 1,
      contentVersion: 1,
      status: 'ACTIVE',
      currentVersionId: null,
      metadata: null,
      createdAt: NOW,
      updatedAt: NOW,
    };
    docs.push(created);
    seeds.forEach((seed, index) => {
      blocks.push({
        id: context.nextId('blk'),
        documentId: created.id,
        sceneId: seed.sceneId ?? null,
        index,
        type: seed.type,
        text: seed.text ?? '',
        attrsJson: seed.attrsJson ?? null,
        marksJson: null,
        metadataJson: null,
        createdAt: NOW,
        updatedAt: NOW,
      });
    });
    return created;
  }

  return {
    api,
    docs,
    blocks,
    versions,
    seedScript,
    /** Blocks bound to a scene, for the navigator. */
    boundBlocksOf: (sceneId: string): ScriptBlockDto[] =>
      blocks.filter((item) => item.sceneId === sceneId).sort((a, b) => a.index - b.index),
    blocksOf: sorted,
  };
}
