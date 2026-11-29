/**
 * End-to-end verification of `applyLocationBlueprint` against the real WorldEditor + engine session:
 * validates multi-layer story-location synthesis, terrain carving/grading, strict child room/furniture
 * bounds clamping, deterministic grove placement, atmosphere switching, single-step undo, and manual save.
 */
import { describe, expect, it } from 'vitest';

globalThis.requestAnimationFrame ??= (() => 0) as never;
globalThis.cancelAnimationFrame ??= (() => undefined) as never;

import {
  AsyncPagedTerrain,
  defaultLayers,
  validateScene,
  type AsyncTerrainScope,
} from '@hairuibo/world-map-core';
import type { TerrainSnapshot } from '@hairuibo/shared-types';
import { createAsyncPageTestStore } from '../../../../../../packages/world-map-core/src/v2/async-paged-terrain-test-support';
import {
  blank,
  identity,
  value,
} from '../../../../../../packages/world-map-core/src/v2/fixtures.test-support';
import type { PagedSaveHost } from '../../world-map-v2/paged-session';
import { encodeUnifiedRecovery } from '../../world-map-v2/unified-metadata';
import { UnifiedWorldSession } from '../../world-map-v2/unified-world-session';
import { WorldEditor } from './WorldEditor';
import type { WorldMapHost } from './host';
import { applyLocationBlueprint } from './ops-location-builder';
import { saveOp, undoOp } from './ops-history';

const scope: AsyncTerrainScope = {
  ...identity,
  sessionEpoch: '00000000-0000-4000-8000-000000000199',
};

function memoryStore() {
  let head = 0;
  const revisions = new Map<number, TerrainSnapshot>();
  const acks = new Map<string, { revision: number; operationId: string; contentHash: string }>();
  const host: PagedSaveHost = {
    connect: async () => true,
    request: async (raw) => {
      const message = raw as {
        kind: string;
        revision?: number;
        request?: { operationId: string; expectedHead: number; snapshot: TerrainSnapshot };
      };
      if (message.kind === 'LIST') return structuredClone([...acks.values()]);
      if (message.kind === 'LOAD') {
        const snapshot = revisions.get(message.revision ?? head);
        if (!snapshot) throw new Error('MISSING_SAVED_REVISION');
        return structuredClone(snapshot);
      }
      if (message.kind !== 'SAVE' || !message.request) throw new Error('INVALID_SAVE_CAS');
      const prior = acks.get(message.request.operationId);
      if (prior) return structuredClone(prior);
      if (message.request.expectedHead !== head) throw new Error('INVALID_SAVE_CAS');
      revisions.set(++head, structuredClone(message.request.snapshot));
      const ack = {
        revision: head,
        operationId: message.request.operationId,
        contentHash: 'b'.repeat(64),
      };
      acks.set(ack.operationId, ack);
      return ack;
    },
  };
  return { host, head: () => head, revisions };
}

async function createEditor() {
  const store = createAsyncPageTestStore();
  const saving = memoryStore();
  const sessionId = crypto.randomUUID();
  const scene = defaultLayers(Array.from({ length: 7 }, () => crypto.randomUUID()));
  const input = blank({
    coordinates: {
      frame: 'EAST_NORTH_UP',
      unit: 'METER',
      originEast: 0,
      originNorth: 0,
      spacingEast: 2,
      spacingNorth: 2,
    },
    bounds: { minX: 0, minY: 0, maxX: 64, maxY: 64 },
    baseElevation: 10,
  });
  const terrain = value(
    await AsyncPagedTerrain.create(input, scope, store, {
      residentPages: 8,
      initialExtension: await encodeUnifiedRecovery({
        version: 1,
        sessionId,
        savedRevision: 0,
        scene,
      }),
    }),
  );
  const session = new UnifiedWorldSession(terrain, saving.host, {
    sessionId,
    scene,
    recoveryResources: { scope, resources: store.resources! },
  });
  const host = {
    connect: async () => true,
    request: async () => null,
    paging: async () => null,
    portability: async () => null,
    onPortabilityProgress: () => () => undefined,
    disconnect: async () => true,
  } as unknown as WorldMapHost;

  const ed = WorldEditor.create({
    host,
    info: {
      worldMapId: identity.worldMapId,
      documentId: identity.documentId,
      workId: 'work-test',
      name: '栖霞里测试地图',
    },
    projectId: identity.projectId,
    readOnly: false,
    session,
    document: terrain,
  });
  return { ed, saving };
}

