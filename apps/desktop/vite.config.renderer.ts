/**
 * Vite config for React Renderer
 *
 * Standard Vite + React setup for the Electron renderer process.
 * The renderer is a regular web app loaded by Electron's BrowserWindow.
 * In dev mode, Vite serves the app at localhost:5173.
 * In production, it builds to dist/renderer/.
 */

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [react(), {
    name: 'development-csp',
    apply: 'serve',
    transformIndexHtml(html) {
      return html.replace("connect-src 'self'", "connect-src 'self' ws://localhost:5173");
    },
  }],
  root: resolve(__dirname, 'src/renderer'),
  base: './',
  build: {
    outDir: resolve(__dirname, 'dist/renderer'),
    emptyDirFirst: true,
    rollupOptions: {
      // M12: the ComfyUI import overlay is a separate workstation-owned page in its own view.
      input: {
        main: resolve(__dirname, 'src/renderer/index.html'),
        'comfy-overlay': resolve(__dirname, 'src/renderer/comfy-overlay.html'),
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  resolve: {
    alias: {
      '@hairuibo/shared-types': resolve(__dirname, '../../packages/shared-types/src'),
      '@hairuibo/ipc-contracts': resolve(__dirname, '../../packages/ipc-contracts/src'),
      '@hairuibo/ui': resolve(__dirname, '../../packages/ui/src'),
    },
  },
});
