/**
 * CLI: derive a Runtime Integration Bundle from a sealed pack directory.
 *
 *   pnpm --filter @hairuibo/facs-knowledge-core bundle -- \
 *     --pack <sealed pack dir> --out <empty output dir> [--content-version 1.0.0]
 *
 * The sealed pack is only read. The output directory must be empty or absent
 * and must not be inside the sealed pack. After writing, the bundle is
 * validated with KnowledgePackLoader.validate().
 */

import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { createDirectoryPackSource } from '../directory-pack-source';
import { KnowledgePackLoader } from '../knowledge-pack-loader';
import { buildRuntimeBundle } from '../runtime-bundle-builder';

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function main(): number {
  const packArg = argument('pack');
  const outArg = argument('out');
  if (!packArg || !outArg) {
    console.error('usage: --pack <sealed pack dir> --out <output dir> [--content-version 1.0.0]');
    return 2;
  }
  const packDir = resolve(packArg);
  const outDir = resolve(outArg);
  if (!relative(packDir, outDir).startsWith('..')) {
    console.error('refusing: output directory must not be inside the sealed pack');
    return 2;
  }
  if (existsSync(outDir) && readdirSync(outDir).length > 0) {
    console.error('refusing: output directory is not empty');
    return 2;
  }
  const built = buildRuntimeBundle({
    sealedPack: createDirectoryPackSource(packDir),
    formatVersion: 1,
    schemaVersion: 1,
    contentVersion: argument('content-version') ?? '1.0.0',
    generatedAt: new Date().toISOString(),
  });
  for (const [path, bytes] of built.files) {
    const target = join(outDir, ...path.split('/'));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes);
  }
  const report = new KnowledgePackLoader().validate(createDirectoryPackSource(outDir));
  console.warn(JSON.stringify({ written: built.files.size, validation: report }, null, 2));
  return report.ok ? 0 : 1;
}

process.exitCode = main();
