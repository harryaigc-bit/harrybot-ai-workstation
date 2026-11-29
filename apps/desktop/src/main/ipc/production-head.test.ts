import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { mkdtemp, copyFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { readProductionHead } from './production-head';

describe('production head asset boundary', () => {
  it('reads the shipped bytes and derives 31 AU facts from the sealed canonical source', async () => {
    const result = await readProductionHead(resolve('resources/facs-head'));
    expect(result.status).toBe('loaded');
    if (result.status !== 'loaded') throw new Error(result.status);
    expect(result.bytes.byteLength).toBe(66841764);
    expect(result.facsRuntime?.aus).toHaveLength(31);
    expect(result.facsRuntime?.correctives).toHaveLength(46);
    expect(result.facsRuntime?.aus.find((au) => au.id === 'AU46')?.sideSupport).toBe(
      'UNILATERAL_ONLY',
    );
    expect(result.facsRuntime?.aus.find((au) => au.id === 'AU43')?.eyeClosureMappings).toHaveLength(
      3,
    );
  });
  it('reports missing model without throwing into the renderer', async () => {
    expect((await readProductionHead(resolve('resources/absent'))).status).toBe('missing-asset');
  });
  it('rejects corrupt bytes and missing or altered corrective mapping', async () => {
    const root = await mkdtemp(resolve(tmpdir(), 'cf02-asset-'));
    try {
      const model = resolve(root, 'CF01_FACS_ART_HEAD_Production.glb');
      await writeFile(model, 'broken glb');
      expect((await readProductionHead(root)).status).not.toBe('loaded');
      await copyFile(resolve('resources/facs-head/CF01_FACS_ART_HEAD_Production.glb'), model);
      expect((await readProductionHead(root)).status).toBe('invalid-model');
      await writeFile(resolve(root, 'correctives.json'), '{"mappings":[]}');
      expect((await readProductionHead(root)).status).toBe('invalid-model');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
