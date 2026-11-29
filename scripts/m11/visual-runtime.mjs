// Actual production Electron views, with persisted A10 facts. No mock API/data or dialog replacement.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { _electron } from 'playwright-core';
import { createRuntimeErrorMonitor, assertRendererSandbox } from '../m09/runtime-error-monitor.mjs';
const config = JSON.parse(
  readFileSync(resolve('.tmp/m11/artifacts/a10-runtime-config.json'), 'utf8'),
);
const req = createRequire(resolve('apps/desktop/package.json')),
  errors = createRuntimeErrorMonitor(),
  views = [];
let application;
try {
  application = await _electron.launch({
    executablePath: req('electron'),
    args: [resolve('scripts/m11/electron-bootstrap.cjs')],
    env: {
      ...process.env,
      HAIRUIBO_ELECTRON_DEV_SERVER_URL: '',
      M11_SMOKE_USER_DATA: config.userData,
    },
  });
  errors.watch(application);
  const page = await application.firstWindow();
  page.setDefaultTimeout(90000);
  await page.waitForSelector('h1');
  await assertRendererSandbox(page);
  for (const size of [
    { width: 1024, height: 768 },
    { width: 1280, height: 800 },
    { width: 1600, height: 1000 },
  ]) {
    await application.evaluate(
      ({ BrowserWindow }, size) =>
        BrowserWindow.getAllWindows()[0].setSize(size.width, size.height),
      size,
    );
    for (const project of config.projects.filter((project) => !project.image)) {
      await page.getByRole('button', { name: '资料库', exact: true }).click();
      await page.evaluate(async (project) => {
        await window.hairuiboAPI.closeProject();
        await window.hairuiboAPI.openProject({ projectId: project.id, projectRoot: project.root });
      }, project);
      await page.getByRole('button', { name: '工作流', exact: true }).click();
      await page.getByText('当前项目已连接', { exact: true }).waitFor();
      await page.locator('.wf-notice[role="status"]').waitFor({ state: 'hidden' });
      assert.equal(await page.locator('.wf-card').count(), 5);
      assert.ok((await page.locator('.workflow-page').textContent()).includes('尚未选择内容'));
      assert.ok(
        await page.getByRole('button', { name: '一键导出工作流包', exact: true }).isDisabled(),
      );
      const basename = `.tmp/m11/artifacts/a11-${size.width}x${size.height}-${project.kind}`;
      await page.screenshot({
        path: resolve(basename + '-page.png'),
        fullPage: true,
        animations: 'disabled',
      });
      await page.getByRole('button', { name: '选择导出内容', exact: true }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel('作品', { exact: true }).selectOption(project.selection.workId);
      await dialog
        .getByLabel(project.kind === 'MOVIE' ? '幕' : '集', { exact: true })
        .selectOption(project.selection.actOrEpisodeId);
      const intervalList = dialog.locator('[aria-label="所选范围的时间线业务段"]');
      assert.ok((await intervalList.textContent()).includes('600 秒'));
      assert.ok((await intervalList.textContent()).includes('300 秒'));
      assert.ok((await intervalList.textContent()).includes('未准备好'));
      await page.screenshot({ path: resolve(basename + '-division.png'), animations: 'disabled' });
      await dialog.getByRole('button', { name: '导出段', exact: true }).click();
      assert.ok(
        await dialog.getByRole('button', { name: '确认并读取内容', exact: true }).isDisabled(),
      );
      await dialog.getByLabel('段', { exact: true }).selectOption(project.segmentId);
      assert.ok((await dialog.textContent()).includes('600 秒'));
      const geometry = await page.evaluate(() => {
        const dialog = document.querySelector('.wf-dialog'),
          rect = dialog.getBoundingClientRect();
        return {
          viewport: { width: innerWidth, height: innerHeight },
          noHorizontalPageOverflow: document.documentElement.scrollWidth <= innerWidth,
          dialogWithinViewport:
            rect.left >= 0 &&
            rect.right <= innerWidth &&
            rect.top >= 0 &&
            rect.bottom <= innerHeight,
          dialogNoHorizontalOverflow: dialog.scrollWidth <= dialog.clientWidth,
          enabledConfirmation: ![...dialog.querySelectorAll('button')].find(
            (button) => button.textContent === '确认并读取内容',
          ).disabled,
        };
      });
      assert.ok(geometry.noHorizontalPageOverflow);
      assert.ok(geometry.dialogWithinViewport);
      assert.ok(geometry.dialogNoHorizontalOverflow);
      assert.ok(geometry.enabledConfirmation);
      await page.screenshot({ path: resolve(basename + '-scope.png'), animations: 'disabled' });
      await dialog.getByRole('button', { name: '取消', exact: true }).click();
      await page.getByRole('button', { name: '工作流模板', exact: true }).click();
      assert.equal(await page.locator('.wf-template').count(), 1);
      await page.getByRole('button', { name: '导出记录', exact: true }).click();
      await page.locator('.wf-notice[role="status"]').waitFor({ state: 'hidden' });
      assert.equal(await page.locator('.wf-record').count(), 2);
      await page.screenshot({
        path: resolve(basename + '-records.png'),
        fullPage: true,
        animations: 'disabled',
      });
      views.push({
        ...size,
        kind: project.kind,
        ...geometry,
        pageScreenshot: basename + '-page.png',
        dialogScreenshot: basename + '-scope.png',
        divisionScreenshot: basename + '-division.png',
        recordsScreenshot: basename + '-records.png',
      });
      console.log(JSON.stringify({ size, kind: project.kind, passed: true }));
    }
  }
  await application.close();
  application = null;
  const proof = {
    pass: true,
    actualProductionRuntime: true,
    views,
    ...errors.assertClean(),
    manualInspection: 'REQUIRED_BY_ROOT',
    liveComfyUI: 'NOT_TESTED',
  };
  writeFileSync(
    resolve('.tmp/m11/artifacts/a11-visual-runtime-proof.json'),
    JSON.stringify(proof, null, 2) + '\n',
  );
  console.log(JSON.stringify({ pass: true, views: views.length, screenshots: views.length * 4 }));
} finally {
  if (application) await application.close();
}
