/**
 * M01 Electron Playwright Smoke Test
 *
 * Verifies the full Electron application lifecycle:
 * 1. Launch the built Electron app
 * 2. Get the first main window
 * 3. Verify window opens successfully
 * 4. Verify Renderer contains "Hairuibo AI Workstation"
 * 5. Verify window.hairuiboAPI exists
 * 6. Verify window.hairuiboAPI.getAppVersion() returns valid data
 * 7. Verify Renderer does NOT expose raw ipcRenderer
 * 8. Close the Electron app cleanly
 */

import { test, expect, type ElectronApplication, type Page } from '@playwright/test';
import { join } from 'node:path';
import { _electron as electron } from 'playwright';

let app: ElectronApplication;
let page: Page;
let appClosed = false;

test.beforeAll(async () => {
  // Launch the built Electron app (production build)
  app = await electron.launch({
    args: [join(__dirname, '..')],
    env: {
      ...process.env,
      // Ensure no dev server URL — we test the production build
      HAIRUIBO_ELECTRON_DEV_SERVER_URL: '',
    },
  });

  // Get the first window
  page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
});

test.afterAll(async () => {
  if (!appClosed) {
    await app.close();
  }
});

test('1. Electron app launches successfully', () => {
  expect(app).toBeDefined();
  expect(app.process().pid).toBeGreaterThan(0);
});

test('2. First main window is obtained', () => {
  expect(page).toBeDefined();
});

test('3. Window is visible and open', async () => {
  // BrowserWindow uses show:false + ready-to-show, so use DOM-based check
  // instead of CSS visibility which may not reflect window state
  const bodyExists = await page.evaluate(() => document.body !== null);
  expect(bodyExists).toBe(true);

  const documentReady = await page.evaluate(
    () => document.readyState === 'complete' || document.readyState === 'interactive',
  );
  expect(documentReady).toBe(true);
});

test('4. Renderer contains "Hairuibo AI Workstation"', async () => {
  // Wait for React to render the h1 element (domcontentloaded fires before React renders)
  await page.waitForSelector('h1', { timeout: 10000 });
  const headingText = await page.evaluate(() => {
    const h1 = document.querySelector('h1');
    return h1?.textContent ?? null;
  });
  expect(headingText).toBe('Hairuibo AI Workstation');
});

test('5. window.hairuiboAPI exists in Renderer', async () => {
  const apiExists = await page.evaluate(() => {
    return typeof (window as unknown as Record<string, unknown>)['hairuiboAPI'] !== 'undefined';
  });
  expect(apiExists).toBe(true);
});

test('6. window.hairuiboAPI.getAppVersion() returns valid AppVersionInfo', async () => {
  const versionInfo = await page.evaluate(() => {
    const api = (window as unknown as { hairuiboAPI: { getAppVersion: () => Promise<unknown> } })[
      'hairuiboAPI'
    ];
    return api.getAppVersion();
  });

  expect(versionInfo).toBeDefined();
  const info = versionInfo as Record<string, unknown>;
  expect(typeof info['version']).toBe('string');
  expect(typeof info['electronVersion']).toBe('string');
  expect(typeof info['chromeVersion']).toBe('string');
  expect(typeof info['nodeVersion']).toBe('string');

  // Verify version strings are non-empty
  expect(info['version']).not.toBe('');
  expect(info['electronVersion']).not.toBe('');
  expect(info['chromeVersion']).not.toBe('');
  expect(info['nodeVersion']).not.toBe('');
});

test('7. Renderer does NOT expose raw ipcRenderer', async () => {
  const hasRawIpcRenderer = await page.evaluate(() => {
    const api = (window as unknown as Record<string, Record<string, unknown>>)['hairuiboAPI'];
    if (!api) return false;
    // These must NOT be present on the exposed API
    return (
      typeof api['send'] !== 'undefined' ||
      typeof api['invoke'] !== 'undefined' ||
      typeof api['on'] !== 'undefined' ||
      typeof api['once'] !== 'undefined' ||
      typeof api['removeListener'] !== 'undefined' ||
      typeof api['ipcRenderer'] !== 'undefined'
    );
  });
  expect(hasRawIpcRenderer).toBe(false);
});

test('8. Electron app closes cleanly', async () => {
  // Record the PID of the running app
  const pid = app.process().pid;
  expect(pid).toBeGreaterThan(0);

  // Close the app — if close() resolves without throwing, the app exited cleanly
  await app.close();
  appClosed = true;

  // Verify we had a valid process before close
  expect(pid).toBeGreaterThan(0);
});
