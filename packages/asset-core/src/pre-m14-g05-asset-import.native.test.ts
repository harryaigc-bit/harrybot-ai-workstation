/**
 * Pre-M14 G-05: real asset import pipeline — REAL files, file-backed DB, production migrations
 *
 * A. Import: verified project-owned copy, Asset + AssetVersion 1, metadata, original path not kept
 * B. Rejections: unsupported type, content/extension mismatch, oversize, empty, missing, link
 * C. Duplicates: decision required (no record), SKIP, KEEP_BOTH, REPLACE
 * D. Failure handling: interrupted copy, failed move, failed DB write, file changed while copying
 * E. Replace: new version + new file, old bytes kept, UNCHANGED, inactive asset refused
 * F. Relink: identical file re-attached; different content refused
 * G. Temporary results: register inside temp/ only, promote through the verified copy
 * H. 3D sources: dependency report (GLTF / GLB / OBJ / FBX / STL), heightmap PNG
 * I. Chain: external file → import → bind → normalize → TerrainVersion pins the IMPORT version;
 *    replace keeps the pinned bytes and never redirects the terrain; renormalize → version 2
 * J. Staging cleanup and orphan diagnostics; legacy placeholder records stay distinguishable
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
  TerrainNormalizationService,
  WorldMap3DImportService,
  WorldMapIntegrationService,
} from '@hairuibo/database';
import { ASSET_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import {
  buildFbxBinary,
  buildGlb,
  buildPng,
  buildStlBinary,
} from '@hairuibo/world-map-core/src/test-helpers/map-3d-fixtures';
import { AssetImportService } from './asset-import-service';
import { NODE_INGEST_FILE_SYSTEM, type AssetIngestFileSystem } from './asset-file-ingest';
import { AssetService } from './asset-service';

const TMP_BASE = resolve('../../.tmp/pre-m14-impl/g05-asset-import');
const P = 'p1';
type Db = ReturnType<DatabaseClient['getDb']>;

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** Minimal JPEG: SOI, APP0, SOF0 (64x48), EOI. */
function jpeg(): Uint8Array {
  return new Uint8Array([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
    0x00, 0x01, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x30, 0x00, 0x40, 0x03, 0x01, 0x22,
    0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9,
  ]); // prettier-ignore
}

async function rejection(promise: Promise<unknown>): Promise<HairuiboError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HairuiboError) return error;
    throw error;
  }
  throw new Error('expected a HairuiboError');
}

