import type Database from 'better-sqlite3';
import type { ILogger } from '@hairuibo/logger';
import { ScriptBlockRepository } from './script-block-repository';
import { ScriptDocumentRepository } from './script-document-repository';
import type { ScriptBlock } from './types';
import { assertDefined } from '@hairuibo/shared-types';
export type BindingState = 'BOUND' | 'STORY_ONLY' | 'SCRIPT_UNBOUND' | 'CONFLICT';
export interface SceneNavigatorItem {
  readonly sceneId: string;
  readonly sceneTitle: string | null;
  readonly sequenceId: string | null;
  readonly actId: string | null;
  readonly sortOrder: number;
  readonly bindingState: BindingState;
  readonly boundBlocks: readonly ScriptBlock[];
  readonly documentIds: readonly string[];
}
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
interface StorySceneRow {
  readonly id: string;
  readonly projectId: string;
  readonly sequenceId: string;
  readonly title: string | null;
  readonly sortOrder: number;
  readonly actId: string | null;
}
export class SceneNavigatorService {
  private readonly blockRepo: ScriptBlockRepository;
  private readonly docRepo: ScriptDocumentRepository;
  private readonly db: Database.Database;
  constructor(db: Database.Database, _logger?: ILogger) {
    this.db = db;
    this.blockRepo = new ScriptBlockRepository(db);
    this.docRepo = new ScriptDocumentRepository(db);
  }
  getNavigation(projectId: string, storyId: string): SceneNavigatorResult {
    const scenes = this.getScenesForStory(projectId, storyId);
    const sceneIds = new Set(scenes.map((s) => s.id));
    const documents = this.docRepo.findByStory(projectId, storyId);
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
    const items: SceneNavigatorItem[] = [];
    for (const scene of scenes) {
      const blocks = sceneToBlocks.get(scene.id) ?? [];
      const docIds = sceneToDocIds.get(scene.id);
      let bindingState: BindingState;
      if (blocks.length === 0) {
        bindingState = 'STORY_ONLY';
      } else if (docIds && docIds.size > 1) {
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
    items.sort((a, b) => {
      if (a.bindingState === 'SCRIPT_UNBOUND' && b.bindingState !== 'SCRIPT_UNBOUND') return 1;
      if (a.bindingState !== 'SCRIPT_UNBOUND' && b.bindingState === 'SCRIPT_UNBOUND') return -1;
      return a.sortOrder - b.sortOrder;
    });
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
  getSceneNavigation(sceneId: string, projectId: string): SceneNavigatorItem | null {
    const scene = this.getSceneById(sceneId, projectId);
    if (!scene) {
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
  getBoundScenes(projectId: string, storyId: string): SceneNavigatorItem[] {
    const result = this.getNavigation(projectId, storyId);
    return result.items.filter((i) => i.bindingState === 'BOUND');
  }
  getUnboundScenes(projectId: string, storyId: string): SceneNavigatorItem[] {
    const result = this.getNavigation(projectId, storyId);
    return result.items.filter((i) => i.bindingState === 'STORY_ONLY');
  }
  getOrphanedScenes(projectId: string, storyId: string): SceneNavigatorItem[] {
    const result = this.getNavigation(projectId, storyId);
    return result.items.filter((i) => i.bindingState === 'SCRIPT_UNBOUND');
  }
  getConflictingScenes(projectId: string, storyId: string): SceneNavigatorItem[] {
    const result = this.getNavigation(projectId, storyId);
    return result.items.filter((i) => i.bindingState === 'CONFLICT');
  }
  private getScenesForStory(projectId: string, storyId: string): StorySceneRow[] {
    const acts = this.db
      .prepare(
        `SELECT id FROM t_story_act WHERE story_id = ? AND project_id = ? AND deleted_at IS NULL`,
      )
      .all(storyId, projectId) as Record<string, unknown>[];
    const scenes: StorySceneRow[] = [];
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
