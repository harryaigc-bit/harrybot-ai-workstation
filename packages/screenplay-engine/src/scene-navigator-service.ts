/**
 * Scene Navigator Service (M07-12)
 *
 * Provides a fused view of M06 Story + M07 Script state for scene navigation.
 *
 * Each SceneNavigatorItem represents a scene's status across both domains:
 * - BOUND: Scene exists in M06 AND has at least one bound block in M07
 * - STORY_ONLY: Scene exists in M06 but has NO bound blocks in M07
 * - SCRIPT_UNBOUND: Block exists in M07 with sceneId but scene not found in M06
 * - CONFLICT: Scene has conflicting bindings (e.g., bound to blocks in different documents)
 *
 * Use Cases:
 * - Scene navigation panel: show all scenes with their script binding status
 * - Story-Script alignment: identify unbound/orphaned scenes
 * - Scene outline view: navigate between story and script
 *
 * Architecture:
 * - Constructor takes (db: Database.Database, logger?: ILogger)
 * - Reads from both M06 and M07 tables via direct SQL
 * - Read-only service (no mutations)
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

/** Binding state of a scene across Story and Script domains */
export type BindingState = 'BOUND' | 'STORY_ONLY' | 'SCRIPT_UNBOUND' | 'CONFLICT';

/** A single item in the scene navigation list */
export interface SceneNavigatorItem {
  /** M06 scene ID */
  readonly sceneId: string;
  /** M06 scene title */
  readonly sceneTitle: string | null;
  /** M06 sequence ID (parent) */
  readonly sequenceId: string | null;
  /** M06 act ID (grandparent) */
  readonly actId: string | null;
  /** M06 scene sort order */
  readonly sortOrder: number;
  /** Binding state */
  readonly bindingState: BindingState;
  /** Bound script blocks (empty if STORY_ONLY) */
  readonly boundBlocks: readonly ScriptBlock[];
  /** Parent script document IDs that contain bound blocks */
  readonly documentIds: readonly string[];
}

/** Full navigation result */
export interface SceneNavigatorResult {
  readonly projectId: string;
  readonly storyId: string;
  readonly items: SceneNavigatorItem[];
  readonly totalCount: number;
  readonly boundCount: number;
  readonly storyOnlyCount: number;
  readonly scriptUnboundCount: number;
  readonly conflictCount: number;
}

/** Scene info from M06 */
interface StorySceneRow {
  readonly id: string;
  readonly projectId: string;
  readonly sequenceId: string;
  readonly title: string | null;
  readonly sortOrder: number;
  readonly actId: string | null;
}

// ============================================================================
// Service
// ============================================================================

export class SceneNavigatorService {
  private readonly blockRepo: ScriptBlockRepository;
  private readonly docRepo: ScriptDocumentRepository;
  private readonly db: Database.Database;

  constructor(db: Database.Database, _logger?: ILogger) {
    this.db = db;
    this.blockRepo = new ScriptBlockRepository(db);
    this.docRepo = new ScriptDocumentRepository(db);
  }

  // ========================================================================
  // Navigation
  // ========================================================================

