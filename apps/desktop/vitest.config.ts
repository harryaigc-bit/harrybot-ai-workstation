/**
 * Vitest configuration for @hairuibo/desktop
 *
 * M01 Engineering Shell — basic test configuration.
 * Tests run in Node environment (not Electron) by default.
 * React component tests use @vitest-environment jsdom per-file directive
 * to avoid the Vitest SSR ESM Proxy dual-React-instance issue
 * (react-dom/server CJS require vs Vitest ESM Proxy wrapper).
 */

import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
  test: {
    // Cap parallel workers. On many-core machines (32 here) the default of ~one worker per core makes
    // every worker cold-import large module graphs at once; the Main tests with 5 s limits (G-02 restart,
    // prompt-workspace, project-restore, Writing Desk) then time out nondeterministically. With 4 workers
    // the whole suite passes in about a minute. Test timeouts are unchanged.
    maxWorkers: 4,
    globals: true,
    environment: 'node',
    // The first test of a file that imports the whole IPC registry pays a cold module-load cost.
    testTimeout: 20000,
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    // Many native suites re-import the whole IPC module graph (vi.resetModules) while ~30 worker
    // forks transform the same graph; measured 0.5 s alone and up to ~15 s inside the full run on a
    // loaded machine. The 5 s default failed different tests on each run without any code change.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts', 'src/**/*.tsx'],
      exclude: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    },
  },
});
