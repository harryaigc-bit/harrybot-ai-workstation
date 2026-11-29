/**
 * Story-Script Sync Service (M07-11)
 *
 * Explicit, deterministic, idempotent bidirectional sync between
 * M06 Story scenes and M07 Script blocks.
 *
 * Design Principles:
 * - EXPLICIT: No automatic sync triggers — caller decides when to sync
 * - DETERMINISTIC: Same inputs → same outputs, no hidden state
 * - IDEMPOTENT: Calling sync multiple times produces same result
 * - NO RECURSIVE LOOP: Sync is one-directional per call (evaluate → apply)
 * - TESTABLE: All sync operations return SyncResult with details
 *
 * Sync Flow:
 * 1. evaluateSync(projectId, storyId) → SyncEvaluation
 *    - Compares M06 scenes vs M07 block.sceneId bindings
 *    - Returns list of SyncAction items (BIND/UNBIND/CONFLICT)
 * 2. applySync(evaluation) → SyncResult
 *    - Executes the evaluated actions
 *    - Returns counts of applied/skipped/failed actions
 *
 * Conflict Detection:
 * - CONFLICT: A scene is bound to a block but the scene has been deleted in M06
 * - STORY_ONLY: A scene exists in M06 but has no bound block in M07
 * - SCRIPT_UNBOUND: A block has sceneId but the scene doesn't exist in M06
 *
 * Architecture:
 * - Constructor takes (db: Database.Database, logger?: ILogger)
 * - Uses ScriptBlockRepository and direct SQL for M06 data
 * - Does NOT modify M06 data (only reads M06, writes M07)
 */

import type Database from 'better-sqlite3';
import type { ILogger } from '@hairuibo/logger';
import { ScriptBlockRepository } from './script-block-repository';
import { ScriptDocumentRepository } from './script-document-repository';
import type { ScriptBlock } from './types';
import { assertDefined } from '@hairuibo/shared-types';

// ============================================================================
// Types
// ============================================================================

/** Sync action types */
export type SyncActionType = 'BIND' | 'UNBIND' | 'CONFLICT' | 'NOOP';

/** A single sync action to be evaluated */
export interface SyncAction {
  readonly type: SyncActionType;
  readonly sceneId: string;
  readonly sceneTitle: string | null;
  readonly blockId: string | null;
  readonly blockType: string | null;
  readonly reason: string;
}

/** Result of evaluating sync state */
export interface SyncEvaluation {
  readonly projectId: string;
  readonly storyId: string;
  readonly actions: SyncAction[];
  readonly totalScenes: number;
  readonly totalBindings: number;
  readonly conflictCount: number;
}

/** Result of applying sync actions */
export interface SyncResult {
  readonly applied: number;
  readonly skipped: number;
  readonly failed: number;
  readonly details: SyncActionResult[];
}

/** Result of a single sync action application */
export interface SyncActionResult {
  readonly action: SyncAction;
  readonly success: boolean;
  readonly message: string;
}

/** Scene info from M06 */
interface StorySceneInfo {
  readonly id: string;
  readonly projectId: string;
  readonly title: string | null;
  readonly sequenceId: string;
}

// ============================================================================
// Service
// ============================================================================

export class StoryScriptSyncService {
  private readonly blockRepo: ScriptBlockRepository;
  private readonly docRepo: ScriptDocumentRepository;
  private readonly db: Database.Database;

  constructor(db: Database.Database, _logger?: ILogger) {
    this.db = db;
    this.blockRepo = new ScriptBlockRepository(db);
    this.docRepo = new ScriptDocumentRepository(db);
  }

  // ========================================================================
  // Evaluate Sync
  // ========================================================================