describe('Pre-M14 G-05 asset import pipeline (native, real files)', () => {
  let caseDir: string;
  let root: string;
  let external: string;
  let client: DatabaseClient;
  let db: Db;
  let service: AssetImportService;

  const writeExternal = (name: string, bytes: Uint8Array | string): string => {
    const path = join(external, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
    return path;
  };
  const rows = (table: string): number =>
    (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
  const objects = (): string[] =>
    existsSync(join(root, 'assets/objects')) ? readdirSync(join(root, 'assets/objects')) : [];
  const staging = (): string[] =>
    existsSync(join(root, 'temp/asset-staging'))
      ? readdirSync(join(root, 'temp/asset-staging'))
      : [];
  const stored = (storagePath: string): string => sha256(readFileSync(join(root, storagePath)));

  beforeEach(() => {
    mkdirSync(TMP_BASE, { recursive: true });
    caseDir = mkdtempSync(join(TMP_BASE, 'case-'));
    root = join(caseDir, 'project');
    external = join(caseDir, 'user-files');
    mkdirSync(external, { recursive: true });
    client = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: root });
    client.connect();
    db = client.getDb();
    expect(
      new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT)).errors,
    ).toEqual([]);
    db.exec(
      `INSERT INTO t_project (id, name, type, storage_path) VALUES ('${P}', 'P', 'FILM', '/p')`,
    );
    service = new AssetImportService(db, { projectRoot: root });
  });

  afterEach(() => {
    client.dispose();
    if (!caseDir.startsWith(TMP_BASE + sep)) throw new Error('unsafe cleanup path');
    rmSync(caseDir, { recursive: true, force: true });
  });

  it('retains forked bytes until the last owner is purged, and preserves the external source', async () => {
    const source = writeExternal('shared.png', buildPng({ width: 6, height: 6 }));
    const imported = await service.importFile(P, source);
    expect(imported.status).toBe('IMPORTED');
    if (imported.status !== 'IMPORTED') throw new Error('missing imported asset');
    const file = join(root, imported.storedFile.storagePath);
    const assets = new AssetService(db);
    const fork = assets.fork(P, imported.assetId, []);
    assets.forceDelete(P, imported.assetId, 'test');
    expect(existsSync(file)).toBe(true);
    assets.recycle(P, fork.assetId);
    assets.purge(P, fork.assetId);
    expect(existsSync(file)).toBe(false);
    expect(existsSync(source)).toBe(true);
  });

  it('A. import stores a verified project-owned copy with Asset + AssetVersion 1', async () => {
    const png = buildPng({ width: 33, height: 17 });
    const source = writeExternal('参考图 01.png', png);
    const outcome = await service.importFile(P, source, { tags: ['scene:harbor'] });
    expect(outcome.status).toBe('IMPORTED');
    if (outcome.status !== 'IMPORTED') return;
    const { storedFile } = outcome;
    expect(storedFile).toMatchObject({
      versionNumber: 1,
      sizeBytes: png.length,
      hashSha256: sha256(png),
      mimeType: 'image/png',
      width: 33,
      height: 17,
      originalName: '参考图 01.png',
    });
    expect(storedFile.storagePath).toMatch(/^assets\/objects\/[0-9a-f-]{36}\.png$/);
    expect(stored(storedFile.storagePath)).toBe(sha256(png)); // bytes on disk, re-hashed
    const asset = db.prepare('SELECT * FROM t_asset WHERE id = ?').get(outcome.assetId) as Record<
      string,
      unknown
    >;
    expect(asset).toMatchObject({
      type: 'IMAGE',
      name: '参考图 01.png',
      mime_type: 'image/png',
      storage_path: storedFile.storagePath,
      size_bytes: png.length,
      hash_sha256: sha256(png),
      width: 33,
      height: 17,
      health_state: 'HEALTHY',
      current_version_id: storedFile.versionId,
    });
    const version = db
      .prepare('SELECT * FROM t_asset_version WHERE id = ?')
      .get(storedFile.versionId) as Record<string, unknown>;
    expect(version).toMatchObject({
      version_number: 1,
      created_by_operation: 'IMPORT',
      storage_path: storedFile.storagePath,
    });
    expect(JSON.parse(String(version['metadata_snapshot']))).toMatchObject({
      source: {
        operation: 'IMPORT',
        originalName: '参考图 01.png',
        extension: 'png',
        completeness: 'NOT_APPLICABLE',
      },
    });
    expect(rows('t_asset_tag')).toBe(1);
    // the external path is never recorded; the original stays untouched
    const dump = JSON.stringify([
      db.prepare('SELECT * FROM t_asset').all(),
      db.prepare('SELECT * FROM t_asset_version').all(),
    ]);
    expect(dump).not.toContain('user-files');
    expect(sha256(readFileSync(source))).toBe(sha256(png));
    expect(staging()).toEqual([]);
    // the external original can disappear: the project copy remains valid
    rmSync(source);
    expect(stored(storedFile.storagePath)).toBe(sha256(png));
  });

  it('A2. JPEG dimensions are read from the frame header', async () => {
    const outcome = await service.importFile(P, writeExternal('photo.JPG', jpeg()));
    expect(outcome.status === 'IMPORTED' && outcome.storedFile).toMatchObject({
      mimeType: 'image/jpeg',
      width: 64,
      height: 48,
    });
  });

  it('B. rejected files leave no record, no staging file and no object', async () => {
    const cases: Array<[string, () => string, string, string]> = [
      ['unsupported type', () => writeExternal('virus.exe', 'MZ'), ASSET_ERROR_CODES.ASSET_TYPE_UNSUPPORTED, '不支持的文件类型：.exe'],
      ['no extension', () => writeExternal('README', 'text'), ASSET_ERROR_CODES.ASSET_TYPE_UNSUPPORTED, '不支持没有扩展名的文件'],
      ['content vs extension', () => writeExternal('fake.png', 'not a png at all'), ASSET_ERROR_CODES.ASSET_TYPE_UNSUPPORTED, '文件内容与扩展名 .png 不符'],
      ['empty file', () => writeExternal('empty.txt', ''), ASSET_ERROR_CODES.ASSET_IMPORT_FAILED, '所选文件为空'],
      ['missing file', () => join(external, 'gone.png'), ASSET_ERROR_CODES.ASSET_FILE_MISSING, '找不到所选文件，可能已被移动或删除'],
      ['directory', () => { mkdirSync(join(external, 'folder.png')); return join(external, 'folder.png'); }, ASSET_ERROR_CODES.ASSET_IMPORT_FAILED, '所选路径不是文件'],
    ]; // prettier-ignore
    for (const [name, make, code, message] of cases) {
      const error = await rejection(service.importFile(P, make()));
      expect({ name, code: error.code, message: error.message }).toEqual({ name, code, message });
    }
    const small = new AssetImportService(db, { projectRoot: root, maxBytesOverride: 10 });
    const big = await rejection(small.importFile(P, writeExternal('big.txt', 'x'.repeat(11))));
    expect(big.code).toBe(ASSET_ERROR_CODES.ASSET_FILE_TOO_LARGE);
    expect(big.message).toMatch(/^文件过大：/);
    expect(rows('t_asset')).toBe(0);
    expect(rows('t_asset_version')).toBe(0);
    expect(objects()).toEqual([]);
    expect(staging()).toEqual([]);
  });

  it('B2. a symbolic link is refused (when the OS allows creating one)', async () => {
    const target = writeExternal('real.txt', 'linked content');
    const link = join(external, 'link.txt');
    try {
      symlinkSync(target, link, 'file');
    } catch {
      return; // creating symlinks needs a privilege on Windows: nothing to test here
    }
    const error = await rejection(service.importFile(P, link));
    expect(error.code).toBe(ASSET_ERROR_CODES.ASSET_PATH_UNSAFE);
    expect(rows('t_asset')).toBe(0);
  });

  it('B3. a junction / link inside the project storage path is refused (no write outside)', async () => {
    const outside = join(caseDir, 'outside-target');
    mkdirSync(outside, { recursive: true });
    // assets/ itself is a junction to a folder outside the project (no privilege needed on Windows)
    symlinkSync(outside, join(root, 'assets'), 'junction');
    const error = await rejection(service.importFile(P, writeExternal('a.png', buildPng())));
    expect(error).toMatchObject({
      code: ASSET_ERROR_CODES.ASSET_PATH_UNSAFE,
      message: '路径不安全：项目目录中存在符号链接',
    });
    expect(readdirSync(outside)).toEqual([]);
    expect(rows('t_asset')).toBe(0);
    expect(staging()).toEqual([]);
  });

  it('C. duplicates are never decided automatically', async () => {
    const bytes = buildPng();
    const first = await service.importFile(P, writeExternal('a.png', bytes));
    if (first.status !== 'IMPORTED') throw new Error('expected import');

    const staged = await service.stageExternalFile(writeExternal('b.png', bytes));
    const pending = await service.importStaged(P, staged);
    expect(pending).toMatchObject({
      status: 'DUPLICATE_DECISION_REQUIRED',
      duplicateInfo: { existingAssetId: first.assetId, hashSha256: sha256(bytes) },
    });
    expect(rows('t_asset')).toBe(1);
    expect(staging()).toHaveLength(1); // kept for the decision

    const skipped = await service.importStaged(P, staged, { duplicateDecision: 'SKIP' });
    expect(skipped).toMatchObject({ status: 'SKIPPED_DUPLICATE', assetId: first.assetId });
    expect(staging()).toEqual([]);

    const kept = await service.importFile(P, writeExternal('c.png', bytes), {
      duplicateDecision: 'KEEP_BOTH',
    });
    expect(kept.status).toBe('IMPORTED');
    if (kept.status !== 'IMPORTED') return;
    expect(kept.assetId).not.toBe(first.assetId);
    expect(kept.storedFile.storagePath).not.toBe(first.storedFile.storagePath);
    expect(objects()).toHaveLength(2);

    const same = await service.importFile(P, writeExternal('d.png', bytes), {
      duplicateDecision: 'REPLACE',
    });
    expect(same.status).toBe('SKIPPED_DUPLICATE'); // identical content: nothing to replace
    expect(
      await rejection(
        service.importFile(P, writeExternal('e.png', bytes), {
          duplicateDecision: 'MERGE' as never,
        }),
      ),
    ).toMatchObject({
      code: ASSET_ERROR_CODES.ASSET_REQUEST_INVALID,
    });
    expect(staging()).toEqual([]);
  });

  it('D. interrupted copy, failed move, failed DB write and a changing source roll back cleanly', async () => {
    const source = writeExternal(
      'clip.wav',
      new Uint8Array(
        [...'RIFF']
          .map((c) => c.charCodeAt(0))
          .concat(
            [0, 0, 0, 0],
            [...'WAVEfmt '].map((c) => c.charCodeAt(0)),
            new Array(64).fill(7),
          ),
      ),
    );
    const interrupted: AssetIngestFileSystem = {
      ...NODE_INGEST_FILE_SYSTEM,
      async copyWithHash(_source, target) {
        writeFileSync(target, 'partial');
        throw new Error('disk unplugged');
      },
    };
    const e1 = await rejection(
      new AssetImportService(db, { projectRoot: root, fileSystem: interrupted }).importFile(
        P,
        source,
      ),
    );
    expect(e1).toMatchObject({
      code: ASSET_ERROR_CODES.ASSET_IMPORT_FAILED,
      message: '复制文件失败，导入已取消',
    });

    const shrinking: AssetIngestFileSystem = {
      ...NODE_INGEST_FILE_SYSTEM,
      async copyWithHash(src, target) {
        const result = await NODE_INGEST_FILE_SYSTEM.copyWithHash(src, target);
        return { ...result, bytes: result.bytes - 1 };
      },
    };
    const e2 = await rejection(
      new AssetImportService(db, { projectRoot: root, fileSystem: shrinking }).importFile(
        P,
        source,
      ),
    );
    expect(e2.message).toBe('文件在复制过程中发生变化，导入已取消');

    const brokenMove: AssetIngestFileSystem = {
      ...NODE_INGEST_FILE_SYSTEM,
      rename: () => Promise.reject(new Error('access denied')),
    };
    const e3 = await rejection(
      new AssetImportService(db, { projectRoot: root, fileSystem: brokenMove }).importFile(
        P,
        source,
      ),
    );
    expect(e3.message).toBe('移动文件到项目素材目录失败，已取消');

    // a real database failure: the project row does not exist (FK) → the moved file is removed
    const e4 = await rejection(service.importFile('no-such-project', source));
    expect(e4).toMatchObject({
      code: ASSET_ERROR_CODES.ASSET_IMPORT_FAILED,
      message: '写入素材记录失败，导入已回滚',
    });

    expect(rows('t_asset')).toBe(0);
    expect(rows('t_asset_version')).toBe(0);
    expect(objects()).toEqual([]);
    expect(staging()).toEqual([]);
  });

  it('E. replace creates a new version under a new file and keeps the old bytes', async () => {
    const v1 = buildStlBinary(undefined, 'replace v1');
    const v2 = buildStlBinary(undefined, 'replace v2');
    const first = await service.importFile(P, writeExternal('ground.stl', v1));
    if (first.status !== 'IMPORTED') throw new Error('expected import');
    const replaced = await service.replaceFromFile(
      P,
      first.assetId,
      writeExternal('ground-new.stl', v2),
    );
    expect(replaced.status).toBe('REPLACED');
    if (replaced.status !== 'REPLACED') return;
    expect(replaced.previousVersionId).toBe(first.storedFile.versionId);
    expect(replaced.storedFile.versionNumber).toBe(2);
    expect(replaced.storedFile.storagePath).not.toBe(first.storedFile.storagePath);
    expect(stored(first.storedFile.storagePath)).toBe(sha256(v1)); // old version bytes intact
    expect(stored(replaced.storedFile.storagePath)).toBe(sha256(v2));
    expect(
      db
        .prepare('SELECT storage_path, hash_sha256 FROM t_asset_version WHERE id = ?')
        .get(first.storedFile.versionId),
    ).toEqual({
      storage_path: first.storedFile.storagePath,
      hash_sha256: sha256(v1),
    });
    const unchanged = await service.replaceFromFile(
      P,
      first.assetId,
      writeExternal('again.stl', v2),
    );
    expect(unchanged.status).toBe('UNCHANGED');
    expect(rows('t_asset_version')).toBe(2);
    expect(staging()).toEqual([]);

    db.prepare(`UPDATE t_asset SET lifecycle_state = 'RECYCLED' WHERE id = ?`).run(first.assetId);
    const recycled = await rejection(
      service.replaceFromFile(P, first.assetId, writeExternal('v3.stl', v1)),
    );
    expect(recycled).toMatchObject({
      code: ASSET_ERROR_CODES.ASSET_INVALID_STATE,
      message: '素材不处于可用状态，无法执行此操作',
    });
    expect(
      await rejection(service.replaceFromFile(P, 'nope', writeExternal('v4.stl', v1))),
    ).toMatchObject({ message: '素材不存在' });
  });

  it('F. relink re-attaches only the identical file', async () => {
    const bytes = buildPng({ width: 8, height: 8 });
    const first = await service.importFile(P, writeExternal('icon.png', bytes));
    if (first.status !== 'IMPORTED') throw new Error('expected import');
    rmSync(join(root, first.storedFile.storagePath)); // the stored file went missing
    const wrong = await rejection(
      service.relinkFromFile(
        P,
        first.assetId,
        writeExternal('other.png', buildPng({ width: 9, height: 9 })),
      ),
    );
    expect(wrong).toMatchObject({
      code: ASSET_ERROR_CODES.ASSET_RELINK_FAILED,
      message: '所选文件与素材记录的内容不一致，无法重新链接',
    });
    const relinked = await service.relinkFromFile(
      P,
      first.assetId,
      writeExternal('found/icon-renamed.png', bytes),
    );
    expect(relinked.healthState).toBe('HEALTHY');
    const asset = db
      .prepare('SELECT storage_path, current_version_id FROM t_asset WHERE id = ?')
      .get(first.assetId) as Record<string, string>;
    expect(asset['storage_path']).not.toBe(first.storedFile.storagePath);
    expect(stored(asset['storage_path']!)).toBe(sha256(bytes));
    expect(
      db
        .prepare('SELECT storage_path FROM t_asset_version WHERE id = ?')
        .get(asset['current_version_id']),
    ).toEqual({
      storage_path: asset['storage_path'],
    });
    expect(staging()).toEqual([]);
  });

  it('G. temporary results: only files inside temp/, promoted through the verified copy', async () => {
    const bytes = buildPng({ width: 4, height: 4 });
    mkdirSync(join(root, 'temp/generation'), { recursive: true });
    writeFileSync(join(root, 'temp/generation/result.png'), bytes);
    const temp = await service.registerTemporaryFile(P, 'temp/generation/result.png', 'IMAGE');
    expect(
      db
        .prepare('SELECT temp_path, size, hash, mime FROM t_temporary_asset_result WHERE id = ?')
        .get(temp.tempResultId),
    ).toEqual({
      temp_path: 'temp/generation/result.png',
      size: bytes.length,
      hash: sha256(bytes),
      mime: 'image/png',
    });
    for (const bad of [
      writeExternal('outside.png', bytes),
      'assets/x.png',
      'temp/../project.db',
      'temp/asset-staging/x.part',
    ]) {
      expect((await rejection(service.registerTemporaryFile(P, bad, 'IMAGE'))).code).toBe(
        ASSET_ERROR_CODES.ASSET_PATH_UNSAFE,
      );
    }

    const promoted = await service.promoteTemporary(P, temp.tempResultId, '生成结果', undefined, [
      'source:ai',
    ]);
    expect(promoted.storedFile).toMatchObject({
      versionNumber: 1,
      hashSha256: sha256(bytes),
      width: 4,
    });
    expect(stored(promoted.storedFile.storagePath)).toBe(sha256(bytes));
    expect(
      db
        .prepare('SELECT status, promoted_asset_id FROM t_temporary_asset_result WHERE id = ?')
        .get(temp.tempResultId),
    ).toEqual({
      status: 'PROMOTED',
      promoted_asset_id: promoted.assetId,
    });
    expect((await rejection(service.promoteTemporary(P, temp.tempResultId, 'again'))).message).toBe(
      '该临时结果已处理，不能再次转为正式素材',
    );

    writeFileSync(join(root, 'temp/generation/second.png'), bytes);
    const second = await service.registerTemporaryFile(P, 'temp/generation/second.png', 'IMAGE');
    writeFileSync(join(root, 'temp/generation/second.png'), buildPng({ width: 5, height: 5 })); // modified afterwards
    expect((await rejection(service.promoteTemporary(P, second.tempResultId, 'x'))).message).toBe(
      '临时结果文件已被修改，不能转为正式素材',
    );
    expect(staging()).toEqual([]);
  });

  it('H. 3D sources: authentic originals with an honest dependency report', async () => {
    writeExternal('scene/mesh.bin', new Uint8Array(36));
    const gltf = JSON.stringify({
      asset: { version: '2.0' },
      buffers: [
        { uri: 'mesh.bin', byteLength: 36 },
        { uri: 'data:application/octet-stream;base64,AAAA', byteLength: 3 },
      ],
      images: [{ uri: 'textures/rock.png' }, { uri: 'https://example.com/x.png' }],
    });
    const g = await service.importFile(P, writeExternal('scene/terrain.gltf', gltf));
    expect(g.status === 'IMPORTED' && g.storedFile.dependencyReport).toEqual({
      completeness: 'HAS_EXTERNAL_DEPENDENCIES',
      dependencies: [
        { kind: 'BUFFER', uri: 'mesh.bin', status: 'PRESENT' },
        { kind: 'BUFFER', uri: 'data:…', status: 'EMBEDDED' },
        { kind: 'IMAGE', uri: 'textures/rock.png', status: 'MISSING' },
        { kind: 'IMAGE', uri: 'https://example.com/x.png', status: 'UNSAFE' },
      ],
    });
    // dependencies are not imported implicitly
    expect(rows('t_asset')).toBe(1);

    const glb = await service.importFile(P, writeExternal('terrain.glb', buildGlb()));
    expect(glb.status === 'IMPORTED' && glb.storedFile.dependencyReport.completeness).toBe(
      'SELF_CONTAINED',
    );
    writeExternal('obj/scene.mtl', 'newmtl rock');
    const obj = await service.importFile(
      P,
      writeExternal(
        'obj/scene.obj',
        'mtllib scene.mtl missing.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n',
      ),
    );
    expect(obj.status === 'IMPORTED' && obj.storedFile.dependencyReport.dependencies).toEqual([
      { kind: 'MATERIAL_LIBRARY', uri: 'scene.mtl', status: 'PRESENT' },
      { kind: 'MATERIAL_LIBRARY', uri: 'missing.mtl', status: 'MISSING' },
    ]);
    const fbx = await service.importFile(
      P,
      writeExternal('rig.fbx', buildFbxBinary({ upAxis: 1 })),
    );
    expect(fbx.status === 'IMPORTED' && fbx.storedFile.dependencyReport.completeness).toBe(
      'NOT_INSPECTED',
    );
    const stl = await service.importFile(P, writeExternal('ground.stl', buildStlBinary()));
    expect(stl.status === 'IMPORTED' && stl.storedFile.dependencyReport.completeness).toBe(
      'SELF_CONTAINED',
    );
    const hm = await service.importFile(
      P,
      writeExternal('height.png', buildPng({ width: 65, height: 65, bitDepth: 16 })),
    );
    expect(hm.status === 'IMPORTED' && hm.storedFile).toMatchObject({
      width: 65,
      height: 65,
      mimeType: 'image/png',
    });
    const fakeGlb = await rejection(service.importFile(P, writeExternal('fake.glb', 'not a glb')));
    expect(fakeGlb.message).toBe('文件内容与扩展名 .glb 不符');
  });

  it('I. external file → import → bind → normalize → pinned TerrainVersion; replace never redirects it', async () => {
    db.exec(`INSERT INTO t_world_map (id, project_id, name) VALUES ('wm', '${P}', '世界')`);
    const v1 = buildStlBinary(undefined, 'chain v1');
    const v2 = buildStlBinary(undefined, 'chain v2');
    const imported = await service.importFile(P, writeExternal('downloads/terrain.stl', v1));
    if (imported.status !== 'IMPORTED') throw new Error('expected import');
    const binder = new WorldMap3DImportService(db, { projectRoot: root });
    binder.bindSource({ projectId: P, worldMapId: 'wm', assetId: imported.assetId });
    const terrain = new TerrainNormalizationService(db);
    const first = terrain.normalizeTerrain({
      projectId: P,
      worldMapId: 'wm',
      handoff: binder.getB07Handoff('wm', P),
    });
    // the IMPORT version itself is pinned: no extra pin row was needed
    expect(first.version?.sources[0]).toMatchObject({
      assetVersionId: imported.storedFile.versionId,
      sourceVersion: 1,
      sourceHashSha256: sha256(v1),
      fileSizeBytes: v1.length,
    });
    expect(
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM t_asset_version WHERE created_by_operation = 'TERRAIN_SOURCE_PIN'`,
        )
        .get(),
    ).toEqual({ n: 0 });
    const integration = new WorldMapIntegrationService(db, { projectRoot: root });
    expect(integration.validateTerrain(P, 'wm', { verifyContent: true })).toMatchObject({
      state: 'READY',
      sourceProtection: 'PINNED',
      contentVerified: true,
      issues: [],
    });

    const replaced = await service.replaceFromFile(
      P,
      imported.assetId,
      writeExternal('downloads/terrain-v2.stl', v2),
    );
    if (replaced.status !== 'REPLACED') throw new Error('expected replace');
    expect(stored(imported.storedFile.storagePath)).toBe(sha256(v1));
    const view = integration.loadRendererView(P, 'wm');
    expect(view.terrain?.currentVersion?.versionNumber).toBe(1);
    expect(view.terrain?.sources[0]?.assetVersionId).toBe(imported.storedFile.versionId);
    expect(
      integration.validateTerrain(P, 'wm', { verifyContent: true }).issues.map((i) => i.reason),
    ).toEqual(['ASSET_REPLACED_AFTER_PIN']);

    binder.unbindSource(binder.listSourceBindings('wm', P)[0]!.referenceId, P);
    binder.bindSource({ projectId: P, worldMapId: 'wm', assetId: imported.assetId });
    const second = terrain.renormalizeTerrain({
      projectId: P,
      worldMapId: 'wm',
      handoff: binder.getB07Handoff('wm', P),
      expectedCurrentVersionId: first.version!.id,
    });
    expect(second.version?.sources[0]?.assetVersionId).toBe(replaced.storedFile.versionId);
    expect(
      integration
        .getTerrainDescriptor(P, first.terrain.id)
        .versions.map((v) => v.sources[0]?.fileHash),
    ).toEqual([sha256(v1), sha256(v2)]);
  });

  it('J. staging cleanup, orphan diagnostics, legacy placeholder records', async () => {
    mkdirSync(join(root, 'temp/asset-staging'), { recursive: true });
    writeFileSync(join(root, 'temp/asset-staging/left-over.part'), 'crash');
    expect(await service.cleanupStaging()).toBe(1);
    expect(staging()).toEqual([]);

    mkdirSync(join(root, 'assets/objects'), { recursive: true });
    writeFileSync(join(root, 'assets/objects/orphan.png'), 'no row');
    const imported = await service.importFile(P, writeExternal('ok.png', buildPng()));
    expect(imported.status).toBe('IMPORTED');
    expect(await service.listOrphanObjects(P)).toEqual(['assets/objects/orphan.png']);

    // a record made by the old placeholder IPC import stays as it is and stays distinguishable
    const { assetId } = new AssetService(db).import(
      P,
      '/outside/x.png',
      'legacy.png',
      '',
      0,
      '',
      'image',
      '/outside/x.png',
    );
    expect(
      db
        .prepare('SELECT hash_sha256, size_bytes, current_version_id FROM t_asset WHERE id = ?')
        .get(assetId),
    ).toEqual({
      hash_sha256: '',
      size_bytes: 0,
      current_version_id: null,
    });
    // it can be given real content through a verified replace (version 1 created by REPLACE)
    const repaired = await service.replaceFromFile(
      P,
      assetId,
      writeExternal('legacy-real.png', buildPng({ width: 3, height: 3 })),
    );
    expect(repaired.status === 'REPLACED' && repaired.storedFile.versionNumber).toBe(1);
    // but it can never be relinked to arbitrary content (no verified identity to match)
    expect(
      (await rejection(service.relinkFromFile(P, assetId, writeExternal('any.png', buildPng()))))
        .code,
    ).toBe(ASSET_ERROR_CODES.ASSET_RELINK_FAILED);
  });
});
