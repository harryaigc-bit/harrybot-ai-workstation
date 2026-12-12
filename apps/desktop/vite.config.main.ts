/**
 * Vite config for Electron Main Process
 *
 * Builds the main process TypeScript source to CJS format.
 * Electron main process requires CommonJS modules.
 * Externalizes 'electron', Node.js built-ins, and the native `better-sqlite3`
 * driver. The native driver loads a `.node` binary at runtime via a dynamic
 * require, so it must NEVER be bundled: Rollup cannot resolve the binary and
 * would emit a broken dynamic require pointing at a non-existent `build/`
 * path (HAIRUIBO_DB_E_0001 in the packaged main process). It stays an external
 * runtime dependency, resolved by Node/Electron from node_modules.
 */

import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { builtinModules } from 'node:module';

export default defineConfig({
  build: {
    lib: {
      // The WorldMap V2 portability job runs in its own thread, so it is a second entry file.
      entry: {
        index: resolve(__dirname, 'src/main/index.ts'),
        'gemini-creative-worker': resolve(__dirname, 'src/main/agent/gemini-creative-worker.ts'),
        'agent-stdio': resolve(__dirname, 'src/main/agent/stdio.ts'),
        'doubao-cli': resolve(__dirname, 'src/main/agent/doubao-cli.ts'),
        'world-map-v2-worker': resolve(
          __dirname,
          'src/main/world-map-v2-host/portability-worker.ts',
        ),
      },
      formats: ['cjs'],
      fileName: (_format, name) => `${name}.cjs`,
    },
    outDir: resolve(__dirname, 'dist/main'),
    emptyOutDir: true,
    minify: 'esbuild',
    sourcemap: false,
    rollupOptions: {
      external: [
        'electron',
        '@prompt-skills/h3-prompt-director',
        // Native driver: loads build/Release/better_sqlite3.node at runtime.
        /^better-sqlite3($|[/\\])/,
        ...builtinModules,
        ...builtinModules.map((m) => `node:${m}`),
      ],
      // Shared chunks stay next to index.cjs: code in them resolves its renderer / preload paths from __dirname.
      output: { dynamicImportInCjs: true },
    },
  },
});