  /**
   * Evaluate the sync state between M06 scenes and M07 blocks.
   *
   * Compares:
   * - All scenes in the story (M06 t_story_scene)
   * - All blocks with sceneId bindings in documents for this story (M07 t_script_block)
   *
   * Returns a SyncEvaluation with actions to apply.
   */
  evaluateSync(projectId: string, storyId: string): SyncEvaluation {
    // 1. Get all documents for this story
    const documents = this.docRepo.findByStory(projectId, storyId);

    // 2. Get all scenes in the story from M06
    const scenes = this.getScenesForStory(projectId, storyId);
    const sceneIds = new Set(scenes.map((s) => s.id));

    // 3. Get all blocks with sceneId bindings across all documents
    const boundBlocks: ScriptBlock[] = [];
    for (const doc of documents) {
      const blocks = this.blockRepo.listByDocument(doc.id);
      boundBlocks.push(...blocks.filter((b) => b.sceneId !== null));
    }

    // Build a map: sceneId → blocks[]
    const sceneToBlocks = new Map<string, ScriptBlock[]>();
    for (const block of boundBlocks) {
      const sid = assertDefined(
        block.sceneId,
        'Expected defined value (block.sceneId) in story-script-sync-service.ts',
      );
      if (!sceneToBlocks.has(sid)) {
        sceneToBlocks.set(sid, []);
      }
      assertDefined(
        sceneToBlocks.get(sid),
        'Expected defined value (sceneToBlocks.get(sid)) in story-script-sync-service.ts',
      ).push(block);
    }

    // 4. Evaluate actions
    const actions: SyncAction[] = [];

    // 4a. Scenes with bindings → check for conflicts
    for (const scene of scenes) {
      const blocks = sceneToBlocks.get(scene.id);
      if (blocks && blocks.length > 0) {
        // Scene exists and has bindings — check for conflicts
        // A conflict would be if a block references a deleted scene (already handled below)
        // For now, bound scenes with valid bindings are NOOP
        for (const block of blocks) {
          actions.push({
            type: 'NOOP',
            sceneId: scene.id,
            sceneTitle: scene.title,
            blockId: block.id,
            blockType: block.type,
            reason: `Scene "${scene.title || scene.id}" is properly bound to block ${block.id}`,
          });
        }
      } else {
        // Scene exists in M06 but has no bound blocks in M07
        actions.push({
          type: 'BIND',
          sceneId: scene.id,
          sceneTitle: scene.title,
          blockId: null,
          blockType: null,
          reason: `Scene "${scene.title || scene.id}" exists in story but has no bound script block`,
        });
      }
    }

    // 4b. Blocks bound to scenes that don't exist in M06 (deleted scenes)
    for (const [sceneId, blocks] of sceneToBlocks) {
      if (!sceneIds.has(sceneId)) {
        for (const block of blocks) {
          actions.push({
            type: 'CONFLICT',
            sceneId,
            sceneTitle: null,
            blockId: block.id,
            blockType: block.type,
            reason: `Block ${block.id} references scene ${sceneId} which no longer exists in the story`,
          });
        }
      }
    }

    const conflictCount = actions.filter((a) => a.type === 'CONFLICT').length;

    return {
      projectId,
      storyId,
      actions,
      totalScenes: scenes.length,
      totalBindings: boundBlocks.length,
      conflictCount,
    };
  }

  // ========================================================================
  // Apply Sync
  // ========================================================================

  /**
   * Apply sync actions from an evaluation.
   *
   * - BIND actions: Currently no-op (cannot auto-create blocks; user must create blocks and bind)
   * - UNBIND actions: Clears sceneId on blocks referencing deleted scenes
   * - CONFLICT actions: Unbinds blocks from deleted scenes (same as UNBIND)
   * - NOOP actions: Skipped
   *
   * @returns SyncResult with counts and details
   */
  applySync(evaluation: SyncEvaluation): SyncResult {
    const details: SyncActionResult[] = [];
    let applied = 0;
    let skipped = 0;
    let failed = 0;

    for (const action of evaluation.actions) {
      switch (action.type) {
        case 'NOOP': {
          skipped++;
          details.push({
            action,
            success: true,
            message: 'No action needed',
          });
          break;
        }

        case 'BIND': {
          // Cannot auto-create blocks — this is informational only
          skipped++;
          details.push({
            action,
            success: true,
            message: 'BIND action requires user to create a script block and bind it to this scene',
          });
          break;
        }

        case 'CONFLICT':
        case 'UNBIND': {
          // Unbind the block from the deleted/invalid scene
          if (action.blockId) {
            try {
              this.blockRepo.update(action.blockId, { sceneId: null });
              applied++;
              details.push({
                action,
                success: true,
                message: `Unbound block ${action.blockId} from ${action.type === 'CONFLICT' ? 'deleted' : 'invalid'} scene ${action.sceneId}`,
              });
            } catch (err) {
              failed++;
              details.push({
                action,
                success: false,
                message: `Failed to unbind block ${action.blockId}: ${err instanceof Error ? err.message : String(err)}`,
              });
            }
          } else {
            skipped++;
            details.push({
              action,
              success: true,
              message: 'No block to unbind',
            });
          }
          break;
        }

        default: {
          skipped++;
          details.push({
            action,
            success: true,
            message: `Unknown action type: ${action.type}`,
          });
        }
      }
    }

    return { applied, skipped, failed, details };
  }

