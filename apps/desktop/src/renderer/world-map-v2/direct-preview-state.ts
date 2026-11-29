import type { SceneObject, ScenePoint, TerrainReader, WorldMapScene } from '@hairuibo/shared-types';
import { pathLength, resolveObject } from '@hairuibo/world-map-core';
import { directWorldPoints } from './direct-geometry';
import type { DirectSceneState } from './direct-scene-types';
export function directPreviewState(input: {
  scene: WorldMapScene;
  reader: TerrainReader;
  draft: SceneObject | null;
  selected: string | null;
  mode: DirectSceneState['mode'];
  vertex: number | null;
  cursor: ScenePoint | null;
  error: string | null;
}): DirectSceneState {
  const { scene, reader, draft, selected, mode, vertex, cursor, error } = input;
  const object = draft ?? scene.objects.find((candidate) => candidate.id === selected) ?? null;
  const handles = object ? directWorldPoints(scene, object, reader) : [];
  const resolved = object ? resolveObject(scene, object, reader).transform : null;
  return {
    mode,
    objectId: object?.id ?? null,
    selectedVertex: vertex,
    points: handles,
    handles,
    cursor: cursor ? { ...cursor } : null,
    previewObject: draft ? structuredClone(draft) : null,
    pathLength:
      object && resolved ? (pathLength(object) * resolved.scale) / object.transform.scale : 0,
    error,
  };
}
export function directCreationVertex(
  object: SceneObject,
  input: import('./direct-scene-types').DirectPointerInput,
  vertex: number | null,
  pointer: number | null,
  local: (point: ScenePoint) => ScenePoint,
): { vertex: number | null; pointer: number | null } {
  if (
    input.type === 'DOWN' &&
    input.vertexIndex !== undefined &&
    object.geometry.points[input.vertexIndex]
  )
    return { vertex: input.vertexIndex, pointer: input.pointerId };
  if (pointer === input.pointerId && vertex !== null)
    object.geometry.points = object.geometry.points.map((point, i) =>
      i === vertex ? local(input.point) : point,
    );
  return input.type === 'UP' ? { vertex: null, pointer: null } : { vertex, pointer };
}

export function directGestureCurrent(
  session: import('./scene-session-port').SceneSessionPort,
  gesture: import('@hairuibo/shared-types').TerrainSessionToken | null,
  readOnly: boolean,
): boolean {
  const state = session.state(),
    token = state.token;
  return !(
    state.closed ||
    readOnly ||
    (gesture &&
      (token.sessionEpoch !== gesture.sessionEpoch ||
        token.expectedRevision !== gesture.expectedRevision))
  );
}