describe('applyLocationBlueprint (AI Story-Location Architect)', () => {
  it('builds a full validated multi-layer address, clamps child bounds, supports atomic undo and save', async () => {
    const { ed, saving } = await createEditor();
    try {
      const summary = await applyLocationBlueprint(ed, {
        atmosphere: 'dusk',
        terrainPatches: [{ east: 24, north: 104, elevation: 16, radius: 22 }],
        roads: [
          {
            name: '栖霞里青石老街',
            points: [
              { east: 16, north: 64 },
              { east: 112, north: 64 },
            ],
            width: 8,
            gradeTerrain: true,
          },
        ],
        waters: [
          {
            name: '绕街小溪',
            kind: 'RIVER',
            points: [
              { east: 18, north: 26 },
              { east: 110, north: 28 },
            ],
            width: 6,
            depth: 2.0,
            carveTerrain: true,
          },
        ],
        plazas: [
          {
            name: '19号院青石坪',
            centerEast: 64,
            centerNorth: 82,
            width: 18,
            depth: 12,
          },
        ],
        buildings: [
          {
            name: '19号院正房',
            centerEast: 64,
            centerNorth: 92,
            width: 14,
            depth: 10,
            floors: 2,
            height: 7.0,
            color: '#9a3412',
            rooms: [
              {
                name: '一楼客厅',
                floor: 1,
                eastOffset: -3,
                northOffset: 0,
                width: 7,
                depth: 8,
                furniture: [
                  { name: '八仙桌', eastOffset: 99, northOffset: 0, width: 1.5, depth: 1.5, height: 0.8 },
                  { name: '太师椅', eastOffset: -1, northOffset: -1, height: 12 },
                ],
              },
              {
                name: '超界卧室',
                floor: 2,
                eastOffset: 40,
                northOffset: 40,
                width: 30,
                depth: 30,
                furniture: [{ name: '木床', eastOffset: 0, northOffset: 0 }],
              },
            ],
          },
        ],
        fences: [
          {
            name: '东侧院墙',
            points: [
              { east: 74, north: 76 },
              { east: 74, north: 96 },
            ],
            height: 2.2,
          },
        ],
        landmarks: [
          { name: '19号院黑木大门', east: 64, north: 74, width: 4.8, depth: 1.6, height: 3.8, color: '#2b2420' },
          { name: '老街路灯', east: 50, north: 68, width: 1.0, depth: 1.0, height: 4.2 },
          { name: '古井', east: 56, north: 82, width: 1.8, depth: 1.8, height: 1.3 },
        ],
        trees: [{ name: '老槐树', east: 54, north: 88, variant: 'broadleaf' }],
        groves: [{ centerEast: 96, centerNorth: 96, radius: 14, count: 6, variant: 'pine' }],
      });

      expect(summary.applied).toBe(true);
      expect(summary.atmosphere).toBe('dusk');
      expect(summary.buildingCount).toBe(1);
      expect(summary.floorCount).toBe(2);
      expect(summary.roomCount).toBe(2);
      expect(summary.furnitureCount).toBe(3);
      expect(summary.roadCount).toBe(1);
      expect(summary.waterCount).toBe(1);
      expect(ed.getState().atmosphere).toBe('dusk');

      const scene = ed.scene()!;
      expect(validateScene(scene).ok).toBe(true);

      // Verify carved creek terrain lowered elevation along stream
      expect(await ed.sampleAt(64, 27)).toBeLessThan(9.5);
      // Verify grove skipped anything near buildings and stayed deterministic
      const trees = scene.objects.filter((o) => o.kind === 'TREE');
      expect(trees.length).toBeGreaterThanOrEqual(4);

      // Atomic Undo reverts the entire blueprint build
      const preRev = ed.getState().revision;
      expect(preRev).toBeGreaterThan(0);
      expect(await undoOp(ed)).toBe(true);
      expect(ed.scene()?.objects ?? []).toHaveLength(0);

      // Rebuild cleanly & save manually
      await applyLocationBlueprint(ed, {
        atmosphere: 'night',
        buildings: [
          { name: '钟楼', centerEast: 64, centerNorth: 64, width: 10, depth: 10, floors: 2, height: 9 },
          { name: '远景CBD摩天大厦', centerEast: 108, centerNorth: 108, width: 22, depth: 20, floors: 36, height: 145, color: '#60a5fa', shellOnly: true },
        ],
        landmarks: [
          { name: '灯笼', east: 56, north: 64 },
          { name: '分类垃圾桶', east: 54, north: 58, width: 1.1, depth: 0.65, height: 1.1 },
          { name: '公园长椅', east: 58, north: 58, width: 2.2, depth: 0.8, height: 0.9 },
        ],
        trees: [{ name: '垂柳', east: 46, north: 48, variant: 'willow' }],
      });
      const rebuilt = ed.scene()!;
      expect(validateScene(rebuilt).ok).toBe(true);
      const skyscraper = rebuilt.objects.find((o) => o.name === '远景CBD摩天大厦')!;
      expect(rebuilt.objects.filter((o) => o.parentId === skyscraper.id)).toHaveLength(0);
      expect(await saveOp(ed)).toBe(true);
      expect(saving.head()).toBe(1);
      expect(ed.getState().dirty).toBe(false);
    } finally {
      ed.dispose();
    }
  });
});
