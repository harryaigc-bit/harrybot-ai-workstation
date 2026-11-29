import type { TerrainSessionToken, TerrainSnapshot, TerrainV2Result } from '@hairuibo/shared-types';
import {
  restoreTerrain,
  planSceneCommand,
  previewSelectiveRestore,
  previewSlopeConstraint,
  previewControlPointConstraint,
  planTerrainExpansion,
  type SceneCommand,
  type SelectiveRestoreSelection,
  type SlopeConstraintOptions,
  type ControlPointConstraintOptions,
} from '@hairuibo/world-map-core';
import { type BrushSettings, type MapPoint } from './terrain-brush';
import type { UnifiedWorldSession } from './unified-world-session';

export async function proposeWorld(
  session: UnifiedWorldSession,
  token: TerrainSessionToken,
  plan: (snapshot: TerrainSnapshot) => TerrainV2Result<TerrainSnapshot>,
  signal?: AbortSignal,
) {
  const source = await session.snapshot(signal);
  const proposal = session.metrics.run('proposalPlanning', () => plan(source));
  return proposal.ok ? session.restore(token, proposal.value, signal) : proposal;
}
export function brushWorld(
  session: UnifiedWorldSession,
  token: TerrainSessionToken,
  path: readonly MapPoint[],
  settings: BrushSettings,
  signal?: AbortSignal,
) {
  return session.brush(token, path, settings, signal);
}
export function sceneWorldCommand(
  session: UnifiedWorldSession,
  token: TerrainSessionToken,
  command: SceneCommand,
  signal?: AbortSignal,
) {
  return proposeWorld(session, token, (snapshot) => planSceneCommand(snapshot, command), signal);
}
export function precisionWorld(
  session: UnifiedWorldSession,
  token: TerrainSessionToken,
  kind: 'SLOPE' | 'CONTROLS',
  options: SlopeConstraintOptions | ControlPointConstraintOptions,
  signal?: AbortSignal,
) {
  return proposeWorld(
    session,
    token,
    (snapshot) =>
      kind === 'SLOPE'
        ? previewSlopeConstraint(snapshot, options)
        : previewControlPointConstraint(snapshot, options),
    signal,
  );
}
export async function restoreHistoricalWorld(
  session: UnifiedWorldSession,
  revision: number,
  selection?: SelectiveRestoreSelection,
  signal?: AbortSignal,
) {
  const token = session.token(),
    historical = await session.loadSaved(revision);
  if (!selection) return session.restore(token, historical, signal);
  return proposeWorld(
    session,
    token,
    (current) => {
      const proposal = previewSelectiveRestore(current, historical, selection);
      return proposal.ok ? { ok: true as const, value: proposal.value.snapshot } : proposal;
    },
    signal,
  );
}
export function expandWorld(
  session: UnifiedWorldSession,
  token: TerrainSessionToken,
  bounds: import('@hairuibo/shared-types').TerrainIndexBounds,
  signal?: AbortSignal,
) {
  return proposeWorld(
    session,
    token,
    (snapshot) => {
      const reader = restoreTerrain(snapshot);
      if (!reader.ok) return reader;
      const expanded = planTerrainExpansion(reader.value, bounds, { mode: 'FLAT' }, snapshot);
      return expanded.ok
        ? {
            ok: true as const,
            value: { ...expanded.value, ...(snapshot.scene ? { scene: snapshot.scene } : {}) },
          }
        : expanded;
    },
    signal,
  );
}
