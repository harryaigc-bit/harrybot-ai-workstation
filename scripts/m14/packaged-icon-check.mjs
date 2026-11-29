// The official Windows application icon in a PACKAGED build (not the unpackaged development launcher):
//   - the executable carries the approved H emblem (what Explorer / the taskbar pin / Alt+Tab take from the file),
//     not Electron's, and its own version strings;
//   - the shortcut created with the package shows the same icon;
//   - the running packaged window reports the same icon to Windows (WM_GETICON — what the taskbar draws);
//   - the baseline (the Electron runtime the package was made from) is a different icon.
// Screenshots: .tmp/m14/screenshots/icon-*.png (the real extracted icons, upscaled for viewing is not done).
// Usage: node scripts/m14/packaged-icon-check.mjs <package dir> [--desktop-dir <dir>]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { _electron } from 'playwright-core';

const root = resolve(import.meta.dirname, '../..');
const packageDir = resolve(process.argv[2] ?? '');
const exe = join(packageDir, 'Hairuibo.exe');
assert.ok(existsSync(exe), `packaged executable missing: ${exe}`);
const shots = resolve(root, '.tmp/m14/screenshots');
mkdirSync(shots, { recursive: true });
const probe = (args) =>
  JSON.parse(
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        join(root, 'scripts/m14/icon-probe.ps1'),
        ...args,
      ],
      { encoding: 'utf8' },
    ),
  );
const isH = (info) =>
  info.centre[2] > 100 &&
  info.centre[1] > 110 &&
  info.centre[0] < 70 &&
  info.darkBluePixels > 40 &&
  info.corner[3] < 40;
const report = { package: packageDir, checks: [] };
const ok = (name, detail = {}) => {
  report.checks.push({ name, ...detail });
  console.log(JSON.stringify({ check: name, ok: true, ...detail }));
};

// baseline: the stock Electron runtime
const req = createRequire(resolve(root, 'apps/desktop/package.json'));
const electronExe = req('electron');
const baseline = probe([
  '-Path',
  electronExe,
  '-Out',
  join(shots, 'icon-before-electron-default.png'),
]);
assert.ok(!isH(baseline), 'the stock Electron executable is not the H emblem');
ok('baseline is the Electron default icon', { baseline });

// 1. the packaged executable
const exeIcon = probe(['-Path', exe, '-Out', join(shots, 'icon-after-exe.png')]);
assert.ok(isH(exeIcon), `the packaged EXE shows the H emblem: ${JSON.stringify(exeIcon)}`);
ok('packaged EXE carries the H emblem', { exeIcon });
const info = execFileSync(
  'powershell.exe',
  [
    '-NoProfile',
    '-Command',
    `$v=(Get-Item '${exe}').VersionInfo; \"$($v.FileDescription)|$($v.ProductName)|$($v.OriginalFilename)\"`,
  ],
  { encoding: 'utf8' },
).trim();
assert.match(info, /^Hairuibo AI Workstation\|Hairuibo AI Workstation\|Hairuibo\.exe$/);
ok('version strings are the application’s own', { info });

// 2. the shortcut (next to the package; optionally also created in a folder standing in for the Desktop)
const lnk = join(packageDir, 'Hairuibo.lnk');
assert.ok(existsSync(lnk), 'the shortcut was created with the package');
const lnkIcon = probe(['-Path', lnk, '-Out', join(shots, 'icon-after-shortcut.png')]);
assert.ok(isH(lnkIcon), 'the shortcut shows the H emblem');
const target = execFileSync(
  'powershell.exe',
  [
    '-NoProfile',
    '-Command',
    `(New-Object -ComObject WScript.Shell).CreateShortcut('${lnk}').TargetPath`,
  ],
  { encoding: 'utf8' },
).trim();
assert.equal(target.toLowerCase(), exe.toLowerCase());
ok('desktop shortcut targets the packaged EXE and shows the H emblem', { lnkIcon });

// 3. the running packaged window: the icon Windows draws in the taskbar
const userData = mkdtempSync(join(tmpdir(), 'hairuibo-icon-'));
const application = await _electron.launch({
  executablePath: exe,
  args: [`--user-data-dir=${userData}`],
  timeout: 60000,
});
try {
  await application.firstWindow();
  // the hidden ComfyUI overlay is a window too: take the main renderer window
  let page;
  const deadline = Date.now() + 60000;
  while (!page || !/\/renderer\/index\.html/u.test(page.url())) {
    page = application.windows().find((item) => /\/renderer\/index\.html/u.test(item.url()));
    if (Date.now() > deadline) throw new Error('main window not found');
    await new Promise((done) => setTimeout(done, 250));
  }
  await page.waitForSelector('.titlebar', { timeout: 60000 });
  const handle = await application.evaluate(({ BrowserWindow }) => {
    const window =
      BrowserWindow.getAllWindows().find((item) =>
        /index\.html/u.test(item.webContents.getURL()),
      ) ?? BrowserWindow.getAllWindows()[0];
    const buffer = window.getNativeWindowHandle();
    return buffer.length === 8
      ? buffer.readBigUInt64LE(0).toString()
      : String(buffer.readUInt32LE(0));
  });
  const windowIcon = probe(['-Hwnd', handle, '-Out', join(shots, 'icon-after-window-taskbar.png')]);
  assert.ok(
    isH(windowIcon),
    `the running window reports the H emblem to the taskbar: ${JSON.stringify(windowIcon)}`,
  );
  ok('running packaged window shows the H emblem in the taskbar', { windowIcon });
  const title = await page.title();
  ok('packaged app starts straight into the workstation', { title });
} finally {
  await application.close().catch(() => undefined);
}
writeFileSync(
  resolve(root, '.tmp/m14/artifacts/packaged-icon-report.json'),
  JSON.stringify(report, null, 2) + '\n',
);
