import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  PENDING_DIR,
  WorldMapV2LifecycleContributor,
  isPendingFile,
  markAdopted,
  readPending,
  type PendingManifest,
} from './lifecycle';

const PROJECT = '11111111-1111-4111-8111-111111111111';
const OLD_WORK = '22222222-2222-4222-8222-222222222222';
const NEW_WORK = '99999999-9999-4999-8999-999999999999';

let dir: string;
const contributor = (): WorldMapV2LifecycleContributor =>
  new WorldMapV2LifecycleContributor({
    workerFile: join(dir, 'missing-worker.cjs'),
    nativeBinding: '',
    userDataPath: () => dir,
  });

function stage(root: string, manifest: PendingManifest): void {
  mkdirSync(join(root, PENDING_DIR, 'maps'), { recursive: true });
  writeFileSync(join(root, PENDING_DIR, 'manifest.json'), JSON.stringify(manifest));
  for (const m of manifest.maps)
    writeFileSync(join(root, PENDING_DIR, m.file), new Uint8Array([1, 2]));
}

const entry = (file: string, worldMapId: string) => ({
  file,
  worldMapId,
  workId: OLD_WORK,
  name: '雾港',
  note: '',
  origin: 'BLANK',
});

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'wmv2-life-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('WorldMap V2 project lifecycle contributor', () => {
  it('stages nothing for a project that never used world maps (and does not create the folder)', async () => {
    const out = join(dir, 'staging');
    mkdirSync(out);
    expect(await contributor().stage(PROJECT, join(dir, 'project'), out)).toBe(0);
    expect(existsSync(join(out, PENDING_DIR))).toBe(false);
    expect(existsSync(join(dir, 'project', 'world-map-v2'))).toBe(false);
  });

  it('reads a manifest, rejects a malformed one, and returns null when there is none', () => {
    expect(readPending(dir)).toBeNull();
    stage(dir, { schema: 1, maps: [entry('maps/0.wmv2', 'a')] });
    expect(readPending(dir)?.maps).toHaveLength(1);
    writeFileSync(join(dir, PENDING_DIR, 'manifest.json'), JSON.stringify({ schema: 2, maps: [] }));
    expect(() => readPending(dir)).toThrow();
    writeFileSync(join(dir, PENDING_DIR, 'manifest.json'), 'not json');
    expect(() => readPending(dir)).toThrow();
  });

  it('only accepts package file names inside maps/', () => {
    expect(isPendingFile('maps/0.wmv2')).toBe(true);
    expect(isPendingFile('maps/12.wmv2')).toBe(true);
    for (const bad of ['../x.wmv2', 'maps/../0.wmv2', 'maps/a.wmv2', '/etc/passwd', 'maps/0.zip'])
      expect(isPendingFile(bad)).toBe(false);
  });

  it('removes an adopted entry and its package, and the folder once the last one is gone', () => {
    const manifest: PendingManifest = {
      schema: 1,
      maps: [entry('maps/0.wmv2', 'a'), entry('maps/1.wmv2', 'b')],
    };
    stage(dir, manifest);
    markAdopted(dir, manifest.maps[0]!);
    expect(readPending(dir)?.maps.map((m) => m.worldMapId)).toEqual(['b']);
    expect(existsSync(join(dir, PENDING_DIR, 'maps/0.wmv2'))).toBe(false);
    markAdopted(dir, manifest.maps[1]!);
    expect(existsSync(join(dir, PENDING_DIR))).toBe(false);
  });

  it('maps the work ids of a staged import through the lifecycle remap', () => {
    stage(dir, { schema: 1, maps: [entry('maps/0.wmv2', 'a')] });
    const remap = {
      sourceProjectId: PROJECT,
      targetProjectId: PROJECT,
      rows: new Map(),
      id: (table: string, value: unknown) =>
        table === 't_story' && value === OLD_WORK ? NEW_WORK : value,
    };
    contributor().contributeImport(PROJECT, PROJECT, dir, null, remap);
    expect(readPending(dir)?.maps[0]?.workId).toBe(NEW_WORK);
  });

  it('keeps the old work id when the remap does not know it (the map is never dropped)', () => {
    stage(dir, { schema: 1, maps: [entry('maps/0.wmv2', 'a')] });
    const remap = {
      sourceProjectId: PROJECT,
      targetProjectId: PROJECT,
      rows: new Map(),
      id: () => {
        throw new Error('unknown');
      },
    };
    contributor().contributeImport(PROJECT, PROJECT, dir, null, remap);
    expect(readPending(dir)?.maps[0]?.workId).toBe(OLD_WORK);
  });

  it('validates that every staged package exists', () => {
    const c = contributor();
    expect(c.validateBackup(PROJECT, dir)).toBe(true);
    stage(dir, { schema: 1, maps: [entry('maps/0.wmv2', 'a')] });
    expect(c.validateBackup(PROJECT, dir)).toBe(true);
    rmSync(join(dir, PENDING_DIR, 'maps/0.wmv2'));
    expect(c.validateExport(PROJECT, dir)).toBe(false);
  });

  it('copies the staged packages of a backup into the restored project', () => {
    const staging = join(dir, 'extracted');
    const project = join(dir, 'restored');
    mkdirSync(project, { recursive: true });
    stage(staging, { schema: 1, maps: [entry('maps/0.wmv2', 'a')] });
    contributor().contributeRestore(PROJECT, project, staging);
    expect(readFileSync(join(project, PENDING_DIR, 'maps/0.wmv2'))).toEqual(Buffer.from([1, 2]));
    // a backup without world maps leaves the project alone
    const none = join(dir, 'none');
    mkdirSync(none);
    contributor().contributeRestore(PROJECT, project, none);
    expect(existsSync(join(project, PENDING_DIR))).toBe(true);
  });
});
