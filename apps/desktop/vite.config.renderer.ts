/**
 * Vite config for React Renderer
 *
 * Standard Vite + React setup for the Electron renderer process.
 * The renderer is a regular web app loaded by Electron's BrowserWindow.
 * In dev mode, Vite serves the app at localhost:5173.
 * In production, it builds to dist/renderer/.
 */

import { createHash } from 'node:crypto';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [react(), {
    name: 'development-csp',
    apply: 'serve',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const hashes = Array.from(html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi))
          .filter(([, attrs, body]) => body && !/\bsrc\s*=/i.test(attrs ?? ''))
          .map(([, , body]) => "'sha256-" + createHash('sha256').update(body!).digest('base64') + "'");
        return html.replace("script-src 'self'", ["script-src 'self'", ...hashes].join(' '))
          .replace("connect-src 'self'", "connect-src 'self' ws://localhost:5173");
      },
    },
  }],
  root: resolve(__dirname, 'src/renderer'),
  base: './',
  build: {
    outDir: resolve(__dirname, 'dist/renderer'),
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      // M12: the ComfyUI import overlay is a separate workstation-owned page in its own view.
      input: {
        main: resolve(__dirname, 'src/renderer/index.html'),
        'comfy-overlay': resolve(__dirname, 'src/renderer/comfy-overlay.html'),
      },
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three') || id.includes('node_modules\\three')) {
            return 'vendor-three';
          }
        },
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
    },
  },
});
