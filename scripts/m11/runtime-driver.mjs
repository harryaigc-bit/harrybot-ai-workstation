// Drives the actual packaged Electron application and genuine Windows file/folder dialogs.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync, cpSync, mkdirSync, renameSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { _electron } from 'playwright-core';
import { createRuntimeErrorMonitor, assertRendererSandbox } from '../m09/runtime-error-monitor.mjs';
const config = JSON.parse(
  readFileSync(resolve('.tmp/m11/artifacts/a10-runtime-config.json'), 'utf8'),
);
assert.equal(config.testOnly, true);
const req = createRequire(resolve('apps/desktop/package.json'));
const errors = createRuntimeErrorMonitor(),
  steps = [],
  packages = [],
  nativeDialogs = [];
let application, page;
const step = (name) => {
  steps.push(name);
  console.log(JSON.stringify({ step: name }));
};
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
async function launch() {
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
  page = await application.firstWindow();
  page.setDefaultTimeout(90000);
  await page.waitForSelector('h1');
  assert.ok(page.url().startsWith('file://'));
  await assertRendererSandbox(page);
}
async function open(project) {
  await page.getByRole('button', { name: '资料库', exact: true }).click();
  await page.evaluate(async (project) => {
    await window.hairuiboAPI.closeProject();
    await window.hairuiboAPI.openProject({ projectId: project.id, projectRoot: project.root });
  }, project);
  await page.getByRole('button', { name: '工作流', exact: true }).click();
  await page.getByText('当前项目已连接', { exact: true }).waitFor();
  await page.locator('.wf-notice[role="status"]').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('.wf-card').count(), 5);
  assert.ok(await page.getByRole('button', { name: '一键导出工作流包', exact: true }).isDisabled());
  await page.getByRole('button', { name: '工作流模板', exact: true }).click();
  const saved = page.locator('.wf-template').first();
  if (await saved.count())
    await saved.getByRole('button', { name: '立即使用', exact: true }).click();
  else await page.getByRole('button', { name: '工作流导出', exact: true }).click();
}
function nativeDialog(title, path) {
  return new Promise((done, reject) => {
    const child = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-File',
        resolve('scripts/m11/native-dialog.ps1'),
        '-Title',
        title,
        '-SelectedPath',
        path,
      ],
      { windowsHide: true, env: process.env },
    );
    let output = '';
    child.stdout.on('data', (chunk) => {
      output += chunk;
    });
    child.stderr.on('data', (chunk) => {
      output += chunk;
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      console.log(output.trim());
      if (code === 0) {
        nativeDialogs.push({ title, path });
        done();
      } else reject(new Error('Actual Windows dialog automation failed: ' + output));
    });
  });
}
async function importTemplate(mode) {
  await page.getByRole('button', { name: '工作流模板', exact: true }).click();
  const picker = nativeDialog('导入外部工作流', config.templates[mode]);
  await Promise.all([
    picker,
    page.getByRole('button', { name: '导入外部工作流', exact: true }).click(),
  ]);
  const modal = page.getByRole('dialog');
  await modal.getByRole('heading', { name: '工作流分析结果', exact: true }).waitFor();
  await modal.getByLabel('模板名称').fill(`真实H3${mode}测试模板`);
  await modal.getByRole('button', { name: '保存为我的模板', exact: true }).click();
  await modal.getByRole('heading', { name: '模板已保存', exact: true }).waitFor();
  await modal.getByRole('button', { name: '立即使用', exact: true }).click();
  await page.getByRole('heading', { name: '当前导出内容', exact: true }).waitFor();
}
async function select(project, mode) {
  await page.getByRole('button', { name: /^(选择导出内容|更换内容)$/ }).click();
  const modal = page.getByRole('dialog');
  await modal.getByLabel('作品', { exact: true }).selectOption(project.selection.workId);
  await modal
    .getByLabel(project.kind === 'MOVIE' ? '幕' : '集', { exact: true })
    .selectOption(project.selection.actOrEpisodeId);
  if (mode === 'SEGMENT') {
    await modal.getByRole('button', { name: '导出段', exact: true }).click();
    assert.ok(
      await modal.getByRole('button', { name: '确认并读取内容', exact: true }).isDisabled(),
    );
    await modal.getByLabel('段', { exact: true }).selectOption(project.segmentId);
  } else
    assert.equal(
      await modal
        .getByRole('button', { name: project.kind === 'MOVIE' ? '导出幕' : '导出集', exact: true })
        .getAttribute('aria-pressed'),
      'true',
    );
  await page.screenshot({
    path: resolve(
      `.tmp/m11/artifacts/a10-${project.kind}-${project.image ? 'i2v' : 't2v'}-${mode}-source.png`,
    ),
  });
  await modal.getByRole('button', { name: '确认并读取内容', exact: true }).click();
  await page.getByRole('button', { name: '更换内容', exact: true }).waitFor();
  await page.locator('.wf-notice[role="status"]').waitFor({ state: 'hidden' });
  assert.ok((await page.locator('.workflow-page').textContent()).includes('个内部生成单元'));
}
async function check() {
  await page.getByRole('button', { name: '检查导出内容', exact: true }).click();
  await page.getByText('检查通过，可准备本地导出包', { exact: false }).waitFor();
  assert.ok(await page.getByRole('button', { name: '一键导出工作流包', exact: true }).isEnabled());
}
function inspect(directory) {
  const checksums = JSON.parse(readFileSync(join(directory, 'checksums.json'), 'utf8'));
  assert.equal(checksums.schemaVersion, 'hairuibo-workflow-checksums/1');
  for (const file of checksums.files) {
    assert.ok(!file.path.includes('..') && !file.path.includes('\\'));
    const bytes = readFileSync(join(directory, file.path));
    assert.equal(bytes.length, file.sizeBytes);
    assert.equal(hash(bytes), file.hashSha256);
  }
  const manifest = JSON.parse(readFileSync(join(directory, 'manifest.json'), 'utf8'));
  assert.equal(manifest.liveTargetLoad, 'NOT_TESTED');
  assert.equal(manifest.cloudExecutionImplemented, false);
  for (const unit of manifest.snapshot.segments.flatMap((segment) => segment.units)) {
    const graph = JSON.parse(
      readFileSync(join(directory, 'workflows', unit.generationSegmentId, 'workflow.json'), 'utf8'),
    );
    assert.ok(graph.nodes.some((node) => node.type === 'MiniMaxH3ImageToVideo'));
    const prompt = readFileSync(
      join(directory, 'prompts', unit.generationSegmentId, 'prompt.txt'),
      'utf8',
    );
    assert.equal(prompt.trimEnd(), unit.prompt.trimEnd());
    if (unit.assets.length)
      for (const asset of unit.assets)
        assert.ok(
          manifest.materials.some(
            (material) =>
              material.assetVersionId === asset.assetVersionId && material.role === asset.role,
          ),
        );
  }
  return {
    location: directory,
    exportId: manifest.exportId,
    manifestHashSha256: hash(readFileSync(join(directory, 'manifest.json'))),
    checksumsHashSha256: hash(readFileSync(join(directory, 'checksums.json'))),
    fileCount: checksums.files.length + 1,
    manifest,
  };
}
async function publish(project, mode) {
  await select(project, mode);
  await check();
  const before = new Set(readdirSync(config.exports));
  const picker = nativeDialog('选择工作流导出目录', config.exports);
  await Promise.all([
    picker,
    page.getByRole('button', { name: '一键导出工作流包', exact: true }).click(),
  ]);
  await page.getByText('导出包与项目记录已写入。', { exact: false }).waitFor();
  const created = readdirSync(config.exports).filter((name) => !before.has(name));
  assert.equal(created.length, 1);
  const proof = inspect(join(config.exports, created[0]));
  assert.equal(proof.manifest.snapshot.selection.mode, mode);
  assert.equal(proof.manifest.snapshot.selection.projectId, project.id);
  if (!project.image) {
    assert.equal(proof.manifest.snapshot.segments[0].durationSeconds, 600);
    assert.ok(proof.manifest.units.length > 1);
    assert.equal(proof.manifest.snapshot.skipped.length, mode === 'DIVISION' ? 1 : 0);
  } else assert.ok(proof.manifest.materials.length > 0);
  packages.push({ ...proof, manifest: undefined });
  step(
    `${project.kind}/${project.image ? 'i2v' : 't2v'}/${mode}: native destination dialog, physical package + scoped record, independent hashes`,
  );
  return proof;
}
try {
  await launch();
  for (const project of config.projects) {
    await open(project);
    await importTemplate(project.image ? 'i2v' : 't2v');
    step(
      `${project.kind}/${project.image ? 'i2v' : 't2v'}: actual native external JSON → Main analysis → saved mapping`,
    );
    await publish(project, 'DIVISION');
    if (!project.image) await publish(project, 'SEGMENT');
    await page.getByRole('button', { name: '导出记录', exact: true }).click();
    assert.equal(await page.locator('.wf-record').count(), project.image ? 1 : 2);
  }
  const movie = config.projects[0];
  await open(movie);
  await select(movie, 'DIVISION');
  await check();
  await page.getByRole('button', { name: '调整本次导出', exact: true }).click();
  await page.getByLabel('本次模型策略', { exact: true }).selectOption('UNIFORM');
  await page.getByLabel('模型', { exact: true }).selectOption('veo_3_1');
  assert.ok(await page.getByRole('button', { name: '一键导出工作流包', exact: true }).isDisabled());
  await page.getByRole('button', { name: '检查导出内容', exact: true }).click();
  await page.getByRole('button', { name: '前往作品集重新适配', exact: true }).waitFor();
  assert.ok(await page.getByRole('button', { name: '一键导出工作流包', exact: true }).isDisabled());
  step('actual Renderer model override invalidates old readiness and Main refuses unadapted model');
  const current = await page.evaluate(() => window.hairuiboAPI.getCurrentProjectContext());
  const cross = await page.evaluate(
    async ({ current, foreign }) => {
      try {
        await window.hairuiboAPI.workflow.SOURCE({
          projectId: current.projectId,
          sessionId: current.sessionId,
          requestId: crypto.randomUUID(),
          selection: foreign,
        });
        return null;
      } catch (error) {
        return { code: error.code, message: error.message };
      }
    },
    { current, foreign: config.projects[1].selection },
  );
  assert.ok(cross && /[\u3400-\u9fff]/u.test(cross.message));
  step('real Preload/Main rejects cross-project source');
  await application.close();
  application = null;
  await launch();
  await open(movie);
  await page.getByRole('button', { name: '导出记录', exact: true }).click();
  assert.equal(await page.locator('.wf-record').count(), 2);
  step('complete Electron exit/relaunch reopens persisted templates and two Movie export records');
  const original = packages[0].location,
    moved = original + '-moved-for-proof';
  renameSync(original, moved);
  try {
    await page.getByRole('button', { name: '工作流导出', exact: true }).click();
    await page.getByRole('button', { name: '导出记录', exact: true }).click();
    await page.getByText('文件已移动或不存在', { exact: true }).waitFor();
  } finally {
    renameSync(moved, original);
  }
  step('actual moved export folder is reported missing, never fabricated available');
  const clean = join(config.root, 'clean-inspection');
  mkdirSync(clean);
  for (const exported of packages) {
    const target = join(clean, exported.exportId);
    cpSync(exported.location, target, { recursive: true });
    const copied = inspect(target);
    assert.equal(copied.manifestHashSha256, exported.manifestHashSha256);
    assert.equal(copied.checksumsHashSha256, exported.checksumsHashSha256);
    exported.cleanCopy = target;
  }
  step(
    'all five physical packages independently reopened from clean copied directories with SHA-256 equality',
  );
  await application.close();
  application = null;
  const proof = {
    pass: true,
    ...errors.assertClean(),
    steps,
    nativeDialogs,
    packages,
    testOnly: true,
    provenance: config.provenance,
    actualProductionMainPreloadRenderer: true,
    nativeDialogSubstitution: false,
    liveComfyUI: config.liveComfyUI,
    liveVendorGeneration: config.liveVendorGeneration,
  };
  writeFileSync(
    resolve('.tmp/m11/artifacts/a10-runtime-proof.json'),
    JSON.stringify(proof, null, 2) + '\n',
  );
  console.log(
    JSON.stringify({
      pass: true,
      scenarios: steps.length,
      packages: packages.length,
      nativeDialogs: nativeDialogs.length,
    }),
  );
} catch (error) {
  if (page)
    await page
      .screenshot({ path: resolve('.tmp/m11/artifacts/a10-runtime-failure.png'), timeout: 5000 })
      .catch(() => {});
  throw error;
} finally {
  if (application) await application.close();
}
