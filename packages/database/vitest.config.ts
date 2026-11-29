import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    testTimeout: 30000,
    // Use 'forks' pool instead of default 'threads' — better-sqlite3's native
    // .node binding cannot be reliably resolved from worker_threads, causing
    // "Could not locate the bindings file" even when require() succeeds.
    // The forks pool (child_process.fork) has correct module resolution.
    pool: 'forks',
  },
});
