/**
 * Vitest configuration for @hairuibo/blocking-preview
 */

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    // Per-test environment override via @vitest-environment jsdom
  },
});
