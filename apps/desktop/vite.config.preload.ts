/**
 * Vite config for Electron Preload Script
 *
 * Builds the preload script to CJS format.
 * Preload scripts run in a sandboxed environment with limited access.
 * Externalizes 'electron' — only contextBridge and ipcRenderer are used.
 */

import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { builtinModules } from 'node:module';

export default defineConfig({
  build: {
    lib: {
      entry: resolve(__dirname, 'src/preload/index.ts'),
      formats: ['cjs'],
      fileName: () => 'index.cjs',
    },
    outDir: resolve(__dirname, 'dist/preload'),
    emptyOutDir: false,
    minify: 'esbuild',
    sourcemap: false,
    rollupOptions: {
      external: ['electron', ...builtinModules, ...builtinModules.map((m) => `node:${m}`)],
    },
  },
});
