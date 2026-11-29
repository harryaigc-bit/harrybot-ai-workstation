import type { BlankTerrainInput, TerrainSampleChange } from '@hairuibo/shared-types';
import { WorldMapDocumentSession } from './document-session';
export const fixtureNames = ['flat', 'ridge', 'valley', 'slope', 'boundaries'] as const;
export type FixtureName = (typeof fixtureNames)[number];
export function independentBlankInput(): BlankTerrainInput {
  return {
    ...fixtureInput(),
    identity: {
      projectId: crypto.randomUUID(),
      worldMapId: crypto.randomUUID(),
      documentId: crypto.randomUUID(),
    },
    regionId: crypto.randomUUID(),
  };
}
export function fixtureInput(): BlankTerrainInput {
  return {
    schemaVersion: '2.0.0',
    identity: {
      projectId: '00000000-0000-4000-8000-000000000001',
      worldMapId: '00000000-0000-4000-8000-000000000002',
      documentId: '00000000-0000-4000-8000-000000000003',
    },
    regionId: '00000000-0000-4000-8000-000000000004',
    coordinates: {
      frame: 'EAST_NORTH_UP',
      unit: 'METER',
      originEast: 0,
      originNorth: 0,
      spacingEast: 1,
      spacingNorth: 1,
    },
    bounds: { minX: -32, minY: -32, maxX: 32, maxY: 32 },
    baseElevation: 0,
  };
}
export function createFixture(name: FixtureName): WorldMapDocumentSession {
  const input = fixtureInput();
  const holes =
    name === 'boundaries'
      ? Array.from({ length: 25 }, (_, i) => ({ x: (i % 5) - 2, y: Math.floor(i / 5) - 2 }))
      : [];
  const result = WorldMapDocumentSession.create({ ...input, noData: holes }, crypto.randomUUID());
  if (!result.ok) throw new Error(result.error.message);
  const session = result.value,
    changes: TerrainSampleChange[] = [];
  for (let y = -32; y <= 32; y++)
    for (let x = -32; x <= 32; x++) {
      if (session.terrain.readSample(x, y).status !== 'VALID') continue;
      const height =
        name === 'flat'
          ? 0
          : name === 'ridge'
            ? 24 * Math.exp(-(((x - y * 0.25) / 10) ** 2))
            : name === 'valley'
              ? -18 * Math.exp(-(((x + Math.sin(y / 10) * 5) / 8) ** 2))
              : name === 'slope'
                ? Math.max(0, Math.min(24, (x + 4) * 3))
                : 10 * Math.sin(x / 12) * Math.cos(y / 14);
      const elevation = Math.fround(height);
      if (elevation !== 0)
        changes.push({
          x,
          y,
          before: { valid: true, elevation: 0 },
          after: { valid: true, elevation },
        });
    }
  const applied = session.applyPatch(session.state().token, {
    schemaVersion: '2.0.0',
    identity: input.identity,
    changes,
  });
  if (!applied.ok) throw new Error(applied.error.message);
  return session;
}
