/** Real-account metadata-only follow-up to codex-character-smoke.mjs.
 * Usage: node scripts/agent/codex-character-replay.mjs <smoke output directory>
 * Reuses that isolated profile; never generates more images or opens a live profile.
 */
import { _electron } from 'playwright-core';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
const root = resolve(import.meta.dirname, '../..');
const req = createRequire(join(root, 'apps/desktop/package.json'));
const out = resolve(process.argv[2] ?? 'missing-output');
assert.ok(
  out.startsWith(join(root, '.tmp/m14') + '\\') || out.startsWith(join(root, '.tmp/m14') + '/'),
  'Use only an isolated smoke output',
);
const prior = JSON.parse(readFileSync(join(out, 'evidence.json'), 'utf8'));
const images = prior.messages.filter((m) => m.imageId).map((m) => m.imageId);
const master = prior.references.references.find((r) => r.role === 'TURNAROUND');
assert.ok(master, 'Use output from the current single-sheet smoke test');
const env = {
  ...process.env,
  HAIRUIBO_AGENT_USER_DATA: join(out, 'profile'),
  HAIRUIBO_REFERENCE_LIBRARY_DIR: 'C:/Users/MECHREVO/Desktop/hairuibo-reference-db/v1.9.2',
};
delete env.NODE_OPTIONS;
delete env.ELECTRON_RUN_AS_NODE;
delete env.HAIRUIBO_ELECTRON_DEV_SERVER_URL;
const app = await _electron.launch({
  executablePath: req('electron'),
  args: [join(out, 'bootstrap.cjs')],
  env,
  timeout: 90000,
});
try {
  let page;
  for (let i = 0; i < 100; i++) {
    page = app.windows().find((p) => p.url().includes('/renderer/index.html'));
    if (page) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.ok(page);
  await page.locator('[data-shell]').waitFor();
  await page.evaluate(() => {
    location.hash = '#characters';
  });
  await page.locator('[data-od-id="plat-general"]').click();
  await page.getByRole('heading', { name: '角色资产', exact: true }).waitFor();
  const before = await page.evaluate(
    (s) =>
      window.hairuiboAPI.queryCharacterStateReferences({
        projectId: s.projectId,
        stateId: s.stateId,
      }),
    prior.character,
  );
  await page.getByLabel('打开 Codex 助手', { exact: true }).click();
  await page.evaluate((s) => window.hairuiboCodex.connect(s.projectId), prior.character);
  const read = () => page.evaluate(() => window.hairuiboCodex.read());
  const wait = async (predicate, ms) => {
    const until = Date.now() + ms;
    for (;;) {
      const s = await read();
      if (predicate(s)) return s;
      if (Date.now() > until) throw Error('Codex timeout');
      await new Promise((r) => setTimeout(r, 300));
    }
  };
  await wait((s) => ['ready', 'error'].includes(s.status), 90000);
  await page.evaluate((s) => window.hairuiboCodex.connect(s.projectId), prior.character);
  await wait((s) => ['ready', 'error'].includes(s.status), 90000);
  const started = Date.now();
  const baseline = (await read()).messages.filter((m) => m.role === 'user').length;
  await page
    .getByLabel('发送给 Codex 的指令')
    .fill(
      `验证保存重试：当前角色已有完整总图sheetAssetId=${master.assetId}。不要调用image_gen，禁止生图。调用process_character_sheet处理此总图，然后用完全相同的参数再调用一次；报告两次返回资产ID是否相同。请求编号由软件提供。`,
    );
  await page.getByLabel('发送 Codex 指令', { exact: true }).click();
  const state = await wait(
    (s) =>
      s.messages.filter((m) => m.role === 'user').length > baseline &&
      ['ready', 'error'].includes(s.status),
    180000,
  );
  const after = await page.evaluate(
    (s) =>
      window.hairuiboAPI.queryCharacterStateReferences({
        projectId: s.projectId,
        stateId: s.stateId,
      }),
    prior.character,
  );
  const messages = state.messages.slice(
    state.messages.findIndex((m) => m.role === 'user' && m.text.startsWith('验证保存重试：')),
  );
  const activities = messages.filter((m) => m.role === 'activity').map((m) => m.text);
  const result = {
    at: new Date().toISOString(),
    elapsedSeconds: Math.round((Date.now() - started) / 1000),
    status: state.status,
    model: state.model,
    threadId: state.threadId,
    imagesBefore: images.length,
    imagesAfter: state.messages.filter((m) => m.imageId).length,
    before,
    after,
    messages,
    error: state.error,
  };
  writeFileSync(join(out, 'replay-evidence.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
  assert.equal(state.status, 'ready', state.error);
  assert.equal(result.imagesAfter, 1);
  assert.equal(after.references.length, 5);
  assert.equal(activities.filter((s) => s === '裁切与超分已有总图完成').length, 2);
  assert.equal(activities.filter((s) => s === '裁切与超分已有总图未完成').length, 0);
} finally {
  await app.close();
}
