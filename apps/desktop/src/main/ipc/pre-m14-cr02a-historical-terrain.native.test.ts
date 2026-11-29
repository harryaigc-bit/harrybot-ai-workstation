/**
 * Pre-M14 CR-02a — immutable SamplingRecipe + historical Placement snapshots (native)
 *
 * PRODUCTION handlers (project, asset, world map with the real shared session), real SQLite project
 * databases migrated by the production runner, real imported PNG heightmap Assets, real files.
 * Only Electron is faked. Historical selection goes through `terrain-get` (viewMode
 * HISTORICAL_VERSION); recipes are authored through `terrain-normalize` (samplingRecipe).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('electron', async () => (await import('./native-harness')).electronMock);

import { crc32, deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ASSET_CHANNELS,
  PROJECT_CHANNELS,
  WORLD_MAP_CHANNELS as WM,
} from '@hairuibo/ipc-contracts';
import { WORLD_MAP_ERROR_CODES as E } from '@hairuibo/error-codes';
import {
  samplingRecipeBuilderLayout,
  samplingRecipeVertex,
  applyElevationMapping,
} from '@hairuibo/database';
import { registerProjectHandlers } from './project-handlers';
import { registerAssetHandlers } from './asset-handlers';
import { registerWorldMapHandlers } from './world-map-handlers';
import { getActiveProjectRef, getSharedProjectSession } from './project-session-access';
import {
  call,
  callAs,
  chooseFile,
  createProject,
  expectNoLeaks,
  fail,
  harness,
  newBase,
  usePaths,
} from './native-harness';

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** A real grayscale PNG (8 or 16 bit, big-endian samples), width x height. */
function grayPng(width: number, height: number, bitDepth: 8 | 16, seed: number): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = bitDepth;
  ihdr[9] = 0;
  const bytesPerSample = bitDepth / 8;
  const rows: Buffer[] = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * bytesPerSample);
    for (let x = 0; x < width; x++) {
      const sample = (x * 311 + y * 97 + seed * 13) % (bitDepth === 16 ? 65536 : 256);
      if (bitDepth === 16) row.writeUInt16BE(sample, 1 + x * 2);
      else row[1 + x] = sample;
    }
    rows.push(row);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const identityPlacement = {
  contractVersion: '1.0.0',
  origin: { x: 0, y: 0, elevation: 0 },
  rotationDegrees: 0,
  scale: 1,
};
const PLACEMENT_A = {
  contractVersion: '1.0.0',
  origin: { x: 100, y: 200, elevation: 50 },
  rotationDegrees: 90,
  scale: 2,
};
const PLACEMENT_B = {
  contractVersion: '1.0.0',
  origin: { x: -15, y: 42, elevation: -3 },
  rotationDegrees: -37.5,
  scale: 0.5,
};
const PLACEMENT_LIVE = {
  contractVersion: '1.0.0',
  origin: { x: 7.25, y: -8.5, elevation: 9 },
  rotationDegrees: 12.5,
  scale: 3,
};
const MAPPING_1 = {
  minElevationMeters: 0,
  maxElevationMeters: 1200,
  heightmapMinValue: 0,
  heightmapMaxValue: 255,
};
const MAPPING_2 = {
  minElevationMeters: -50,
  maxElevationMeters: 900,
  heightmapMinValue: 0,
  heightmapMaxValue: 255,
};
const MAPPING_LIVE = {
  minElevationMeters: 10,
  maxElevationMeters: 20,
  heightmapMinValue: 0,
  heightmapMaxValue: 255,
};
const RECIPE_1 = {
  sampleSemantics: 'PIXEL_CENTER',
  spacingX: 2,
  spacingZ: 3,
  origin: { x: -10, z: 7 },
  rowAxis: '+Z',
  elevationMapping: MAPPING_1,
};
const RECIPE_2 = {
  sampleSemantics: 'PIXEL_EDGE',
  spacingX: 0.5,
  spacingZ: 1.25,
  origin: { x: 4, z: -6 },
  rowAxis: '-Z',
  elevationMapping: MAPPING_2,
};
const RECIPE_3 = { ...RECIPE_1, spacingX: 10, spacingZ: 10, origin: { x: 0, z: 0 } };