  // ========================================================================
  // Convenience Methods
  // ========================================================================

  /**
   * One-shot sync: evaluate and apply in one call.
   * Only applies CONFLICT/UNBIND actions (safe operations).
   */
  sync(projectId: string, storyId: string): SyncResult {
    const evaluation = this.evaluateSync(projectId, storyId);
    return this.applySync(evaluation);
  }

  /**
   * Get unbound scenes (scenes in M06 that have no bound blocks in M07).
   */
  getUnboundScenes(projectId: string, storyId: string): StorySceneInfo[] {
    const scenes = this.getScenesForStory(projectId, storyId);
    const documents = this.docRepo.findByStory(projectId, storyId);

    // Collect all bound sceneIds
    const boundSceneIds = new Set<string>();
    for (const doc of documents) {
      const blocks = this.blockRepo.listByDocument(doc.id);
      for (const block of blocks) {
        if (block.sceneId) {
          boundSceneIds.add(block.sceneId);
        }
      }
    }

    return scenes.filter((s) => !boundSceneIds.has(s.id));
  }

  /**
   * Get orphaned bindings (blocks bound to scenes that no longer exist in M06).
   */
  getOrphanedBindings(projectId: string, storyId: string): ScriptBlock[] {
    const scenes = this.getScenesForStory(projectId, storyId);
    const sceneIds = new Set(scenes.map((s) => s.id));
    const documents = this.docRepo.findByStory(projectId, storyId);

    const orphaned: ScriptBlock[] = [];
    for (const doc of documents) {
      const blocks = this.blockRepo.listByDocument(doc.id);
      for (const block of blocks) {
        if (block.sceneId && !sceneIds.has(block.sceneId)) {
          orphaned.push(block);
        }
      }
    }

    return orphaned;
  }

  // ========================================================================
  // Internal Helpers
  // ========================================================================

  /**
   * Get all scenes for a story from M06 tables.
   * Uses direct SQL to avoid dependency on story-engine.
   */
  private getScenesForStory(projectId: string, storyId: string): StorySceneInfo[] {
    // Get all acts for the story
    const acts = this.db
      .prepare(
        `SELECT id FROM t_story_act WHERE story_id = ? AND project_id = ? AND deleted_at IS NULL`,
      )
      .all(storyId, projectId) as Record<string, unknown>[];

    const scenes: StorySceneInfo[] = [];

    for (const act of acts) {
      const actId = act['id'] as string;

      // Get all sequences for this act
      const sequences = this.db
        .prepare(
          `SELECT id FROM t_story_sequence WHERE act_id = ? AND project_id = ? AND deleted_at IS NULL`,
        )
        .all(actId, projectId) as Record<string, unknown>[];

      for (const seq of sequences) {
        const sequenceId = seq['id'] as string;

        // Get all scenes for this sequence
        const sceneRows = this.db
          .prepare(
            `SELECT id, title, project_id, sequence_id FROM t_story_scene WHERE sequence_id = ? AND project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC`,
          )
          .all(sequenceId, projectId) as Record<string, unknown>[];

        for (const row of sceneRows) {
          scenes.push({
            id: row['id'] as string,
            projectId: row['project_id'] as string,
            title: row['title'] as string | null,
            sequenceId: row['sequence_id'] as string,
          });
        }
      }
    }

    return scenes;
  }
}
