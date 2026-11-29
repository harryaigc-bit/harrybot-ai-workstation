import type { TerrainSnapshot, TerrainV2Result } from '@hairuibo/shared-types';
import { planSceneCommand, type SceneCommand } from './scene-commands';
import { buildingInteriors } from './scene-construction';
import { failure } from './terrain-validation';
/** Preserve existing floor/room/furniture identities; removing upper subtrees is explicit. */
export function previewBuildingFloorCount(
  snapshot: TerrainSnapshot,
  id: string,
  count: number,
  floorHeight: number,
  newIds: readonly string[],
  confirmRemoval: boolean,
): TerrainV2Result<TerrainSnapshot> {
  const building = snapshot.scene?.objects.find((o) => o.id === id && o.kind === 'BUILDING');
  if (
    !building ||
    building.geometry.type === 'MODEL' ||
    !Number.isSafeInteger(count) ||
    count < 1 ||
    count > 64 ||
    !Number.isFinite(floorHeight) ||
    floorHeight < 0.4 ||
    floorHeight > 1000
  )
    return failure(
      'INVALID_COMMAND',
      'Select a procedural building and bounded floor count/height',
    );
  const floors =
    snapshot.scene?.objects
      .filter((o) => o.kind === 'FLOOR' && o.parentId === id)
      .sort((a, b) => a.transform.up - b.transform.up) || [];
  if (count < floors.length && confirmRemoval !== true)
    return failure('INVALID_COMMAND', 'Explicitly confirm upper-floor subtree removal');
  for (const floor of floors.slice(0, count)) {
    if (
      floor.geometry.height * floor.transform.scale > floorHeight ||
      snapshot.scene?.objects.some(
        (o) =>
          o.parentId === floor.id &&
          o.kind === 'ROOM' &&
          (o.transform.up + o.geometry.height * o.transform.scale) * floor.transform.scale >
            floorHeight,
      )
    )
      return failure(
        'INVALID_COMMAND',
        'Existing room/floor height exceeds requested spacing; edit its layout explicitly first',
      );
  }
  const updated = { ...building, geometry: { ...building.geometry, height: count * floorHeight } },
    created = buildingInteriors(updated, count, newIds);
  if (!created.ok) return created;
  if (created.value.kind !== 'BATCH') return failure('INVALID_COMMAND', 'Invalid building batch');
  const commands: Exclude<SceneCommand, { kind: 'BATCH' }>[] = [
    { kind: 'PUT_OBJECT', object: updated },
  ];
  for (const floor of floors.slice(count)) commands.push({ kind: 'DELETE_SUBTREE', id: floor.id });
  for (let i = 0; i < count; i++) {
    const existing = floors[i];
    if (existing)
      commands.push({
        kind: 'PUT_OBJECT',
        object: { ...existing, transform: { ...existing.transform, up: i * floorHeight } },
      });
    else {
      const floor = created.value.commands[i * 2 + 1],
        room = created.value.commands[i * 2 + 2];
      if (!floor || !room) return failure('INVALID_COMMAND', 'Missing new floor identifiers');
      commands.push(floor, room);
    }
  }
  return planSceneCommand(snapshot, { kind: 'BATCH', commands });
}
