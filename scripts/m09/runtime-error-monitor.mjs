import assert from 'node:assert/strict';

/** Passive observation only: never suppress process errors or alter the application's handlers. */
export function createRuntimeErrorMonitor() {
  const errors = { pageErrors: [], consoleErrors: [], fatalErrors: [] };
  const watched = new WeakSet();
  const fatal = /FATAL ERROR|uncaught(?:Exception| exception)|(?:renderer|main process).*crash/i;
  function watchPage(page) {
    if (watched.has(page)) return;
    watched.add(page);
    page.on('pageerror', (error) => errors.pageErrors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.consoleErrors.push(message.text());
    });
    page.on('crash', () => errors.fatalErrors.push('Renderer crashed'));
  }
  return {
    watch(application) {
      application.on('window', watchPage);
      for (const page of application.windows()) watchPage(page);
      const process = application.process();
      let diagnostics = '';
      process.stderr.on('data', (chunk) => {
        diagnostics = (diagnostics + chunk.toString()).slice(-16000);
        if (fatal.test(diagnostics)) errors.fatalErrors.push(diagnostics);
      });
      process.on('exit', (code, signal) => {
        if (signal || (typeof code === 'number' && code !== 0))
          errors.fatalErrors.push(`Electron exited with code ${code}, signal ${signal ?? 'none'}`);
      });
    },
    assertClean() {
      const counts = Object.fromEntries(
        Object.entries(errors).map(([key, values]) => [key, values.length]),
      );
      assert.ok(
        Object.values(counts).every((count) => count === 0),
        `Electron runtime errors: ${JSON.stringify(errors)}`,
      );
      return counts;
    },
  };
}

export async function assertRendererSandbox(page) {
  const security = await page.evaluate(() => ({
    rawNode: typeof window.require,
    rawProcess: typeof window.process,
    rawIpc: typeof window.hairuiboAPI.ipcRenderer,
  }));
  assert.deepEqual(security, {
    rawNode: 'undefined',
    rawProcess: 'undefined',
    rawIpc: 'undefined',
  });
}
