import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { builtinModules } from 'node:module';
export default defineConfig({
  build: {
    lib: {
      entry: {
        main: resolve(__dirname, 'src/main/world-map-v2/standalone.ts'),
        'portability-worker': resolve(__dirname, 'src/main/world-map-v2/portability-worker.ts'),
      },
      formats: ['cjs'],
      fileName: (_format, name) => name + '.cjs',
    },
    outDir: resolve(__dirname, '../../.tmp/full/standalone'),
    emptyOutDir: false,
    minify: false,
    rollupOptions: {
      output: { chunkFileNames: '[name]-[hash].cjs' },
      external: [
        'electron',
        /^better-sqlite3($|[/\\])/,
        ...builtinModules,
        ...builtinModules.map((m) => `node:${m}`),
      ],
    },
  },
});