describe('Pre-M14 CR-02a historical terrain state → real services (native)', () => {
  const base = newBase('cr02a-historical');
  let P: string;
  let paths: ReturnType<typeof usePaths>;
  let external: string;
  let counter = 0;
  const db = () => getSharedProjectSession().getDb();
  const count = (table: string): number =>
    (db().prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

  async function importPng(width: number, height: number, depth: 8 | 16 = 8) {
    counter += 1;
    const file = join(external, `height-${counter}.png`);
    writeFileSync(file, grayPng(width, height, depth, counter));
    chooseFile(file);
    const imported = await call(ASSET_CHANNELS.IMPORT, { projectId: P });
    expect(imported.status).toBe('IMPORTED');
    return {
      assetId: imported.assetId as string,
      versionId: imported.storedFile.versionId as string,
      sha256: imported.storedFile.hashSha256 as string,
      sizeBytes: imported.storedFile.sizeBytes as number,
    };
  }
  async function newMap(name: string, width = 4, height = 3, depth: 8 | 16 = 8) {
    const map = await call(WM.WORLD_MAP_CREATE, { projectId: P, name });
    const asset = await importPng(width, height, depth);
    await call(WM.WORLD_MAP_SOURCE_BIND, {
      projectId: P,
      worldMapId: map.id,
      assetId: asset.assetId,
    });
    return { mapId: map.id as string, ...asset };
  }
  const normalize = (mapId: string, expected?: string | null, samplingRecipe?: unknown) =>
    call(WM.WORLD_MAP_TERRAIN_NORMALIZE, {
      projectId: P,
      worldMapId: mapId,
      ...(expected !== undefined ? { expectedCurrentVersionId: expected } : {}),
      ...(samplingRecipe !== undefined ? { samplingRecipe } : {}),
    });
  const setPlacement = (terrainId: string, placement: unknown) =>
    call(WM.WORLD_MAP_TERRAIN_PLACEMENT_SET, { projectId: P, terrainId, placement });
  const live = (terrainId: string) => call(WM.WORLD_MAP_TERRAIN_GET, { projectId: P, terrainId });
  const historical = async (terrainId: string, terrainVersionId: string) =>
    (
      await call(WM.WORLD_MAP_TERRAIN_GET, {
        projectId: P,
        terrainId,
        viewMode: 'HISTORICAL_VERSION',
        terrainVersionId,
      })
    ).historicalView;

  beforeAll(async () => {
    paths = usePaths(base);
    registerProjectHandlers();
    registerAssetHandlers();
    registerWorldMapHandlers();
    external = join(base, 'user-files');
    mkdirSync(external, { recursive: true });
    ({ projectId: P } = await createProject(paths.parent, '历史地形', 'MOVIE'));
  });
  afterAll(async () => {
    await call(PROJECT_CHANNELS.CLOSE).catch(() => undefined);
    expectNoLeaks(base);
  });

  // ---------------------------------------------------------------------------------------
  describe('three versions with different Placement and recipes', () => {
    let mapId: string;
    let terrainId: string;
    let assetId: string;
    let assetVersionId: string;
    const ids: string[] = [];

    beforeAll(async () => {
      ({ mapId, assetId, versionId: assetVersionId } = await newMap('三版本'));
      // v1: no placement stored → explicit identity; recipe 1
      const first = await normalize(mapId, undefined, RECIPE_1);
      terrainId = first.terrain.terrainId;
      ids.push(first.terrain.currentVersion.terrainVersionId);
      // v2 under Placement A; recipe 2 (-Z, other spacing, other mapping)
      await setPlacement(terrainId, PLACEMENT_A);
      const second = await normalize(mapId, ids[0], RECIPE_2);
      ids.push(second.terrain.currentVersion.terrainVersionId);
      // the live state moves on: other placement, other mapping
      await setPlacement(terrainId, PLACEMENT_LIVE);
      await call(WM.WORLD_MAP_ELEVATION_MAPPING_SET, {
        projectId: P,
        terrainId,
        mapping: MAPPING_LIVE,
      });
      // v3 under Placement B; recipe 3
      await setPlacement(terrainId, PLACEMENT_B);
      const third = await normalize(mapId, ids[1], RECIPE_3);
      ids.push(third.terrain.currentVersion.terrainVersionId);
      // later live edits must not reach any snapshot
      await setPlacement(terrainId, PLACEMENT_LIVE);
    });

    it('1/2: every new version stores a Placement snapshot; identity is recorded, not "missing"', async () => {
      const v1 = await historical(terrainId, ids[0]!);
      expect(v1.placement.status).toBe('RECORDED');
      expect(v1.placement.snapshot).toMatchObject({
        capturedAsDefaultIdentity: true,
        placement: identityPlacement,
        terrainVersionId: ids[0],
      });
      // a stored placement is distinguishable from the default identity
      const v2 = await historical(terrainId, ids[1]!);
      expect(v2.placement.snapshot.capturedAsDefaultIdentity).toBe(false);
      expect(v2.terrainVersion.historical).toEqual({
        placementSnapshot: 'RECORDED',
        samplingRecipe: 'RECORDED',
      });
    });

    it('3: a heightmap version stores an exact immutable SamplingRecipe built from the pinned source', async () => {
      const v1 = await historical(terrainId, ids[0]!);
      expect(v1.samplingRecipe.status).toBe('RECORDED');
      const r = v1.samplingRecipe.recipe;
      expect(r).toMatchObject({
        recipeSchemaVersion: '1.0.0',
        source: {
          assetId,
          assetVersionId,
          format: 'PNG',
          bitDepth: 8,
          width: 4,
          height: 3,
        },
        decoder: {
          id: 'png-gray-lossless',
          version: '1.0.0',
          interlace: 'NONE',
          endianness: 'BIG',
        },
        grid: {
          sampleSemantics: 'PIXEL_CENTER',
          columns: 4,
          rows: 3,
          spacingX: 2,
          spacingZ: 3,
          horizontalUnit: 'METER',
          origin: { x: -10, z: 7 },
          columnAxis: '+X',
          rowAxis: '+Z',
        },
        elevation: {
          mapping: MAPPING_1,
          outputFrame: 'TERRAIN_LOCAL_Y',
          verticalDatum: 'TERRAIN_LOCAL_ZERO',
          placementElevationApplied: false,
        },
        noData: { policy: 'NONE' },
      });
      expect(r.source.sha256).toBe(v1.sources[0].sha256);
      expect(r.source.sizeBytes).toBe(v1.sources[0].sizeBytes);
      expect(v1.samplingRecipe.recipeId).toMatch(/^[0-9a-f]{64}$/);
      expect(v1.samplingRecipe.parametersId).toMatch(/^[0-9a-f]{64}$/);
      expect(v1.readiness).toEqual({
        geometryInputsReady: true,
        placementReady: true,
        historicalAppearanceReady: true,
        blockers: [],
      });
    });

    it('4/5/6/7/8/10: each version keeps its OWN Placement and recipe; live edits change none of them', async () => {
      const liveNow = await live(terrainId);
      expect(liveNow.placement).toEqual(PLACEMENT_LIVE);
      expect(liveNow.elevationMapping).toEqual(MAPPING_LIVE);

      const v2 = await historical(terrainId, ids[1]!);
      const v3 = await historical(terrainId, ids[2]!);
      // positive/negative rotation, nonzero east/north/elevation, fractional + non-unit scale: exact
      expect(v2.placement.snapshot.placement).toEqual(PLACEMENT_A);
      expect(v3.placement.snapshot.placement).toEqual(PLACEMENT_B);
      // recipes keep their original geometry inputs, independent of the live mapping and Placement
      expect(v2.samplingRecipe.recipe.elevation.mapping).toEqual(MAPPING_2);
      expect(v2.samplingRecipe.recipe.grid).toMatchObject({ rowAxis: '-Z', spacingX: 0.5 });
      expect(v3.samplingRecipe.recipe.elevation.mapping).toEqual(MAPPING_1);
      expect(v3.samplingRecipe.recipe.grid).toMatchObject({ spacingX: 10, spacingZ: 10 });
      expect(v2.samplingRecipe.recipeId).not.toBe(v3.samplingRecipe.recipeId);
      // historical Placement elevation was NOT folded into the recipe mapping
      expect(v2.samplingRecipe.recipe.elevation.placementElevationApplied).toBe(false);
      expect(JSON.stringify(v2.samplingRecipe.recipe)).not.toContain('"elevation":50');
    });

    it('9/21: selecting history is read-only and deterministic: no pointer move, no drift', async () => {
      const before = await live(terrainId);
      const placementRow = db()
        .prepare('SELECT placement_json FROM t_terrain WHERE id = ?')
        .get(terrainId);
      const first = await historical(terrainId, ids[1]!);
      for (let i = 0; i < 6; i++) {
        for (const id of ids) await historical(terrainId, id);
      }
      expect(await historical(terrainId, ids[1]!)).toEqual(first);
      const after = await live(terrainId);
      expect(after).toEqual(before);
      expect(after.currentVersion.terrainVersionId).toBe(ids[2]);
      expect(
        db().prepare('SELECT placement_json FROM t_terrain WHERE id = ?').get(terrainId),
      ).toEqual(placementRow);
      // the historical selection is carried next to, not instead of, the live descriptor
      const both = await call(WM.WORLD_MAP_TERRAIN_GET, {
        projectId: P,
        terrainId,
        viewMode: 'HISTORICAL_VERSION',
        terrainVersionId: ids[0],
      });
      expect(both.placement).toEqual(PLACEMENT_LIVE);
      expect(both.historicalView.viewMode).toBe('HISTORICAL_VERSION');
    });

    it('the version list carries cheap availability flags and the default read has no historicalView', async () => {
      const descriptor = await live(terrainId);
      expect(descriptor.historicalView).toBeUndefined();
      expect(descriptor.versions.map((v: any) => v.historical)).toEqual([
        { placementSnapshot: 'RECORDED', samplingRecipe: 'RECORDED' },
        { placementSnapshot: 'RECORDED', samplingRecipe: 'RECORDED' },
        { placementSnapshot: 'RECORDED', samplingRecipe: 'RECORDED' },
      ]);
    });

    it('12: the stored -Z recipe maps source rows as origin.z − r·spacingZ, and the builder layout reverses rows', async () => {
      const recipe = (await historical(terrainId, ids[1]!)).samplingRecipe.recipe;
      expect(samplingRecipeVertex(recipe, 0, 0)).toEqual({ x: 4, z: -6 });
      expect(samplingRecipeVertex(recipe, 3, 2)).toEqual({ x: 4 + 3 * 0.5, z: -6 - 2 * 1.25 });
      const layout = samplingRecipeBuilderLayout(recipe);
      expect(layout.rowsReversed).toBe(true);
      expect(layout.originZ).toBe(-6 - (3 - 1) * 1.25);
      // every source row lands on the builder row whose positive-Z position equals its recipe z
      for (let r = 0; r < 3; r++) {
        expect(layout.originZ + layout.builderRowOf(r) * layout.spacingZ).toBeCloseTo(
          samplingRecipeVertex(recipe, 0, r).z,
          12,
        );
      }
    });

    it('elevation mapping of the stored recipe is the snapshot (not the live mapping)', async () => {
      const recipe = (await historical(terrainId, ids[1]!)).samplingRecipe.recipe;
      expect(applyElevationMapping(recipe.elevation.mapping, 255)).toBe(900);
      expect(applyElevationMapping(recipe.elevation.mapping, 0)).toBe(-50);
      expect(applyElevationMapping(MAPPING_LIVE, 255)).toBe(20);
    });

    it('20 (close/reopen): everything is identical after the project is closed and opened again', async () => {
      const views = [];
      for (const id of ids) views.push(await historical(terrainId, id));
      await call(PROJECT_CHANNELS.CLOSE);
      await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
      for (const [index, id] of ids.entries()) {
        expect(await historical(terrainId, id)).toEqual(views[index]);
      }
    });

    it('unknown version → structured TERRAIN_VERSION_NOT_FOUND; request shape is exact', async () => {
      const missing = await fail(
        WM.WORLD_MAP_TERRAIN_GET,
        call(WM.WORLD_MAP_TERRAIN_GET, {
          projectId: P,
          terrainId,
          viewMode: 'HISTORICAL_VERSION',
          terrainVersionId: 'no-such-version',
        }),
      );
      expect(missing.code).toBe(E.TERRAIN_VERSION_NOT_FOUND);
      for (const bad of [
        { viewMode: 'HISTORICAL_VERSION' },
        { viewMode: 'CURRENT_LIVE', terrainVersionId: ids[0] },
        { terrainVersionId: ids[0] },
        { viewMode: 'PREVIEW' },
      ]) {
        const error = await fail(
          WM.WORLD_MAP_TERRAIN_GET,
          call(WM.WORLD_MAP_TERRAIN_GET, { projectId: P, terrainId, ...bad }),
        );
        expect(error.code).toBe(E.WORLD_MAP_IPC_REQUEST_INVALID);
      }
      // a version of another terrain/project is not selectable through this terrain
      const other = await newMap('另一张');
      const otherTerrain = (await normalize(other.mapId, undefined, RECIPE_1)).terrain;
      const foreign = await fail(
        WM.WORLD_MAP_TERRAIN_GET,
        call(WM.WORLD_MAP_TERRAIN_GET, {
          projectId: P,
          terrainId,
          viewMode: 'HISTORICAL_VERSION',
          terrainVersionId: otherTerrain.currentVersion.terrainVersionId,
        }),
      );
      expect(foreign.code).toBe(E.TERRAIN_VERSION_NOT_FOUND);
    });

    it('invalid sender is refused for the historical read', async () => {
      const error = await fail(
        WM.WORLD_MAP_TERRAIN_GET,
        callAs(harness.untrusted, WM.WORLD_MAP_TERRAIN_GET, {
          projectId: P,
          terrainId,
          viewMode: 'HISTORICAL_VERSION',
          terrainVersionId: ids[0],
        }),
      );
      expect(error.code).toBe(E.WORLD_MAP_IPC_SENDER_INVALID);
    });

    it('23: a read-only session reads history but cannot author versions, recipes or placements', async () => {
      await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P, readOnly: true });
      try {
        expect(getActiveProjectRef()).toMatchObject({ readOnly: true });
        expect((await historical(terrainId, ids[1]!)).placement.snapshot.placement).toEqual(
          PLACEMENT_A,
        );
        const rows = count('t_terrain_version_sampling_recipe');
        for (const attempt of [
          normalize(mapId, ids[2], RECIPE_1),
          setPlacement(terrainId, PLACEMENT_A),
        ]) {
          const error = await fail('write', attempt);
          expect(error.code).toBe(E.WORLD_MAP_READ_ONLY);
        }
        expect(count('t_terrain_version_sampling_recipe')).toBe(rows);
      } finally {
        await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P, readOnly: false });
      }
    });

    it('15: replacing the source asset never redirects a historical pin to the new bytes', async () => {
      counter += 1;
      const file = join(external, `replacement-${counter}.png`);
      writeFileSync(file, grayPng(4, 3, 8, 99));
      chooseFile(file);
      const replaced = await call(ASSET_CHANNELS.REPLACE, { projectId: P, assetId });
      expect(replaced.status).toBe('REPLACED');
      const newVersionId = replaced.storedFile.versionId as string;
      expect(newVersionId).not.toBe(assetVersionId);
      const asset = await call(ASSET_CHANNELS.GET, { projectId: P, assetId });
      expect(asset.currentVersionId).toBe(newVersionId);

      for (const id of ids) {
        const view = await historical(terrainId, id);
        expect(view.sources[0]).toMatchObject({
          assetVersionId,
          availability: 'AVAILABLE',
        });
        expect(view.samplingRecipe.recipe.source.assetVersionId).toBe(assetVersionId);
        expect(view.readiness.geometryInputsReady).toBe(true);
      }
    });
  });

  // ---------------------------------------------------------------------------------------
  describe('16-bit heightmaps', () => {
    it('11: a PNG16 recipe is big-endian, spans 0..65535 and refuses the 8-bit mapping range', async () => {
      const { mapId } = await newMap('十六位', 5, 5, 16);
      const bad = await fail('normalize', normalize(mapId, undefined, RECIPE_1));
      expect(bad.code).toBe(E.TERRAIN_SAMPLING_RECIPE_INVALID);
      // the failed attempt left nothing behind
      expect(
        (await call(WM.WORLD_MAP_RENDERER_LOAD, { projectId: P, worldMapId: mapId })).terrain,
      ).toBeNull();

      const mapping16 = { ...MAPPING_1, heightmapMaxValue: 65535 };
      const ok = await normalize(mapId, undefined, { ...RECIPE_1, elevationMapping: mapping16 });
      const view = await historical(
        ok.terrain.terrainId,
        ok.terrain.currentVersion.terrainVersionId,
      );
      expect(view.samplingRecipe.recipe.source.bitDepth).toBe(16);
      expect(view.samplingRecipe.recipe.decoder.endianness).toBe('BIG');
      // 0x1234 big-endian is 4660; reading the same bytes little-endian (0x3412 = 13330) is a different height
      const asBigEndian = 0x12 * 256 + 0x34;
      const asLittleEndian = 0x34 * 256 + 0x12;
      expect(asBigEndian).not.toBe(asLittleEndian);
      expect(
        applyElevationMapping(view.samplingRecipe.recipe.elevation.mapping, asBigEndian),
      ).not.toBe(
        applyElevationMapping(view.samplingRecipe.recipe.elevation.mapping, asLittleEndian),
      );
    });
  });

  // ---------------------------------------------------------------------------------------
  describe('validation, atomicity and backward compatibility', () => {
    it('17: malformed or unsupported recipe parameters fail safely and name the problem', async () => {
      const { mapId } = await newMap('非法配方');
      const recipeRows = count('t_terrain_version_sampling_recipe');
      const versionRows = count('t_terrain_version');
      const attempts: Array<[string, Record<string, unknown>]> = [
        ['negative spacing', { ...RECIPE_1, spacingX: -1 }],
        ['zero spacing', { ...RECIPE_1, spacingZ: 0 }],
        ['NaN spacing', { ...RECIPE_1, spacingX: Number.NaN }],
        ['unknown semantics', { ...RECIPE_1, sampleSemantics: 'PIXEL_CORNER' }],
        ['unknown row axis', { ...RECIPE_1, rowAxis: '+X' }],
        [
          'bad mapping',
          { ...RECIPE_1, elevationMapping: { ...MAPPING_1, maxElevationMeters: -5 } },
        ],
        [
          'wrong raw range',
          { ...RECIPE_1, elevationMapping: { ...MAPPING_1, heightmapMaxValue: 65535 } },
        ],
        ['infinite origin', { ...RECIPE_1, origin: { x: 0, z: 1e12 } }],
      ];
      for (const [label, authoring] of attempts) {
        const error = await fail('normalize', normalize(mapId, undefined, authoring));
        expect(
          [E.TERRAIN_SAMPLING_RECIPE_INVALID, E.WORLD_MAP_IPC_REQUEST_INVALID],
          label,
        ).toContain(error.code);
      }
      // unknown extra keys and client-supplied source identity are refused by the exact request shape
      for (const extra of [{ source: { assetId: 'x' } }, { grid: {} }, { decoder: {} }]) {
        const error = await fail(
          'normalize',
          normalize(mapId, undefined, { ...RECIPE_1, ...extra }),
        );
        expect(error.code).toBe(E.WORLD_MAP_IPC_REQUEST_INVALID);
      }
      expect(count('t_terrain_version_sampling_recipe')).toBe(recipeRows);
      expect(count('t_terrain_version')).toBe(versionRows);
    });

    it('a recipe whose expected source is not the pinned source is refused (other asset / version / hash)', async () => {
      const mine = await newMap('来源校验');
      const stranger = await importPng(4, 3);
      const real = {
        assetId: mine.assetId,
        assetVersionId: mine.versionId,
        sha256: '0'.repeat(64),
        sizeBytes: 1,
      };
      for (const expectedSource of [
        { ...real, assetId: stranger.assetId, assetVersionId: stranger.versionId },
        { ...real, assetVersionId: stranger.versionId },
        real, // right asset and version but another hash / size
      ]) {
        const error = await fail(
          'normalize',
          normalize(mine.mapId, undefined, { ...RECIPE_1, expectedSource }),
        );
        expect(error.code).toBe(E.TERRAIN_SAMPLING_RECIPE_SOURCE_MISMATCH);
      }
      expect(
        (await call(WM.WORLD_MAP_RENDERER_LOAD, { projectId: P, worldMapId: mine.mapId })).terrain,
      ).toBeNull();
    });

    it('an expectedSource that equals the pin is accepted and changes nothing', async () => {
      const mine = await newMap('来源确认');
      const result = await normalize(mine.mapId, undefined, {
        ...RECIPE_1,
        expectedSource: {
          assetId: mine.assetId,
          assetVersionId: mine.versionId,
          sha256: mine.sha256,
          sizeBytes: mine.sizeBytes,
        },
      });
      const view = await historical(
        result.terrain.terrainId,
        result.terrain.currentVersion.terrainVersionId,
      );
      expect(view.samplingRecipe.recipe.source).toMatchObject({
        assetId: mine.assetId,
        assetVersionId: mine.versionId,
        sha256: mine.sha256,
        sizeBytes: mine.sizeBytes,
      });
    });

    it('a live placement that no longer validates does not break normalization; the version has no Placement record', async () => {
      const { mapId } = await newMap('坏放置');
      const first = await normalize(mapId, undefined, RECIPE_1);
      const terrainId = first.terrain.terrainId as string;
      // corrupt the LIVE value directly (what an old or hand-edited project could contain)
      db()
        .prepare('UPDATE t_terrain SET placement_json = ? WHERE id = ?')
        .run(
          '{"contractVersion":"1.0.0","origin":{"x":0,"y":0,"elevation":0},"rotationDegrees":0,"scale":0}',
          terrainId,
        );
      const second = await normalize(
        mapId,
        first.terrain.currentVersion.terrainVersionId,
        RECIPE_3,
      );
      expect(second.operation).toBe('RENORMALIZED');
      const view = await historical(terrainId, second.terrain.currentVersion.terrainVersionId);
      expect(view.placement).toEqual({ status: 'MISSING', blocker: 'HISTORICAL_SNAPSHOT_MISSING' });
      expect(view.samplingRecipe.status).toBe('RECORDED');
      // nothing was guessed or repaired: the earlier version keeps its own snapshot
      expect(
        (await historical(terrainId, first.terrain.currentVersion.terrainVersionId)).placement
          .status,
      ).toBe('RECORDED');
    });

    it('18: a failed recipe or snapshot write rolls the whole version back and leaves history intact', async () => {
      const { mapId } = await newMap('原子性');
      const first = await normalize(mapId, undefined, RECIPE_1);
      const terrainId = first.terrain.terrainId as string;
      const v1 = first.terrain.currentVersion.terrainVersionId as string;
      const before = await live(terrainId);
      const counts = () => [
        count('t_terrain_version'),
        count('t_terrain_version_source'),
        count('t_terrain_version_sampling_recipe'),
        count('t_terrain_version_placement_snapshot'),
      ];
      const baseline = counts();

      // (a) a rejected recipe on re-normalization
      const invalid = await fail('normalize', normalize(mapId, v1, { ...RECIPE_1, spacingX: -2 }));
      expect(invalid.code).toBe(E.TERRAIN_SAMPLING_RECIPE_INVALID);
      expect(counts()).toEqual(baseline);
      expect(await live(terrainId)).toEqual(before);

      // (b) an injected failure while the Placement snapshot is written (after the version row exists)
      db().exec(
        `CREATE TRIGGER trg_test_boom BEFORE INSERT ON t_terrain_version_placement_snapshot BEGIN SELECT RAISE(ABORT, 'injected failure'); END`,
      );
      try {
        const boom = await fail('normalize', normalize(mapId, v1, RECIPE_3));
        expect(boom.code).toBeDefined();
        expect(counts()).toEqual(baseline);
        expect(await live(terrainId)).toEqual(before);
      } finally {
        db().exec('DROP TRIGGER trg_test_boom');
      }

      // (c) a failure while the RECIPE is written (snapshot row already inserted in the transaction)
      db().exec(
        `CREATE TRIGGER trg_test_boom2 BEFORE INSERT ON t_terrain_version_sampling_recipe BEGIN SELECT RAISE(ABORT, 'injected failure'); END`,
      );
      try {
        await fail('normalize', normalize(mapId, v1, RECIPE_3));
        expect(counts()).toEqual(baseline);
        expect(await live(terrainId)).toEqual(before);
      } finally {
        db().exec('DROP TRIGGER trg_test_boom2');
      }

      // the same call succeeds once nothing is broken: nothing was left half-done
      const ok = await normalize(mapId, v1, RECIPE_3);
      expect(ok.terrain.currentVersion.versionNumber).toBe(2);
      expect(counts()).toEqual([
        baseline[0]! + 1,
        baseline[1]! + 1,
        baseline[2]! + 1,
        baseline[3]! + 1,
      ]);
    });

    it('19/25: callers without a recipe keep working; the missing recipe is reported, never synthesised', async () => {
      const { mapId } = await newMap('无配方');
      const first = await normalize(mapId); // existing caller shape, no recipe
      const terrainId = first.terrain.terrainId as string;
      const v1 = first.terrain.currentVersion.terrainVersionId as string;
      expect(first.operation).toBe('NORMALIZED');
      expect(first.terrain.currentVersion.historical).toEqual({
        placementSnapshot: 'RECORDED',
        samplingRecipe: 'MISSING',
      });
      const view = await historical(terrainId, v1);
      expect(view.samplingRecipe).toEqual({
        status: 'MISSING',
        blocker: 'SAMPLING_RECIPE_MISSING',
      });
      expect(view.readiness).toEqual({
        geometryInputsReady: false,
        placementReady: true,
        historicalAppearanceReady: false,
        blockers: ['SAMPLING_RECIPE_MISSING'],
      });
      // setting the live mapping afterwards must NOT create a recipe retroactively
      await call(WM.WORLD_MAP_ELEVATION_MAPPING_SET, {
        projectId: P,
        terrainId,
        mapping: MAPPING_LIVE,
      });
      expect((await historical(terrainId, v1)).samplingRecipe.status).toBe('MISSING');
    });

    it('19: a legacy version (no children at all) stays readable and reports both records missing', async () => {
      const { mapId } = await newMap('旧版本');
      const first = await normalize(mapId, undefined, RECIPE_1);
      const terrainId = first.terrain.terrainId as string;
      const v1 = first.terrain.currentVersion.terrainVersionId as string;
      // what a version created before CR-02a looks like: the version + pins exist, the children do not
      db()
        .prepare('DELETE FROM t_terrain_version_placement_snapshot WHERE terrain_version_id = ?')
        .run(v1);
      db()
        .prepare('DELETE FROM t_terrain_version_sampling_recipe WHERE terrain_version_id = ?')
        .run(v1);

      const view = await historical(terrainId, v1);
      expect(view.placement).toEqual({ status: 'MISSING', blocker: 'HISTORICAL_SNAPSHOT_MISSING' });
      expect(view.samplingRecipe).toEqual({
        status: 'MISSING',
        blocker: 'SAMPLING_RECIPE_MISSING',
      });
      expect(view.readiness).toEqual({
        geometryInputsReady: false,
        placementReady: false,
        historicalAppearanceReady: false,
        blockers: ['SAMPLING_RECIPE_MISSING', 'HISTORICAL_SNAPSHOT_MISSING'],
      });
      // the pinned source is still exact and queryable; the live descriptor is untouched
      expect(view.sources[0]).toMatchObject({ availability: 'AVAILABLE', sourceType: 'HEIGHTMAP' });
      const descriptor = await live(terrainId);
      expect(descriptor.versions[0].historical).toEqual({
        placementSnapshot: 'MISSING',
        samplingRecipe: 'MISSING',
      });
      expect(descriptor.placementIsDefault).toBe(true);
    });

    it('13: tampering is detected: the database refuses silent edits and a rewritten pair fails the hash', async () => {
      const { mapId } = await newMap('篡改');
      const first = await normalize(mapId, undefined, RECIPE_1);
      const terrainId = first.terrain.terrainId as string;
      const v1 = first.terrain.currentVersion.terrainVersionId as string;
      const original = (await historical(terrainId, v1)).samplingRecipe;
      const row = db()
        .prepare(
          'SELECT recipe_json, recipe_id FROM t_terrain_version_sampling_recipe WHERE terrain_version_id = ?',
        )
        .get(v1) as { recipe_json: string; recipe_id: string };

      // 1. editing the JSON while keeping the id, or changing the id alone, is refused by the trigger
      const forged = row.recipe_json.replace('"spacingX":2', '"spacingX":20');
      expect(forged).not.toBe(row.recipe_json);
      expect(() =>
        db()
          .prepare(
            'UPDATE t_terrain_version_sampling_recipe SET recipe_json = ? WHERE terrain_version_id = ?',
          )
          .run(forged, v1),
      ).toThrow(/immutable/);
      expect(() =>
        db()
          .prepare(
            'UPDATE t_terrain_version_sampling_recipe SET recipe_id = ? WHERE terrain_version_id = ?',
          )
          .run('f'.repeat(64), v1),
      ).toThrow(/immutable/);
      expect((await historical(terrainId, v1)).samplingRecipe).toEqual(original);

      // 2. rewriting the PAIR with an id that is not the hash of the content is caught on read
      db()
        .prepare(
          'UPDATE t_terrain_version_sampling_recipe SET recipe_json = ?, recipe_id = ? WHERE terrain_version_id = ?',
        )
        .run(forged, 'e'.repeat(64), v1);
      const tampered = await historical(terrainId, v1);
      expect(tampered.samplingRecipe).toMatchObject({
        status: 'INTEGRITY_FAILED',
        blocker: 'HISTORICAL_INTEGRITY_FAILED',
        errorCode: E.TERRAIN_HISTORICAL_INTEGRITY_FAILED,
      });
      expect(tampered.readiness.geometryInputsReady).toBe(false);
      expect(tampered.readiness.blockers).toContain('HISTORICAL_INTEGRITY_FAILED');
      // never replaced by the live value or a recomputed one
      expect(JSON.stringify(tampered)).not.toContain('"spacingX":20');

      // 3. Placement values are immutable at the database level too; bypassing that is caught by the hash
      expect(() =>
        db()
          .prepare(
            'UPDATE t_terrain_version_placement_snapshot SET origin_east = 1 WHERE terrain_version_id = ?',
          )
          .run(v1),
      ).toThrow(/immutable/);
      db().exec('DROP TRIGGER trg_terrain_version_placement_immutable');
      try {
        db()
          .prepare(
            'UPDATE t_terrain_version_placement_snapshot SET origin_east = 1 WHERE terrain_version_id = ?',
          )
          .run(v1);
        const placementFailure = (await historical(terrainId, v1)).placement;
        expect(placementFailure).toMatchObject({
          status: 'INTEGRITY_FAILED',
          blocker: 'HISTORICAL_INTEGRITY_FAILED',
        });
      } finally {
        // restore the trigger exactly as the migration defines it
        db().exec(
          `CREATE TRIGGER trg_terrain_version_placement_immutable BEFORE UPDATE ON t_terrain_version_placement_snapshot WHEN NEW.snapshot_schema_version IS NOT OLD.snapshot_schema_version OR NEW.contract_version IS NOT OLD.contract_version OR NEW.origin_east IS NOT OLD.origin_east OR NEW.origin_north IS NOT OLD.origin_north OR NEW.origin_elevation IS NOT OLD.origin_elevation OR NEW.rotation_degrees IS NOT OLD.rotation_degrees OR NEW.scale IS NOT OLD.scale OR NEW.captured_as_default_identity IS NOT OLD.captured_as_default_identity OR NEW.snapshot_hash IS NOT OLD.snapshot_hash OR NEW.created_at IS NOT OLD.created_at BEGIN SELECT RAISE(ABORT, 'terrain placement snapshots are immutable'); END`,
        );
      }
    });

    it('16: a purged / force-deleted pinned source is reported, never substituted', async () => {
      const m = await newMap('已清除');
      const first = await normalize(m.mapId, undefined, RECIPE_1);
      const terrainId = first.terrain.terrainId as string;
      const v1 = first.terrain.currentVersion.terrainVersionId as string;
      const gone = await call(ASSET_CHANNELS.FORCE_DELETE, {
        projectId: P,
        assetId: m.assetId,
        reason: 'test',
      });
      expect(gone.forceDeleted).toBe(true);
      const view = await historical(terrainId, v1);
      expect(view.sources[0].availability).toBe('SOURCE_VERSION_GONE');
      expect(view.readiness).toMatchObject({
        geometryInputsReady: false,
        historicalAppearanceReady: false,
      });
      expect(view.readiness.blockers).toContain('SOURCE_VERSION_GONE');
      // the recipe and the Placement are still reported exactly as recorded (no substitution)
      expect(view.samplingRecipe.status).toBe('RECORDED');
      expect(view.samplingRecipe.recipe.source.assetVersionId).toBe(m.versionId);
      expect(view.placement.status).toBe('RECORDED');
    });

    it('22/24: existing terrain behaviour is unchanged (normalize without recipe, descriptors, validation)', async () => {
      const { mapId } = await newMap('回归');
      const first = await normalize(mapId);
      expect(first.validation).toMatchObject({ state: 'READY', sourceProtection: 'PINNED' });
      const terrainId = first.terrain.terrainId as string;
      const again = await normalize(mapId, first.terrain.currentVersion.terrainVersionId);
      expect(again.operation).toBe('RENORMALIZED');
      expect(again.terrain.versions).toHaveLength(2);
      expect((await live(terrainId)).versions.map((v: any) => v.versionNumber)).toEqual([1, 2]);
    });
  });
});
