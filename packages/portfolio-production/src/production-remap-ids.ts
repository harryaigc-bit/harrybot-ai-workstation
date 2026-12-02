import { randomUUID } from 'node:crypto';
import type { ProjectLifecycleRemap } from '@hairuibo/project-core';
import { assertPortfolioProductionState } from '@hairuibo/portfolio-domain';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';

const operationMaps = new WeakMap<ProjectLifecycleRemap, Map<string, string>>();
/** One operation-local identity map shared by production, workspace and business drafts. */
export function portfolioRemapIds(remap: ProjectLifecycleRemap): ReadonlyMap<string, string> {
  const existing = operationMaps.get(remap);
  if (existing) return existing;
  const ids = new Map<string, string>();
  for (const row of remap.rows.get('t_portfolio_production') ?? []) {
    if (typeof row['production_json'] !== 'string') invalid();
    const state: unknown = JSON.parse(row['production_json']);
    assertPortfolioProductionState(state, remap.sourceProjectId);
    const owned = [
      ...state.timelines.map((item) => item.id),
      ...state.nodes.map((item) => item.id),
      ...state.segments.map((item) => item.id),
      ...state.promptBindings.map((item) => item.id),
      ...state.characterBindings.map((item) => item.id),
      ...state.shots.map((item) => item.shotId),
      ...state.shotPromptBindings.map((item) => item.id),
      ...state.generationSegments.map((item) => item.generationSegmentId),
      ...state.packageBindings.map((item) => item.id),
      ...(state.sceneSnapshots ?? []).map((snap) => snap.id),
      ...state.results.map((item) => item.resultId),
    ];
    for (const id of owned) {
      if (ids.has(id)) invalid();
      ids.set(id, randomUUID());
    }
  }
  operationMaps.set(remap, ids);
  return ids;
}
function invalid(): never {
  throw new HairuiboError(
    PORTFOLIO_ERROR_CODES.PORTFOLIO_PERSISTENCE_INVALID,
    'Invalid portfolio remap identities.',
  );
}

/** A production scope can point at an outline scene or a legacy act/episode. */
export function remapDivisionId(remap: ProjectLifecycleRemap, id: string): string {
  const scene = remap.id('t_story_scene', id);
  const next = scene === id ? remap.id('t_story_act', id) : scene;
  return typeof next === 'string' ? next : id;
}
