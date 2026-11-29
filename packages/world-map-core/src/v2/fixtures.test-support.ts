import type { BlankTerrainInput, TerrainCommand, TerrainV2Result } from '@hairuibo/shared-types';

export const identity = {
  projectId: '00000000-0000-4000-8000-000000000001',
  worldMapId: '00000000-0000-4000-8000-000000000002',
  documentId: '00000000-0000-4000-8000-000000000003',
};
export function blank(overrides: Partial<BlankTerrainInput> = {}): BlankTerrainInput {
  return {
    schemaVersion: '2.0.0',
    identity,
    regionId: '00000000-0000-4000-8000-000000000004',
    coordinates: {
      frame: 'EAST_NORTH_UP',
      unit: 'METER',
      originEast: 0,
      originNorth: 0,
      spacingEast: 1,
      spacingNorth: 1,
    },
    bounds: { minX: 0, minY: 0, maxX: 2, maxY: 2 },
    baseElevation: 0,
    ...overrides,
  };
}
export function value<T>(result: TerrainV2Result<T>): T {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  return result.value;
}
export function command(
  x: number,
  y: number,
  elevation: number,
  kind: TerrainCommand['kind'] = 'SET_ELEVATION',
): TerrainCommand {
  return { schemaVersion: '2.0.0', identity, kind, samples: [{ x, y }], elevation };
}
