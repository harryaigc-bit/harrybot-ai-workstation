import { describe, expect, it } from 'vitest';
import { appendFileSync, rmSync, symlinkSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ComfyImportError } from './comfy-graph';
import { preparePackage } from './comfy-package';
import {
  fixtureRoot,
  PNG_BYTES,
  rewriteChecksums,
  writeFixturePackage,
} from './testing/comfy-fixtures';

async function failure(location: string): Promise<ComfyImportError> {
  try {
    await preparePackage(location);
  } catch (error) {
    if (error instanceof ComfyImportError) return error;
    throw error;
  }
  throw new Error('expected failure');
}

describe('preparePackage (M11 directory package, authored fixtures)', () => {
  it('prepares a t2v package in segment order with prompts preserved and no media', async () => {
    const fixture = writeFixturePackage(fixtureRoot('comfy-package'), { mode: 't2v', units: 3 });
    const prepared = await preparePackage(fixture.directory);
    expect(prepared.exportId).toBe(fixture.exportId);
    expect(prepared.mode).toBe('t2v');
    expect(prepared.materials).toEqual([]);
    expect(prepared.units.map((unit) => unit.generationSegmentId)).toEqual(fixture.unitIds);
    expect(prepared.units.map((unit) => unit.label)).toEqual([
      '第 1 个工作流',
      '第 2 个工作流',
      '第 3 个工作流',
    ]);
    const node = (prepared.units[1]?.graph['nodes'] as { widgets_values: string[] }[])[0];
    expect(node?.widgets_values[0]).toBe(fixture.prompts[1]);
  });

  it('prepares an i2v package with the exact verified image bytes and its graph binding', async () => {
    const fixture = writeFixturePackage(fixtureRoot('comfy-package'), { mode: 'i2v', units: 2 });
    const prepared = await preparePackage(fixture.directory);
    expect(prepared.mode).toBe('i2v');
    expect(prepared.materials).toHaveLength(1);
    const material = prepared.materials[0];
    expect(material?.bytes.equals(PNG_BYTES)).toBe(true);
    expect(material?.comfyUIInput).toBe(fixture.imageReference);
    expect(material?.subfolder).toBe(`hairuibo/${fixture.exportId}/images`);
    for (const unit of prepared.units)
      expect(unit.materialBindings).toEqual([
        { path: ['nodes', 0, 'widgets_values', 0], comfyUIInput: fixture.imageReference },
      ]);
  });

  it('rejects a folder without manifest.json', async () => {
    const root = fixtureRoot('comfy-package');
    expect((await failure(root)).code).toBe('MANIFEST_MISSING');
  });

  it('rejects tampered bytes, added files and missing files through the M11 verifier', async () => {
    const tampered = writeFixturePackage(fixtureRoot('comfy-package'), { mode: 'i2v' });
    appendFileSync(join(tampered.directory, 'segments.json'), ' ');
    expect((await failure(tampered.directory)).code).toBe('PACKAGE_INTEGRITY');

    const added = writeFixturePackage(fixtureRoot('comfy-package'), { mode: 't2v' });
    writeFileSync(join(added.directory, 'extra.txt'), 'x');
    expect((await failure(added.directory)).code).toBe('PACKAGE_INTEGRITY');

    const missing = writeFixturePackage(fixtureRoot('comfy-package'), { mode: 't2v' });
    rmSync(join(missing.directory, 'prompts', missing.unitIds[0] as string), { recursive: true });
    expect((await failure(missing.directory)).code).toBe('PACKAGE_INTEGRITY');
  });

  it('rejects a junction inside the package', async () => {
    const fixture = writeFixturePackage(fixtureRoot('comfy-package'), { mode: 't2v' });
    const outside = fixtureRoot('comfy-package-outside');
    mkdirSync(join(outside, 'secret'), { recursive: true });
    try {
      symlinkSync(join(outside, 'secret'), join(fixture.directory, 'linked'), 'junction');
    } catch {
      return; // junction creation unavailable on this host; covered by the M11 verifier tests
    }
    expect((await failure(fixture.directory)).code).toBe('PACKAGE_INTEGRITY');
  });

  it('refuses unsupported adapters and non-image media honestly', async () => {
    const adapter = writeFixturePackage(fixtureRoot('comfy-package'), {
      mode: 't2v',
      adapterVersion: 'other-adapter/1',
    });
    expect((await failure(adapter.directory)).code).toBe('PACKAGE_UNSUPPORTED');
    const video = writeFixturePackage(fixtureRoot('comfy-package'), {
      mode: 'i2v',
      materialCategory: 'videos',
    });
    expect((await failure(video.directory)).code).toBe('PACKAGE_UNSUPPORTED');
  });

  it('refuses a package whose prompt file differs from the graph prompt', async () => {
    const fixture = writeFixturePackage(fixtureRoot('comfy-package'), {
      mode: 't2v',
      promptFileOverride: '被替换的提示词',
    });
    rewriteChecksums(fixture.directory);
    const error = await failure(fixture.directory);
    expect(error.code).toBe('PACKAGE_INTEGRITY');
    expect(error.detail).toBe('工作流中的提示词与包内提示词不一致。');
  });

  it('rejects relative paths', async () => {
    expect((await failure('relative/path')).code).toBe('FILE_UNREADABLE');
  });
});
