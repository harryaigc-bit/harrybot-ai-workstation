import type Database from 'better-sqlite3';
import type { ILogger } from '@hairuibo/logger';
import { HairuiboError, SCRIPT_ERROR_CODES } from '@hairuibo/error-codes';
import { ScriptBlockRepository } from './script-block-repository';
import type { ScriptBlock } from './types';
export interface BindResult {
  readonly block: ScriptBlock;
  readonly previousSceneId: string | null;
}
export interface UnbindResult {
  readonly block: ScriptBlock;
  readonly unboundSceneId: string | null;
}
export interface SceneBindingSummary {
  readonly sceneId: string;
  readonly projectId: string;
  readonly blocks: ScriptBlock[];
}
export class SceneBindingService {
  private readonly blockRepo: ScriptBlockRepository;
  private readonly db: Database.Database;
  constructor(db: Database.Database, _logger?: ILogger) {
    this.db = db;
    this.blockRepo = new ScriptBlockRepository(db);
  }
  bind(blockId: string, sceneId: string, projectId: string): BindResult {
    const block = this.findBlockInProject(blockId, projectId);
    this.validateSceneInProject(sceneId, projectId);
    if (block.sceneId === sceneId) {
      return { block, previousSceneId: null };
    }
    if (block.sceneId !== null) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_SCENE_ALREADY_BOUND,
        `Block ${blockId} is already bound to scene ${block.sceneId}. Unbind first or use rebind().`,
        { blockId, currentSceneId: block.sceneId, requestedSceneId: sceneId },
      );
    }
    const previousSceneId = block.sceneId;
    const updated = this.blockRepo.update(blockId, { sceneId });
    return { block: updated, previousSceneId };
  }
  rebind(blockId: string, newSceneId: string, projectId: string): BindResult {
    const block = this.findBlockInProject(blockId, projectId);
    this.validateSceneInProject(newSceneId, projectId);
    if (block.sceneId === newSceneId) {
      return { block, previousSceneId: null };
    }
    const previousSceneId = block.sceneId;
    const updated = this.blockRepo.update(blockId, { sceneId: newSceneId });
    return { block: updated, previousSceneId };
  }
  unbind(blockId: string, projectId: string): UnbindResult {
    const block = this.findBlockInProject(blockId, projectId);
    if (block.sceneId === null) {
      return { block, unboundSceneId: null };
    }
    const unboundSceneId = block.sceneId;
    const updated = this.blockRepo.update(blockId, { sceneId: null });
    return { block: updated, unboundSceneId };
  }
  getBlocksForScene(sceneId: string, projectId: string): ScriptBlock[] {
    return this.blockRepo.findByScene(projectId, sceneId);
  }
  getSceneBindingSummary(sceneId: string, projectId: string): SceneBindingSummary {
    this.validateSceneInProject(sceneId, projectId);
    const blocks = this.blockRepo.findByScene(projectId, sceneId);
    return { sceneId, projectId, blocks };
  }
  isSceneBound(sceneId: string, projectId: string): boolean {
    const blocks = this.blockRepo.findByScene(projectId, sceneId);
    return blocks.length > 0;
  }
  getBoundBlocksInDocument(documentId: string): ScriptBlock[] {
    const allBlocks = this.blockRepo.listByDocument(documentId);
    return allBlocks.filter((b) => b.sceneId !== null);
  }
  getUnboundBlocksInDocument(documentId: string): ScriptBlock[] {
    const allBlocks = this.blockRepo.listByDocument(documentId);
    return allBlocks.filter((b) => b.sceneId === null);
  }
  clearBindingsForScene(sceneId: string, projectId: string): number {
    const blocks = this.blockRepo.findByScene(projectId, sceneId);
    for (const block of blocks) {
      this.blockRepo.update(block.id, { sceneId: null });
    }
    return blocks.length;
  }
  clearBindingsForDocument(documentId: string): number {
    const blocks = this.blockRepo.listByDocument(documentId);
    let count = 0;
    for (const block of blocks) {
      if (block.sceneId !== null) {
        this.blockRepo.update(block.id, { sceneId: null });
        count++;
      }
    }
    return count;
  }
  private findBlockInProject(blockId: string, projectId: string): ScriptBlock {
    const row = this.db
      .prepare(
        `SELECT b.* FROM t_script_block b
         INNER JOIN t_script_document d ON b.document_id = d.id
         WHERE b.id = ? AND d.project_id = ?`,
      )
      .get(blockId, projectId) as Record<string, unknown> | undefined;
    if (!row) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_BLOCK_NOT_FOUND,
        `ScriptBlock not found in project: blockId=${blockId}, projectId=${projectId}`,
        { blockId, projectId },
      );
    }
    return {
      id: row['id'] as string,
      documentId: row['document_id'] as string,
      sceneId: row['scene_id'] as string | null,
      index: row['index'] as number,
      type: row['type'] as ScriptBlock['type'],
      text: row['text'] as string,
      attrsJson: row['attrs_json'] as string | null,
      marksJson: row['marks_json'] as string | null,
      metadataJson: row['metadata_json'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }
  private validateSceneInProject(sceneId: string, projectId: string): void {
    const row = this.db
      .prepare(
        `SELECT id FROM t_story_scene WHERE id = ? AND project_id = ? AND deleted_at IS NULL`,
      )
      .get(sceneId, projectId) as Record<string, unknown> | undefined;
    if (!row) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_SCENE_NOT_FOUND_IN_STORY,
        `Scene not found in project: sceneId=${sceneId}, projectId=${projectId}`,
        { sceneId, projectId },
      );
    }
  }
}
