/**
 * Scene Binding Service (M07-10)
 *
 * Manages the bidirectional binding between M06 StoryScene and M07 ScriptBlock.
 *
 * Binding model:
 * - ScriptBlock.sceneId → StoryScene.id (soft reference in t_script_block)
 * - SceneHeading.attrs_json.sceneId → StoryScene.id (embedded in attrs)
 *
 * Rules:
 * - One scene can be bound to multiple blocks (one scene = multiple headings across documents)
 * - One block can be bound to at most one scene
 * - Binding is project-scoped: cross-project binding is forbidden
 * - Unbinding sets sceneId = NULL on the block
 * - When a scene is deleted, all its bindings should be cleared
 *
 * Architecture:
 * - Constructor takes (db: Database.Database, logger?: ILogger)
 * - Creates repositories internally
 * - Cross-domain M06 data accessed via direct SQL (no story-engine dependency)
 * - Wraps errors in HairuiboError with SCRIPT_ERROR_CODES
 */

import type Database from 'better-sqlite3';
import type { ILogger } from '@hairuibo/logger';
import { HairuiboError, SCRIPT_ERROR_CODES } from '@hairuibo/error-codes';
import { ScriptBlockRepository } from './script-block-repository';
import type { ScriptBlock } from './types';

// ============================================================================
// Types
// ============================================================================

/** Result of a bind operation */
export interface BindResult {
  readonly block: ScriptBlock;
  readonly previousSceneId: string | null;
}

/** Result of an unbind operation */
export interface UnbindResult {
  readonly block: ScriptBlock;
  readonly unboundSceneId: string | null;
}

/** Summary of all bindings for a scene */
export interface SceneBindingSummary {
  readonly sceneId: string;
  readonly projectId: string;
  readonly blocks: ScriptBlock[];
}

// ============================================================================
// Service
// ============================================================================

export class SceneBindingService {
  private readonly blockRepo: ScriptBlockRepository;
  private readonly db: Database.Database;

  constructor(db: Database.Database, _logger?: ILogger) {
    this.db = db;
    this.blockRepo = new ScriptBlockRepository(db);
  }

  // ========================================================================
  // Bind / Unbind
  // ========================================================================

  /**
   * Bind a ScriptBlock to a StoryScene.
   *
   * Validates:
   * 1. Block exists and belongs to the specified project
   * 2. Scene exists in the same project (M06 t_story_scene)
   * 3. Block is not already bound to a different scene (use rebind or unbind first)
   *
   * @returns BindResult with updated block and previous sceneId (null if was unbound)
   */
  bind(blockId: string, sceneId: string, projectId: string): BindResult {
    // 1. Validate block exists and belongs to project
    const block = this.findBlockInProject(blockId, projectId);

    // 2. Validate scene exists in same project
    this.validateSceneInProject(sceneId, projectId);

    // 3. Check if already bound to this same scene (idempotent)
    if (block.sceneId === sceneId) {
      return { block, previousSceneId: null };
    }

    // 4. Check if already bound to a different scene
    if (block.sceneId !== null) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_SCENE_ALREADY_BOUND,
        `Block ${blockId} is already bound to scene ${block.sceneId}. Unbind first or use rebind().`,
        { blockId, currentSceneId: block.sceneId, requestedSceneId: sceneId },
      );
    }

    // 5. Perform binding
    const previousSceneId = block.sceneId;
    const updated = this.blockRepo.update(blockId, { sceneId });

    return { block: updated, previousSceneId };
  }

  /**
   * Rebind a ScriptBlock from its current scene to a new scene.
   * Unlike bind(), this allows rebinding even if already bound.
   */
  rebind(blockId: string, newSceneId: string, projectId: string): BindResult {
    // 1. Validate block exists and belongs to project
    const block = this.findBlockInProject(blockId, projectId);

    // 2. Validate new scene exists in same project
    this.validateSceneInProject(newSceneId, projectId);

    // 3. If already bound to same scene, no-op
    if (block.sceneId === newSceneId) {
      return { block, previousSceneId: null };
    }

    // 4. Perform rebinding
    const previousSceneId = block.sceneId;
    const updated = this.blockRepo.update(blockId, { sceneId: newSceneId });

    return { block: updated, previousSceneId };
  }

  /**
   * Unbind a ScriptBlock from its current scene.
   * Sets block.sceneId = NULL.
   *
   * @returns UnbindResult with updated block and the unbound sceneId
   */
  unbind(blockId: string, projectId: string): UnbindResult {
    const block = this.findBlockInProject(blockId, projectId);

    if (block.sceneId === null) {
      // Not bound — idempotent no-op
      return { block, unboundSceneId: null };
    }

    const unboundSceneId = block.sceneId;
    const updated = this.blockRepo.update(blockId, { sceneId: null });

    return { block: updated, unboundSceneId };
  }

  // ========================================================================
  // Query
  // ========================================================================

  /**
   * Get all blocks bound to a specific scene within a project.
   */
  getBlocksForScene(sceneId: string, projectId: string): ScriptBlock[] {
    return this.blockRepo.findByScene(projectId, sceneId);
  }

  /**
   * Get a binding summary for a scene (all bound blocks).
   */
  getSceneBindingSummary(sceneId: string, projectId: string): SceneBindingSummary {
    this.validateSceneInProject(sceneId, projectId);
    const blocks = this.blockRepo.findByScene(projectId, sceneId);
    return { sceneId, projectId, blocks };
  }

  /**
   * Check if a scene has any bound blocks.
   */
  isSceneBound(sceneId: string, projectId: string): boolean {
    const blocks = this.blockRepo.findByScene(projectId, sceneId);
    return blocks.length > 0;
  }

  /**
   * Get all blocks in a document that are bound to any scene.
   */
  getBoundBlocksInDocument(documentId: string): ScriptBlock[] {
    const allBlocks = this.blockRepo.listByDocument(documentId);
    return allBlocks.filter((b) => b.sceneId !== null);
  }

  /**
   * Get all blocks in a document that are NOT bound to any scene.
   */
  getUnboundBlocksInDocument(documentId: string): ScriptBlock[] {
    const allBlocks = this.blockRepo.listByDocument(documentId);
    return allBlocks.filter((b) => b.sceneId === null);
  }

  // ========================================================================
  // Bulk Operations
  // ========================================================================

  /**
   * Clear all bindings for a scene (e.g., when a scene is deleted).
   * Sets sceneId = NULL on all blocks that reference this scene.
   *
   * @returns Number of blocks unbound
   */
  clearBindingsForScene(sceneId: string, projectId: string): number {
    const blocks = this.blockRepo.findByScene(projectId, sceneId);
    for (const block of blocks) {
      this.blockRepo.update(block.id, { sceneId: null });
    }
    return blocks.length;
  }

  /**
   * Clear all bindings for a document.
   * Sets sceneId = NULL on all blocks in the document.
   *
   * @returns Number of blocks unbound
   */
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

  // ========================================================================
  // Internal Helpers
  // ========================================================================

  /**
   * Find a block and validate it belongs to the specified project.
   * Throws SCRIPT_BLOCK_NOT_FOUND if block doesn't exist or doesn't belong to project.
   */
  private findBlockInProject(blockId: string, projectId: string): ScriptBlock {
    // Find block via direct query, then verify project through document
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

    // Map the row using the repository's mapRow pattern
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

  /**
   * Validate that a scene exists in the specified project (M06 t_story_scene).
   * Throws SCRIPT_SCENE_NOT_FOUND_IN_STORY if scene doesn't exist.
   */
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
