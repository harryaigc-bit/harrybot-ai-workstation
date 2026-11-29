// PRE-M14 audit-only Vitest config: runs scripts/pre-m14/*.audit.test.ts with the Desktop app as root
// so that application modules resolve their own dependencies exactly as in the product tests.
import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

const here = __dirname.split(String.fromCharCode(92)).join('/');

export default defineConfig({
  root: resolve(__dirname, '../../apps/desktop'),
  resolve: { dedupe: ['react', 'react-dom'] },
  server: { fs: { allow: [resolve(__dirname, '../..')] } },
  test: {
    environment: 'node',
    include: [`${here}/*.audit.test.ts`],
    testTimeout: 120000,
  },
});
