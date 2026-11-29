import { createRequire, builtinModules } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(resolve(root, 'apps/desktop/package.json'));
const coreDirectory = resolve(root, 'apps/desktop/node_modules/@prompt-skills/h3-prompt-director');
const coreMetadata = JSON.parse(readFileSync(resolve(coreDirectory, 'package.json'), 'utf8'));
// Resolve only the exact public import export declared by the pinned package.
const coreImport = pathToFileURL(resolve(coreDirectory, coreMetadata.exports['.'].import)).href;
const { build } = require('vite');
const output = resolve(root, '.tmp/m11/artifacts/main-proof');
mkdirSync(output, { recursive: true });
const entry = resolve(output, 'entry.mjs');
writeFileSync(
  entry,
  `export { WorkflowMainService } from ${JSON.stringify(resolve(root, 'apps/desktop/src/main/ipc/workflow-main-service.ts').replaceAll('\\', '/'))};\nexport { workflowIpcError } from ${JSON.stringify(resolve(root, 'apps/desktop/src/main/ipc/workflow-ipc-error.ts').replaceAll('\\', '/'))};\n`,
);
await build({
  configFile: false,
  root: resolve(root, 'apps/desktop'),
  build: {
    emptyOutDir: false,
    outDir: output,
    minify: false,
    lib: { entry, formats: ['es'], fileName: () => 'workflow-main.mjs' },
    rollupOptions: {
      external: [
        ...builtinModules,
        ...builtinModules.map((id) => `node:${id}`),
        'better-sqlite3',
        '@prompt-skills/h3-prompt-director',
      ],
      output: {
        paths: {
          'better-sqlite3': pathToFileURL(require.resolve('better-sqlite3')).href,
          '@prompt-skills/h3-prompt-director': coreImport,
        },
      },
    },
  },
});
