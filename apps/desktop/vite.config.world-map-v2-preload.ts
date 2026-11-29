import { defineConfig } from 'vite';
import { resolve } from 'node:path';
export default defineConfig({
  build: {
    lib: {
      entry: resolve(__dirname, 'src/preload/world-map-v2-standalone.ts'),
      formats: ['cjs'],
      fileName: () => 'preload.cjs',
    },
    outDir: resolve(__dirname, '../../.tmp/full/standalone'),
    emptyOutDir: false,
    minify: false,
    rollupOptions: { external: ['electron'] },
  },
});
