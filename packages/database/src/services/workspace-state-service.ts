/**
 * Workspace State Service — Pre-M14 DEC-03
 *
 * Device-local UI workspace state of the Writing Desk, one JSON document per Work, kept in the
 * application registry (never in a Project database, so it is not cloned, exported, backed up or
 * read by the Director context). The document has a CLOSED shape: only the keys below are accepted,
 * every value is bounded, and it carries no story content and no file path. The Renderer decides
 * what to restore; the backend only stores, merges and clears.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, STORY_ERROR_CODES } from '@hairuibo/error-codes';
import { nowIso } from '../repositories';

/** The approved eight tabs, in order: 故事｜大纲｜剧本｜人物｜世界观｜资料｜时间线｜分析. */
export const WRITING_WORKSPACE_TABS = [
  'story',
  'outline',
  'script',
  'cast',
  'world',
  'assets',
  'timeline',
  'analysis',
] as const;
export type WritingWorkspaceTab = (typeof WRITING_WORKSPACE_TABS)[number];

export interface WritingWorkspaceState {
  readonly tab?: WritingWorkspaceTab;
  /** Selected outline node (an id of the Story Engine); the UI falls back when it no longer exists. */
  readonly nodeId?: string;
  /** Sub-navigation inside a tab: 世界观 (规则 / 阵营), 时间线 (事件 / 角色状态), 资料 filter. */
  readonly subView?: {
    readonly world?: 'rules' | 'factions';
    readonly timeline?: 'events' | 'states';
    readonly assets?: string;
  };
  /** Scroll offset per tab. */
  readonly scroll?: Partial<Record<WritingWorkspaceTab, number>>;
  readonly collapsedPanels?: readonly string[];
  /** Scheme C collapsible navigation. */
  readonly sidebarCollapsed?: boolean;
  readonly focusMode?: boolean;
  readonly commentsPanelOpen?: boolean;
}

export type WritingWorkspacePatch = {
  readonly [K in keyof WritingWorkspaceState]?: WritingWorkspaceState[K] | null;
};

export interface WritingWorkspaceView {
  readonly storyId: string;
  /** Empty object when nothing was saved on this device yet. */
  readonly state: WritingWorkspaceState;
  readonly updatedAt: string | null;
}

const MAX_BYTES = 4096;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const PANEL = /^[a-z0-9-]{1,40}$/;
const SUB_ASSETS = /^[A-Za-z0-9_-]{1,32}$/;