  /**
   * Get the full scene navigation for a story.
   * Fuses M06 scene hierarchy with M07 block bindings.
   */
  getNavigation(projectId: string, storyId: string): SceneNavigatorResult {
    // 1. Get all scenes for the story from M06
    const scenes = this.getScenesForStory(projectId, storyId);
    const sceneIds = new Set(scenes.map((s) => s.id));

    // 2. Get all documents for this story
    const documents = this.docRepo.findByStory(projectId, storyId);

    // 3. Build sceneId → blocks map from all documents
    const sceneToBlocks = new Map<string, ScriptBlock[]>();
    const sceneToDocIds = new Map<string, Set<string>>();

    for (const doc of documents) {
      const blocks = this.blockRepo.listByDocument(doc.id);
      for (const block of blocks) {
        if (block.sceneId) {
          if (!sceneToBlocks.has(block.sceneId)) {
            sceneToBlocks.set(block.sceneId, []);
          }
          assertDefined(
            sceneToBlocks.get(block.sceneId),
            'Expected defined value (sceneToBlocks.get(block.sceneId)) in scene-navigator-service.ts',
          ).push(block);

          if (!sceneToDocIds.has(block.sceneId)) {
            sceneToDocIds.set(block.sceneId, new Set());
          }
          assertDefined(
            sceneToDocIds.get(block.sceneId),
            'Expected defined value (sceneToDocIds.get(block.sceneId)) in scene-navigator-service.ts',
          ).add(doc.id);
        }
      }
    }

    // 4. Build navigator items for M06 scenes
    const items: SceneNavigatorItem[] = [];

    for (const scene of scenes) {
      const blocks = sceneToBlocks.get(scene.id) ?? [];
      const docIds = sceneToDocIds.get(scene.id);

      let bindingState: BindingState;
      if (blocks.length === 0) {
        bindingState = 'STORY_ONLY';
      } else if (docIds && docIds.size > 1) {
        // Bound to blocks in multiple documents — potential conflict
        bindingState = 'CONFLICT';
      } else {
        bindingState = 'BOUND';
      }

      items.push({
        sceneId: scene.id,
        sceneTitle: scene.title,
        sequenceId: scene.sequenceId,
        actId: scene.actId,
        sortOrder: scene.sortOrder,
        bindingState,
        boundBlocks: blocks,
        documentIds: docIds ? Array.from(docIds) : [],
      });
    }

    // 5. Add SCRIPT_UNBOUND items for blocks bound to non-existent scenes
    for (const [sceneId, blocks] of sceneToBlocks) {
      if (!sceneIds.has(sceneId)) {
        const docIds = sceneToDocIds.get(sceneId);
        items.push({
          sceneId,
          sceneTitle: null,
          sequenceId: null,
          actId: null,
          sortOrder: -1,
          bindingState: 'SCRIPT_UNBOUND',
          boundBlocks: blocks,
          documentIds: docIds ? Array.from(docIds) : [],
        });
      }
    }

    // 6. Sort: M06 scenes by sortOrder, then SCRIPT_UNBOUND at the end
    items.sort((a, b) => {
      if (a.bindingState === 'SCRIPT_UNBOUND' && b.bindingState !== 'SCRIPT_UNBOUND') return 1;
      if (a.bindingState !== 'SCRIPT_UNBOUND' && b.bindingState === 'SCRIPT_UNBOUND') return -1;
      return a.sortOrder - b.sortOrder;
    });

    // 7. Compute counts
    const boundCount = items.filter((i) => i.bindingState === 'BOUND').length;
    const storyOnlyCount = items.filter((i) => i.bindingState === 'STORY_ONLY').length;
    const scriptUnboundCount = items.filter((i) => i.bindingState === 'SCRIPT_UNBOUND').length;
    const conflictCount = items.filter((i) => i.bindingState === 'CONFLICT').length;

    return {
      projectId,
      storyId,
      items,
      totalCount: items.length,
      boundCount,
      storyOnlyCount,
      scriptUnboundCount,
      conflictCount,
    };
  }

