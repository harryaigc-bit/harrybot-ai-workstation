import { defineConfig } from 'vite';
import { resolve } from 'node:path';
export default defineConfig({
  root: resolve(__dirname, 'src/renderer/world-map-v2/dev'),
  base: './',
  server: { host: '127.0.0.1', port: 5182, strictPort: true },
  build: { outDir: resolve(__dirname, '../../.tmp/phase2b/harness-build'), emptyOutDir: true },
  resolve: {
    alias: {
      '@hairuibo/shared-types': resolve(__dirname, '../../packages/shared-types/src'),
      '@hairuibo/world-map-core': resolve(__dirname, '../../packages/world-map-core/src'),
    },
  },
});
