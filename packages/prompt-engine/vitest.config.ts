import { defineConfig } from 'vitest/config';

export default defineConfig({
  // The default 5 s limit fails different tests on each run when the whole workspace runs in parallel
  // (measured well under 1 s per test alone); the assertions are unchanged.
  test: { include: ['src/**/*.test.ts'], pool: 'forks', testTimeout: 30_000, hookTimeout: 30_000 },
});
