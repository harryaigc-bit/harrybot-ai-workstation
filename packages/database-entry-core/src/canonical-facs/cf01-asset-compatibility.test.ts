/** Optional external sealed-asset check; CI can supply CF01_PRODUCTION_GLB.
 * Reads only the GLB JSON chunk: no asset rewriting or runtime integration.
 */
import { env } from 'node:process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, it } from 'vitest';
import { CF01_FACS_SHARED_CORE_MORPH_CONTRACT, FACS_2002_ACTION_UNITS } from './production-dataset';
import { deriveOfficialFACSShapeKeyNames } from './official-dataset-validator';

const assetPath = env['CF01_PRODUCTION_GLB'];
it.skipIf(!assetPath)('all 31 official AUs bind to the sealed CF01 physical morph names', () => {
  if (!assetPath) throw new Error('CF01_PRODUCTION_GLB required');
  const bytes = readFileSync(assetPath);
  const hash = (): string => createHash('sha256').update(readFileSync(assetPath)).digest('hex');
  const before = hash();
  expect(before).toBe('0d5f6e667df482b7fef6697a91a452c354d5e972dbd27ba81debb6551b26cf03');
  expect(bytes.readUInt32LE(0)).toBe(0x46546c67);
  expect(bytes.readUInt32LE(4)).toBe(2);
  expect(bytes.readUInt32LE(8)).toBe(bytes.length);
  expect(bytes.readUInt32LE(16)).toBe(0x4e4f534a);
  const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8')) as {
    meshes: { extras?: { targetNames?: string[] }; primitives: { targets?: unknown[] }[] }[];
  };
  const heads = gltf.meshes.filter((mesh) => mesh.extras?.targetNames?.includes('EyeClose_L'));
  expect(heads).toHaveLength(1);
  const head = heads[0];
  const names = head?.extras?.targetNames;
  if (!head || !names) throw new Error('Head morph dictionary missing');
  expect(names).toHaveLength(132);
  expect(new Set(names).size).toBe(132);
  expect(head.primitives.every((primitive) => primitive.targets?.length === 132)).toBe(true);
  expect(names.filter((name) => name.startsWith('CORR_'))).toHaveLength(46);
  const expected = FACS_2002_ACTION_UNITS.flatMap(deriveOfficialFACSShapeKeyNames);
  expect(FACS_2002_ACTION_UNITS).toHaveLength(31);
  expect(expected).toHaveLength(84);
  expected.push(
    ...CF01_FACS_SHARED_CORE_MORPH_CONTRACT.physicalMorphs.map((morph) => morph.shapeKeyName),
  );
  expect(names.filter((name) => !name.startsWith('CORR_')).sort()).toEqual(expected.sort());
  const mapped = new Set([
    ...FACS_2002_ACTION_UNITS.filter((au) => deriveOfficialFACSShapeKeyNames(au).length > 0).map(
      (au) => au.canonicalId,
    ),
    ...CF01_FACS_SHARED_CORE_MORPH_CONTRACT.canonicalMappings.map((mapping) => mapping.canonicalId),
  ]);
  expect([...mapped].sort()).toEqual(FACS_2002_ACTION_UNITS.map((au) => au.canonicalId).sort());
  const validation = JSON.parse(
    readFileSync(join(dirname(assetPath), 'FINAL_VALIDATION.json'), 'utf8'),
  ) as {
    canonical31: { AU: number; name: string; status: string; morphs: string[] }[];
  };
  expect(validation.canonical31).toHaveLength(31);
  for (const au of FACS_2002_ACTION_UNITS) {
    const acceptance = validation.canonical31.find((row) => `AU${row.AU}` === au.canonicalId);
    expect(acceptance).toMatchObject({ name: au.officialName, status: 'READY' });
    expect(acceptance?.morphs.every((name) => names.includes(name))).toBe(true);
  }
  expect(hash()).toBe(before);
});
