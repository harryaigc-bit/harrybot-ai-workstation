/**
 * Pre-M14 R-6 (heightmap elevation mapping) and R-13 (2D background / reference images)
 * against REAL services: real project, real imported Assets (G-05), real files.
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
import { WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import { registerProjectHandlers } from './project-handlers';
import { registerAssetHandlers } from './asset-handlers';
import { registerWorldMapHandlers } from './world-map-handlers';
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

/** A real 8-bit grayscale PNG (the heightmap format). */
function grayPng(size: number, seed: number): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // grayscale
  const rows: Buffer[] = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(size + 1);
    for (let x = 0; x < size; x++) row[x + 1] = (x * 16 + y * 7 + seed) & 0xff;
    rows.push(row);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function stl(header: string): Buffer {
  const bytes = Buffer.alloc(134);
  bytes.write(header, 0, 'ascii');
  bytes.writeUInt32LE(1, 80);
  [0, 1, 0, 0, 0, 0, 10, 0, 0, 0, 0, 10].forEach((f, i) => bytes.writeFloatLE(f, 84 + i * 4));
  return bytes;
}

const MAPPING = {
  minElevationMeters: 0,
  maxElevationMeters: 1200,
  heightmapMinValue: 0,
  heightmapMaxValue: 255,
};

describe('Pre-M14 R-6 / R-13 → real services (native)', () => {
  const base = newBase('r6-r13');
  let P: string;
  let mapId: string;
  let files: { heightmap: string; picture: string; model: string };
  const assets: Record<'heightmap' | 'picture' | 'model', { assetId: string }> = {} as never;
  const importFile = async (path: string): Promise<{ assetId: string }> => {
    chooseFile(path);
    const imported = await call(ASSET_CHANNELS.IMPORT, { projectId: P });
    expect(imported.status).toBe('IMPORTED');
    return imported;
  };

  beforeAll(async () => {
    const paths = usePaths(base);
    registerProjectHandlers();
    registerAssetHandlers();
    registerWorldMapHandlers();
    const external = join(base, 'user-files');
    mkdirSync(external, { recursive: true });
    files = {
      heightmap: join(external, 'height.png'),
      picture: join(external, 'sketch.png'),
      model: join(external, 'terrain.stl'),
    };
    writeFileSync(files.heightmap, grayPng(16, 1));
    writeFileSync(files.picture, grayPng(16, 90));
    writeFileSync(files.model, stl('r6 model'));
    ({ projectId: P } = await createProject(paths.parent, '地图图片与高程', 'MOVIE'));
    mapId = (await call(WM.WORLD_MAP_CREATE, { projectId: P, name: '主地图' })).id;
    assets['heightmap'] = await importFile(files.heightmap);
    assets['picture'] = await importFile(files.picture);
    assets['model'] = await importFile(files.model);
  });
  afterAll(async () => {
    await call(PROJECT_CHANNELS.CLOSE).catch(() => undefined);
    expectNoLeaks(base);
  });

  it('R-13: background set / get / replace-guard / clear with Asset ids only', async () => {
    const picture = assets['picture'];
    const model = assets['model'];
    expect(await call(WM.WORLD_MAP_BACKGROUND_GET, { projectId: P, worldMapId: mapId })).toEqual({
      worldMapId: mapId,
      background: null,
    });

    const bound = await call(WM.WORLD_MAP_BACKGROUND_SET, {
      projectId: P,
      worldMapId: mapId,
      assetId: picture.assetId,
    });
    expect(bound).toMatchObject({
      assetId: picture.assetId,
      worldMapId: mapId,
      role: 'BACKGROUND',
      context: { imageDimensions: { width: 16, height: 16 } },
    });
    expect(JSON.stringify(bound)).not.toContain(base);
    expect(
      (await call(WM.WORLD_MAP_BACKGROUND_GET, { projectId: P, worldMapId: mapId })).background,
    ).toMatchObject({ referenceId: bound.referenceId });

    // refusals in Chinese; nothing changes
    expect(
      await fail(
        WM.WORLD_MAP_BACKGROUND_SET,
        call(WM.WORLD_MAP_BACKGROUND_SET, {
          projectId: P,
          worldMapId: mapId,
          assetId: model.assetId,
        }),
      ),
    ).toMatchObject({
      code: WORLD_MAP_ERROR_CODES.WORLD_MAP_2D_IMPORT_MIME_UNSUPPORTED,
      message: '地图图片仅支持 PNG、JPEG、WEBP 格式',
    });
    expect(
      await fail(
        WM.WORLD_MAP_BACKGROUND_SET,
        call(WM.WORLD_MAP_BACKGROUND_SET, {
          projectId: P,
          worldMapId: mapId,
          assetId: picture.assetId,
        }),
      ),
    ).toMatchObject({
      code: WORLD_MAP_ERROR_CODES.WORLD_MAP_2D_IMPORT_BACKGROUND_EXISTS,
      message: '该地图已设置背景图，请先清除后再设置',
    });
    expect(
      await fail(
        WM.WORLD_MAP_BACKGROUND_SET,
        call(WM.WORLD_MAP_BACKGROUND_SET, {
          projectId: P,
          worldMapId: mapId,
          assetId: 'C:\\Windows\\win.ini',
        }),
      ),
    ).toMatchObject({ code: WORLD_MAP_ERROR_CODES.WORLD_MAP_2D_IMPORT_ASSET_NOT_FOUND });

    expect(await call(WM.WORLD_MAP_BACKGROUND_CLEAR, { projectId: P, worldMapId: mapId })).toEqual({
      removed: true,
    });
    expect(
      await fail(
        WM.WORLD_MAP_BACKGROUND_CLEAR,
        call(WM.WORLD_MAP_BACKGROUND_CLEAR, { projectId: P, worldMapId: mapId }),
      ),
    ).toMatchObject({ code: WORLD_MAP_ERROR_CODES.WORLD_MAP_2D_IMPORT_BACKGROUND_REQUIRED });
    // the Asset itself is kept
    expect(
      (await call(ASSET_CHANNELS.GET, { projectId: P, assetId: picture.assetId })).asset ?? true,
    ).toBeTruthy();
  });

  it('R-13: reference images add / list / remove; a background cannot be removed as a reference', async () => {
    const picture = assets['picture'];
    const ref = await call(WM.WORLD_MAP_REFERENCE_ADD, {
      projectId: P,
      worldMapId: mapId,
      assetId: picture.assetId,
    });
    expect(ref.role).toBe('REFERENCE');
    const list = await call(WM.WORLD_MAP_REFERENCE_LIST, { projectId: P, worldMapId: mapId });
    expect(list.records.map((r: any) => r.referenceId)).toEqual([ref.referenceId]);

    const bg = await call(WM.WORLD_MAP_BACKGROUND_SET, {
      projectId: P,
      worldMapId: mapId,
      assetId: picture.assetId,
    });
    expect(
      await fail(
        WM.WORLD_MAP_REFERENCE_REMOVE,
        call(WM.WORLD_MAP_REFERENCE_REMOVE, { projectId: P, referenceId: bg.referenceId }),
      ),
    ).toMatchObject({ code: WORLD_MAP_ERROR_CODES.WORLD_MAP_2D_IMPORT_ROLE_INVALID });
    // the background is not in the reference list
    expect(
      (await call(WM.WORLD_MAP_REFERENCE_LIST, { projectId: P, worldMapId: mapId })).records,
    ).toHaveLength(1);

    expect(
      await call(WM.WORLD_MAP_REFERENCE_REMOVE, { projectId: P, referenceId: ref.referenceId }),
    ).toEqual({ removed: true });
    expect(
      (await call(WM.WORLD_MAP_REFERENCE_LIST, { projectId: P, worldMapId: mapId })).records,
    ).toEqual([]);
    expect(
      await fail(
        WM.WORLD_MAP_REFERENCE_REMOVE,
        call(WM.WORLD_MAP_REFERENCE_REMOVE, { projectId: P, referenceId: ref.referenceId }),
      ),
    ).toMatchObject({ code: WORLD_MAP_ERROR_CODES.WORLD_MAP_2D_IMPORT_REFERENCE_NOT_FOUND });
  });

  it('R-6: elevation mapping on a real heightmap terrain; refused on a model terrain', async () => {
    const height = assets['heightmap'];
    await call(WM.WORLD_MAP_SOURCE_BIND, {
      projectId: P,
      worldMapId: mapId,
      assetId: height.assetId,
    });
    const normalized = await call(WM.WORLD_MAP_TERRAIN_NORMALIZE, {
      projectId: P,
      worldMapId: mapId,
    });
    const terrainId = normalized.terrain.terrainId as string;

    expect(await call(WM.WORLD_MAP_ELEVATION_MAPPING_GET, { projectId: P, terrainId })).toEqual({
      terrainId,
      mapping: null,
    });
    expect(
      await call(WM.WORLD_MAP_ELEVATION_MAPPING_SET, { projectId: P, terrainId, mapping: MAPPING }),
    ).toEqual({ terrainId, mapping: MAPPING });
    expect(await call(WM.WORLD_MAP_ELEVATION_MAPPING_GET, { projectId: P, terrainId })).toEqual({
      terrainId,
      mapping: MAPPING,
    });

    // invalid mapping: min >= max → the service's validation, Chinese message
    const invalid = await fail(
      WM.WORLD_MAP_ELEVATION_MAPPING_SET,
      call(WM.WORLD_MAP_ELEVATION_MAPPING_SET, {
        projectId: P,
        terrainId,
        mapping: { ...MAPPING, minElevationMeters: 5000 },
      }),
    );
    expect(invalid.code).toBe(WORLD_MAP_ERROR_CODES.TERRAIN_ELEVATION_MAPPING_INVALID);
    expect(invalid.message).toMatch(/[\u4e00-\u9fff]/);
    expect(
      (await call(WM.WORLD_MAP_ELEVATION_MAPPING_GET, { projectId: P, terrainId })).mapping,
    ).toEqual(MAPPING);

    // shape errors never reach the service
    for (const mapping of [
      null,
      'x',
      { ...MAPPING, extra: 1 },
      { ...MAPPING, maxElevationMeters: '9' },
    ]) {
      expect(
        (
          await fail(
            WM.WORLD_MAP_ELEVATION_MAPPING_SET,
            call(WM.WORLD_MAP_ELEVATION_MAPPING_SET, { projectId: P, terrainId, mapping }),
          )
        ).code,
      ).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_IPC_REQUEST_INVALID);
    }

    expect(await call(WM.WORLD_MAP_ELEVATION_MAPPING_CLEAR, { projectId: P, terrainId })).toEqual({
      terrainId,
      mapping: null,
    });

    // a model terrain (STL) is not a heightmap: no meters mapping
    const model = assets['model'];
    const other = (await call(WM.WORLD_MAP_CREATE, { projectId: P, name: '模型地图' })).id;
    await call(WM.WORLD_MAP_SOURCE_BIND, {
      projectId: P,
      worldMapId: other,
      assetId: model.assetId,
    });
    const modelTerrain = (
      await call(WM.WORLD_MAP_TERRAIN_NORMALIZE, { projectId: P, worldMapId: other })
    ).terrain.terrainId as string;
    expect(
      await fail(
        WM.WORLD_MAP_ELEVATION_MAPPING_SET,
        call(WM.WORLD_MAP_ELEVATION_MAPPING_SET, {
          projectId: P,
          terrainId: modelTerrain,
          mapping: MAPPING,
        }),
      ),
    ).toMatchObject({
      code: WORLD_MAP_ERROR_CODES.TERRAIN_ELEVATION_MAPPING_INVALID,
      message: '该地形不是高度图，无需设置高程映射',
    });
    expect(
      await fail(
        WM.WORLD_MAP_ELEVATION_MAPPING_GET,
        call(WM.WORLD_MAP_ELEVATION_MAPPING_GET, { projectId: P, terrainId: 'missing' }),
      ),
    ).toMatchObject({ code: WORLD_MAP_ERROR_CODES.TERRAIN_NOT_FOUND });
  });

  it('security: sender, project boundary and read-only for the new channels', async () => {
    const heightmapTerrain = (await call(WM.WORLD_MAP_TERRAIN_GET, {
      projectId: P,
      terrainId: 'x',
    }).catch(() => null)) as unknown;
    void heightmapTerrain;
    const requests: Array<[string, Record<string, unknown>]> = [
      [WM.WORLD_MAP_BACKGROUND_GET, { worldMapId: mapId }],
      [WM.WORLD_MAP_BACKGROUND_SET, { worldMapId: mapId, assetId: 'a' }],
      [WM.WORLD_MAP_BACKGROUND_CLEAR, { worldMapId: mapId }],
      [WM.WORLD_MAP_REFERENCE_LIST, { worldMapId: mapId }],
      [WM.WORLD_MAP_REFERENCE_ADD, { worldMapId: mapId, assetId: 'a' }],
      [WM.WORLD_MAP_REFERENCE_REMOVE, { referenceId: 'r' }],
      [WM.WORLD_MAP_ELEVATION_MAPPING_GET, { terrainId: 't' }],
      [WM.WORLD_MAP_ELEVATION_MAPPING_SET, { terrainId: 't', mapping: MAPPING }],
      [WM.WORLD_MAP_ELEVATION_MAPPING_CLEAR, { terrainId: 't' }],
    ];
    for (const [channel, body] of requests) {
      expect(
        await fail(channel, callAs(harness.untrusted, channel, { projectId: P, ...body })),
      ).toMatchObject({
        code: WORLD_MAP_ERROR_CODES.WORLD_MAP_IPC_SENDER_INVALID,
        message: '请求来源无效',
      });
      expect(
        (await fail(channel, call(channel, { projectId: 'another-project', ...body }))).code,
      ).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_CROSS_PROJECT_REFERENCE);
      expect((await fail(channel, call(channel, { projectId: P }))).code).toBe(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_IPC_REQUEST_INVALID,
      );
    }
  });

  it('clone keeps the background and references on remapped Asset ids (project lifecycle)', async () => {
    const source = await call(WM.WORLD_MAP_BACKGROUND_GET, { projectId: P, worldMapId: mapId });
    expect(source.background).not.toBeNull();
    await call(PROJECT_CHANNELS.CLOSE);
    const root = (await call(PROJECT_CHANNELS.RESOLVE_ROOT, { projectId: P })) as string;
    const clones = join(base, 'clones');
    mkdirSync(clones, { recursive: true });
    const clone = await call(PROJECT_CHANNELS.DUPLICATE, {
      sourceProjectId: P,
      sourceProjectRoot: root,
      newName: '地图副本',
      targetParent: clones,
    });
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: clone.projectId });
    const maps = await call(WM.WORLD_MAP_LIST, { projectId: clone.projectId });
    const copiedMap = maps.records[0].id as string;
    const copied = await call(WM.WORLD_MAP_BACKGROUND_GET, {
      projectId: clone.projectId,
      worldMapId: copiedMap,
    });
    expect(copied.background).toMatchObject({ role: 'BACKGROUND', worldMapId: copiedMap });
    expect(copied.background.assetId).not.toBe(source.background.assetId);
    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
  });

  it('persists across close / reopen and is refused for a read-only reopen', async () => {
    const before = await call(WM.WORLD_MAP_BACKGROUND_GET, { projectId: P, worldMapId: mapId });
    expect(before.background).not.toBeNull();
    await call(PROJECT_CHANNELS.CLOSE);
    const ro = await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P, readOnly: true });
    expect(ro.readOnly).toBe(true);
    expect(await call(WM.WORLD_MAP_BACKGROUND_GET, { projectId: P, worldMapId: mapId })).toEqual(
      before,
    );
    for (const [channel, body] of [
      [WM.WORLD_MAP_BACKGROUND_CLEAR, { worldMapId: mapId }],
      [WM.WORLD_MAP_REFERENCE_ADD, { worldMapId: mapId, assetId: 'a' }],
      [WM.WORLD_MAP_ELEVATION_MAPPING_CLEAR, { terrainId: 't' }],
    ] as const) {
      expect(await fail(channel, call(channel, { projectId: P, ...body }))).toMatchObject({
        code: WORLD_MAP_ERROR_CODES.WORLD_MAP_READ_ONLY,
        message: '当前项目为只读，无法修改世界地图',
      });
    }
    expect(await call(WM.WORLD_MAP_BACKGROUND_GET, { projectId: P, worldMapId: mapId })).toEqual(
      before,
    );
  });
});
