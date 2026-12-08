import { normalizeTimelinePrecision } from './timeline-precision';
import type Database from 'better-sqlite3';
import { StoryService } from '@hairuibo/story-engine';
import type { PortfolioProductionState } from '@hairuibo/portfolio-domain';
import {
  PortfolioProductionRepository,
  type PersistedPortfolioProduction,
} from './production-repository';
export interface ActRef {
  readonly id: string;
  readonly sortOrder: number;
  readonly sceneIds?: readonly string[];
}
type Division = PortfolioProductionState['divisions'][number];
export function divisionContent(
  state: PortfolioProductionState,
  divisionId: string,
): Readonly<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const [key, value] of Object.entries(state)) {
    if (key === 'divisions' || !Array.isArray(value)) continue;
    const hits = (value as readonly Record<string, unknown>[]).filter(
      (entry) => entry['actOrEpisodeId'] === divisionId,
    ).length;
    if (hits > 0) counts[key] = hits;
  }
  return counts;
}
export const hasDivisionContent = (state: PortfolioProductionState, divisionId: string): boolean =>
  Object.keys(divisionContent(state, divisionId)).length > 0;
export function mergeStructure(
  state: PortfolioProductionState,
  actsByWork: ReadonlyMap<string, readonly ActRef[]>,
  now: string = new Date().toISOString(),
): { readonly state: PortfolioProductionState; readonly changed: boolean } {
  const divisions: Division[] = [];
  for (const work of state.works) {
    const acts = [...(actsByWork.get(work.id) ?? [])].sort(
      (a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id),
    );
    const own = state.divisions.filter((item) => item.workId === work.id);
    const known = new Map(own.filter((item) => !item.detachedAt).map((item) => [item.id, item]));
    const present = new Set<string>();
    for (const act of acts) {
      present.add(act.id);
      divisions.push(
        known.get(act.id) ?? {
          id: act.id,
          projectId: state.projectId,
          workId: work.id,
          kind: work.kind === 'MOVIE' ? 'ACT' : 'EPISODE',
        },
      );
      if (work.kind === 'MOVIE') {
        for (const id of act.sceneIds ?? []) {
          present.add(id);
          divisions.push({
            id,
            projectId: state.projectId,
            workId: work.id,
            kind: 'SCENE',
            parentActId: act.id,
          });
        }
      }
    }
    for (const item of own)
      if (!present.has(item.id) && hasDivisionContent(state, item.id))
        divisions.push(
          item.detachedAt !== undefined
            ? item
            : {
                ...item,
                detachedTitle:
                  item.detachedTitle ??
                  { ACT: '已移除的幕', EPISODE: '已移除的集', SCENE: '已移除的场' }[item.kind],
                detachedAt: now,
              },
        );
  }
  const workIds = new Set(state.works.map((work) => work.id));
  for (const item of state.divisions) if (!workIds.has(item.workId)) divisions.push(item);
  const changed = JSON.stringify(divisions) !== JSON.stringify(state.divisions);
  return { state: changed ? { ...state, divisions } : state, changed };
}
export class PortfolioStructureSync {
  private readonly repository: PortfolioProductionRepository;
  private readonly stories: StoryService;
  constructor(private readonly db: Database.Database) {
    this.repository = new PortfolioProductionRepository(db);
    this.stories = new StoryService(db);
  }
  private merged(stored: PersistedPortfolioProduction): ReturnType<typeof mergeStructure> {
    const acts = new Map<string, ActRef[]>();
    const scenes = new Map<string, string[]>();
    if (stored.state.works.some((work) => work.kind === 'MOVIE')) {
      const rows = this.db
        .prepare(
          `SELECT q.act_id AS actId, s.id
        FROM t_story_sequence q JOIN t_story_scene s ON s.sequence_id = q.id AND s.project_id = q.project_id
        WHERE q.project_id = ? AND q.deleted_at IS NULL AND s.deleted_at IS NULL
        ORDER BY q.act_id, q.sort_order, q.created_at, q.id, s.sort_order, s.created_at, s.id`,
        )
        .all(stored.state.projectId) as { actId: string; id: string }[];
      for (const row of rows) {
        const ids = scenes.get(row.actId) ?? [];
        ids.push(row.id);
        scenes.set(row.actId, ids);
      }
    }
    for (const work of stored.state.works)
      acts.set(
        work.id,
        (this.stories.listActs(work.id).records as readonly ActRef[]).map((act) => ({
          id: act.id,
          sortOrder: act.sortOrder,
          sceneIds: scenes.get(act.id),
        })),
      );
    return mergeStructure(stored.state, acts);
  }
  view(projectId: string): PersistedPortfolioProduction | null {
    const stored = this.repository.load(projectId);
    if (!stored) return null;
    const { state } = this.merged(stored);
    return state === stored.state ? stored : { ...stored, state };
  }
  detach(projectId: string, actId: string, title: string, at = new Date().toISOString()): boolean {
    const stored = this.repository.load(projectId);
    if (!stored) return false;
    const scenes = this.db
      .prepare(
        `SELECT s.id, s.title FROM t_story_scene s
      JOIN t_story_sequence q ON q.id = s.sequence_id AND q.project_id = s.project_id
      WHERE q.project_id = ? AND q.act_id = ? AND q.deleted_at IS NULL AND s.deleted_at IS NULL`,
      )
      .all(projectId, actId) as { id: string; title: string | null }[];
    const titles = new Map(scenes.map((scene) => [scene.id, scene.title]));
    titles.set(actId, title);
    const divisions = stored.state.divisions.map((item) => {
      if (item.detachedAt || !titles.has(item.id) || !hasDivisionContent(stored.state, item.id))
        return item;
      return { ...item, detachedTitle: titles.get(item.id)?.trim() || '未命名', detachedAt: at };
    });
    if (divisions.every((item, index) => item === stored.state.divisions[index])) return false;
    this.repository.save(projectId, { ...stored.state, divisions }, stored.revision);
    return true;
  }
  reconcile(projectId: string): PersistedPortfolioProduction | null {
    const stored = this.repository.load(projectId);
    if (!stored) return null;
    const { state, changed } = this.merged(stored);
    const precisionChanged = normalizeTimelinePrecision(state);
    return changed || precisionChanged
      ? this.repository.save(projectId, state, stored.revision)
      : stored;
  }
}
