/**
 * Playwright configuration for Electron E2E tests
 *
 * M01 Final Acceptance — minimal E2E smoke test infrastructure.
 * Uses Playwright's built-in _electron fixture to launch
 * the built Electron application and test the full IPC chain.
 */

import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 30000,
  expect: {
    timeout: 10000,
  },
  fullyParallel: false,
  retries: 0,
  reporter: 'list',
  use: {
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'electron',
      use: {
        // Electron-specific settings will be configured in the test
      },
    },
  ],
});