function invalid(field: string): HairuiboError {
  return new HairuiboError(STORY_ERROR_CODES.WD_WORKSPACE_STATE_INVALID, '界面状态不符合要求', {
    field,
  });
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function onlyKeys(value: Record<string, unknown>, allowed: readonly string[], field: string): void {
  for (const key of Object.keys(value))
    if (!allowed.includes(key)) throw invalid(`${field}.${key}`);
}

function bool(field: string, value: unknown): boolean {
  if (typeof value !== 'boolean') throw invalid(field);
  return value;
}

/** Validate a complete state document (the stored form: no nulls). */
export function validateWritingWorkspaceState(value: unknown): WritingWorkspaceState {
  if (!isRecord(value)) throw invalid('state');
  onlyKeys(
    value,
    [
      'tab',
      'nodeId',
      'subView',
      'scroll',
      'collapsedPanels',
      'sidebarCollapsed',
      'focusMode',
      'commentsPanelOpen',
    ],
    'state',
  );
  const out: Record<string, unknown> = {};
  if (value['tab'] !== undefined) {
    if (!(WRITING_WORKSPACE_TABS as readonly unknown[]).includes(value['tab']))
      throw invalid('tab');
    out['tab'] = value['tab'];
  }
  if (value['nodeId'] !== undefined) {
    if (typeof value['nodeId'] !== 'string' || !ID.test(value['nodeId'])) throw invalid('nodeId');
    out['nodeId'] = value['nodeId'];
  }
  if (value['subView'] !== undefined) {
    const sub = value['subView'];
    if (!isRecord(sub)) throw invalid('subView');
    onlyKeys(sub, ['world', 'timeline', 'assets'], 'subView');
    const next: Record<string, unknown> = {};
    if (sub['world'] !== undefined) {
      if (sub['world'] !== 'rules' && sub['world'] !== 'factions') throw invalid('subView.world');
      next['world'] = sub['world'];
    }
    if (sub['timeline'] !== undefined) {
      if (sub['timeline'] !== 'events' && sub['timeline'] !== 'states')
        throw invalid('subView.timeline');
      next['timeline'] = sub['timeline'];
    }
    if (sub['assets'] !== undefined) {
      if (typeof sub['assets'] !== 'string' || !SUB_ASSETS.test(sub['assets']))
        throw invalid('subView.assets');
      next['assets'] = sub['assets'];
    }
    out['subView'] = next;
  }
  if (value['scroll'] !== undefined) {
    const scroll = value['scroll'];
    if (!isRecord(scroll)) throw invalid('scroll');
    onlyKeys(scroll, WRITING_WORKSPACE_TABS, 'scroll');
    const next: Record<string, number> = {};
    for (const [tab, offset] of Object.entries(scroll)) {
      if (
        typeof offset !== 'number' ||
        !Number.isFinite(offset) ||
        offset < 0 ||
        offset > 10_000_000
      ) {
        throw invalid(`scroll.${tab}`);
      }
      next[tab] = offset;
    }
    out['scroll'] = next;
  }
  if (value['collapsedPanels'] !== undefined) {
    const panels = value['collapsedPanels'];
    if (!Array.isArray(panels) || panels.length > 32) throw invalid('collapsedPanels');
    for (const panel of panels)
      if (typeof panel !== 'string' || !PANEL.test(panel)) throw invalid('collapsedPanels');
    out['collapsedPanels'] = [...new Set(panels as string[])];
  }
  for (const key of ['sidebarCollapsed', 'focusMode', 'commentsPanelOpen'] as const) {
    if (value[key] !== undefined) out[key] = bool(key, value[key]);
  }
  return out;
}

export class WorkspaceStateService {
  constructor(private readonly registryDb: Database.Database) {}

  getWriting(projectId: string, storyId: string): WritingWorkspaceView {
    const row = this.registryDb
      .prepare(
        "SELECT state_json, updated_at FROM t_workspace_state WHERE scope = 'WRITING' AND project_id = ? AND story_id = ?",
      )
      .get(projectId, storyId) as { state_json: string; updated_at: string } | undefined;
    if (row === undefined) return { storyId, state: {}, updatedAt: null };
    try {
      return {
        storyId,
        state: validateWritingWorkspaceState(JSON.parse(row.state_json)),
        updatedAt: row.updated_at,
      };
    } catch {
      // A damaged or outdated document is only a lost preference: start from the defaults.
      return { storyId, state: {}, updatedAt: null };
    }
  }

  /** Merge the patch into the stored state; `null` removes a key. Nothing is stored when it is invalid. */
  setWriting(projectId: string, storyId: string, patch: unknown): WritingWorkspaceView {
    if (!isRecord(patch)) throw invalid('state');
    const merged: Record<string, unknown> = { ...this.getWriting(projectId, storyId).state };
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) {
        delete merged[key];
      } else if (
        (key === 'scroll' || key === 'subView') &&
        isRecord(value) &&
        isRecord(merged[key])
      ) {
        const next = { ...merged[key] };
        for (const [inner, innerValue] of Object.entries(value)) {
          if (innerValue === null) delete next[inner];
          else next[inner] = innerValue;
        }
        merged[key] = next;
      } else {
        merged[key] = value;
      }
    }
    const state = validateWritingWorkspaceState(merged);
    const json = JSON.stringify(state);
    if (Buffer.byteLength(json, 'utf8') > MAX_BYTES) throw invalid('state');
    const now = nowIso();
    this.registryDb
      .prepare(
        `INSERT INTO t_workspace_state (scope, project_id, story_id, state_json, updated_at)
         VALUES ('WRITING', ?, ?, ?, ?)
         ON CONFLICT (scope, project_id, story_id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`,
      )
      .run(projectId, storyId, json, now);
    return { storyId, state, updatedAt: now };
  }

  clearWriting(projectId: string, storyId: string): void {
    this.registryDb
      .prepare(
        "DELETE FROM t_workspace_state WHERE scope = 'WRITING' AND project_id = ? AND story_id = ?",
      )
      .run(projectId, storyId);
  }

  /** When a project is deleted its device-local state goes with it. */
  deleteForProject(projectId: string): void {
    this.registryDb.prepare('DELETE FROM t_workspace_state WHERE project_id = ?').run(projectId);
  }
}
