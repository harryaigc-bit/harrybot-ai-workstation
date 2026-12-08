import type Database from 'better-sqlite3';
import type { ILogger } from '@hairuibo/logger';
import { ScriptBlockRepository } from './script-block-repository';
import { ScriptDocumentRepository } from './script-document-repository';
import type { ScriptBlock } from './types';
import { assertDefined } from '@hairuibo/shared-types';
export type SyncActionType = 'BIND' | 'UNBIND' | 'CONFLICT' | 'NOOP';
export interface SyncAction {
  readonly type: SyncActionType;
  readonly sceneId: string;
  readonly sceneTitle: string | null;
  readonly blockId: string | null;
  readonly blockType: string | null;
  readonly reason: string;
}
export interface SyncEvaluation {
  readonly projectId: string;
  readonly storyId: string;
  readonly actions: SyncAction[];
  readonly totalScenes: number;
  readonly totalBindings: number;
  readonly conflictCount: number;
}
export interface SyncResult {
  readonly applied: number;
  readonly skipped: number;
  readonly failed: number;
  readonly details: SyncActionResult[];
}
export interface SyncActionResult {
  readonly action: SyncAction;
  readonly success: boolean;
  readonly message: string;
}
interface StorySceneInfo {
  readonly id: string;
  readonly projectId: string;
  readonly title: string | null;
  readonly sequenceId: string;
}
export class StoryScriptSyncService {
  private readonly blockRepo: ScriptBlockRepository;
  private readonly docRepo: ScriptDocumentRepository;
  private readonly db: Database.Database;
  constructor(db: Database.Database, _logger?: ILogger) {
    this.db = db;
    this.blockRepo = new ScriptBlockRepository(db);
    this.docRepo = new ScriptDocumentRepository(db);
  }
  evaluateSync(projectId: string, storyId: string): SyncEvaluation {
    const documents = this.docRepo.findByStory(projectId, storyId);
    const scenes = this.getScenesForStory(projectId, storyId);
    const sceneIds = new Set(scenes.map((s) => s.id));
    const boundBlocks: ScriptBlock[] = [];
    for (const doc of documents) {
      const blocks = this.blockRepo.listByDocument(doc.id);
      boundBlocks.push(...blocks.filter((b) => b.sceneId !== null));
    }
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
    const actions: SyncAction[] = [];
    for (const scene of scenes) {
      const blocks = sceneToBlocks.get(scene.id);
      if (blocks && blocks.length > 0) {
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
  sync(projectId: string, storyId: string): SyncResult {
    const evaluation = this.evaluateSync(projectId, storyId);
    return this.applySync(evaluation);
  }
  getUnboundScenes(projectId: string, storyId: string): StorySceneInfo[] {
    const scenes = this.getScenesForStory(projectId, storyId);
    const documents = this.docRepo.findByStory(projectId, storyId);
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
  private getScenesForStory(projectId: string, storyId: string): StorySceneInfo[] {
    const acts = this.db
      .prepare(
        `SELECT id FROM t_story_act WHERE story_id = ? AND project_id = ? AND deleted_at IS NULL`,
      )
      .all(storyId, projectId) as Record<string, unknown>[];
    const scenes: StorySceneInfo[] = [];
    for (const act of acts) {
      const actId = act['id'] as string;
      const sequences = this.db
        .prepare(
          `SELECT id FROM t_story_sequence WHERE act_id = ? AND project_id = ? AND deleted_at IS NULL`,
        )
        .all(actId, projectId) as Record<string, unknown>[];
      for (const seq of sequences) {
        const sequenceId = seq['id'] as string;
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
