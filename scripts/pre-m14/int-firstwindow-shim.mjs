// Pre-M14 integration acceptance — loader shim for the SEALED M09 / M10 Electron drivers.
// Those drivers (written before M12 added the workstation overlay) take `electronApp.firstWindow()`
// as the main Renderer. The application now also opens an overlay window, which can come first.
// This shim (loaded with `node --import`) makes `firstWindow()` wait for the main Renderer page
// (`.../renderer/index.html`). The sealed driver files are NOT modified; nothing else changes.
import { _electron } from 'playwright-core';

const launch = _electron.launch.bind(_electron);
_electron.launch = async (...args) => {
  const application = await launch(...args);
  application.firstWindow = async () => {
    const deadline = Date.now() + 60000;
    for (;;) {
      const page = application
        .windows()
        .find((candidate) => /\/renderer\/index\.html$/u.test(candidate.url()));
      if (page) return page;
      if (Date.now() > deadline) throw new Error('main Renderer window not found');
      await new Promise((done) => setTimeout(done, 250));
    }
  };
  return application;
};
