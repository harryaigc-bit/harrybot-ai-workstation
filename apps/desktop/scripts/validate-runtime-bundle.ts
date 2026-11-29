/**
 * Build-time check used by package-desktop.cjs: load a runtime bundle directory with the real
 * KnowledgePackLoader (default loader = pinned sealed PACK-v001 identity + SHA-256, format /
 * schema / content version, module integrity, graduation policy) and require a fully READY pack.
 * A DEGRADED pack (an optional module missing) is rejected for a shipped bundle.
 *
 * Exit code 0 only when the bundle loads READY; 1 otherwise. Never prints paths.
 */

import { KnowledgePackLoader, createDirectoryPackSource } from '@hairuibo/facs-knowledge-core';

const dir = process.argv[2];
if (dir === undefined || dir.length === 0) {
  console.error('usage: validate-runtime-bundle <bundle dir>');
  process.exit(2);
}

const loader = new KnowledgePackLoader();
const result = loader.load(createDirectoryPackSource(dir));
if (!result.ok) {
  console.error(`bundle rejected: ${result.error.code} ${result.error.message}`);
  process.exit(1);
}
if (result.state !== 'READY' || result.degradedModules.length > 0) {
  console.error(
    `bundle is ${result.state}; degraded modules: ${result.degradedModules.map((m) => m.moduleId).join(',')}`,
  );
  process.exit(1);
}
const active = loader.getStatus().active;
console.warn(
  JSON.stringify({
    state: result.state,
    sourcePackId: active?.sourcePackId,
    contentVersion: active?.contentVersion,
  }),
);
