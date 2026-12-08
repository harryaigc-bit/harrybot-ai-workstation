/**
 * Vite config for the M12 ComfyUI overlay preload.
 *
 * Built separately from the main preload so the sandboxed overlay gets a single self-contained
 * CJS file exposing only the overlay channels (sandboxed preloads cannot load shared chunks).
 */

import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { builtinModules } from 'node:module';

export default defineConfig({
  build: {
    lib: {
      entry: resolve(__dirname, 'src/preload/comfy-overlay.ts'),
      formats: ['cjs'],
      fileName: () => 'comfy-overlay.cjs',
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