  /**
   * Get navigation items for a specific scene.
   */
  getSceneNavigation(sceneId: string, projectId: string): SceneNavigatorItem | null {
    // Find the scene in M06
    const scene = this.getSceneById(sceneId, projectId);
    if (!scene) {
      // Check if it's a SCRIPT_UNBOUND case
      const blocks = this.blockRepo.findByScene(projectId, sceneId);
      if (blocks.length > 0) {
        const docIds = new Set(blocks.map((b) => b.documentId));
        return {
          sceneId,
          sceneTitle: null,
          sequenceId: null,
          actId: null,
          sortOrder: -1,
          bindingState: 'SCRIPT_UNBOUND',
          boundBlocks: blocks,
          documentIds: Array.from(docIds),
        };
      }
      return null;
    }

    // Get bound blocks
    const blocks = this.blockRepo.findByScene(projectId, sceneId);
    const docIds = new Set(blocks.map((b) => b.documentId));

    let bindingState: BindingState;
    if (blocks.length === 0) {
      bindingState = 'STORY_ONLY';
    } else if (docIds.size > 1) {
      bindingState = 'CONFLICT';
    } else {
      bindingState = 'BOUND';
    }

    return {
      sceneId: scene.id,
      sceneTitle: scene.title,
      sequenceId: scene.sequenceId,
      actId: scene.actId,
      sortOrder: scene.sortOrder,
      bindingState,
      boundBlocks: blocks,
      documentIds: Array.from(docIds),
    };
  }

  /**
   * Get only bound scenes (BOUND state).
   */
  getBoundScenes(projectId: string, storyId: string): SceneNavigatorItem[] {
    const result = this.getNavigation(projectId, storyId);
    return result.items.filter((i) => i.bindingState === 'BOUND');
  }

  /**
   * Get only unbound scenes (STORY_ONLY state).
   */
  getUnboundScenes(projectId: string, storyId: string): SceneNavigatorItem[] {
    const result = this.getNavigation(projectId, storyId);
    return result.items.filter((i) => i.bindingState === 'STORY_ONLY');
  }

  /**
   * Get only orphaned bindings (SCRIPT_UNBOUND state).
   */
  getOrphanedScenes(projectId: string, storyId: string): SceneNavigatorItem[] {
    const result = this.getNavigation(projectId, storyId);
    return result.items.filter((i) => i.bindingState === 'SCRIPT_UNBOUND');
  }

  /**
   * Get only conflicting scenes (CONFLICT state).
   */
  getConflictingScenes(projectId: string, storyId: string): SceneNavigatorItem[] {
    const result = this.getNavigation(projectId, storyId);
    return result.items.filter((i) => i.bindingState === 'CONFLICT');
  }

  // ========================================================================
  // Internal Helpers
  // ========================================================================

  /**
   * Get all scenes for a story from M06 tables.
   * Uses direct SQL to avoid dependency on story-engine.
   */
  private getScenesForStory(projectId: string, storyId: string): StorySceneRow[] {
    // Get all acts for the story
    const acts = this.db
      .prepare(
        `SELECT id FROM t_story_act WHERE story_id = ? AND project_id = ? AND deleted_at IS NULL`,
      )
      .all(storyId, projectId) as Record<string, unknown>[];

    const scenes: StorySceneRow[] = [];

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
            `SELECT id, title, project_id, sequence_id, sort_order FROM t_story_scene WHERE sequence_id = ? AND project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC`,
          )
          .all(sequenceId, projectId) as Record<string, unknown>[];

        for (const row of sceneRows) {
          scenes.push({
            id: row['id'] as string,
            projectId: row['project_id'] as string,
            sequenceId: row['sequence_id'] as string,
            title: row['title'] as string | null,
            sortOrder: row['sort_order'] as number,
            actId,
          });
        }
      }
    }

    return scenes;
  }

  /**
   * Get a single scene by ID from M06.
   */
  private getSceneById(sceneId: string, projectId: string): StorySceneRow | null {
    const row = this.db
      .prepare(
        `SELECT s.id, s.title, s.project_id, s.sequence_id, s.sort_order, seq.act_id
         FROM t_story_scene s
         INNER JOIN t_story_sequence seq ON s.sequence_id = seq.id
         WHERE s.id = ? AND s.project_id = ? AND s.deleted_at IS NULL`,
      )
      .get(sceneId, projectId) as Record<string, unknown> | undefined;

    if (!row) return null;

    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      sequenceId: row['sequence_id'] as string,
      title: row['title'] as string | null,
      sortOrder: row['sort_order'] as number,
      actId: row['act_id'] as string | null,
    };
  }
}
