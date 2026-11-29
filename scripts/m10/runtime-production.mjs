import assert from 'node:assert/strict';
import { portfolioAction, portfolioReady, portfolioView } from './runtime-portfolio-ui.mjs';
import { view as promptView } from '../m09/runtime-ui.mjs';
export async function produceSegment(page, config, segment, model, media) {
  await page.getByRole('button', { name: '作品集', exact: true }).click();
  await portfolioReady(page);
  await page
    .getByRole('button', { name: `选择第${segment.order + 1}段并打开段间管理`, exact: true })
    .click();
  await portfolioReady(page);
  assert.equal(await page.locator('.pf-three-panels > section').count(), 3);
  assert.equal(await page.getByRole('button', { name: '作品简介', exact: true }).count(), 0);
  await page.getByRole('button', { name: /请添加角色/ }).click();
  const character = page.getByRole('dialog', { name: '添加角色', exact: true });
  await character.getByLabel('正式角色库').selectOption(config.characterId);
  await character.getByLabel('角色定位').fill('主角');
  await character.getByLabel('出场用途').fill('等待消息');
  await character.getByRole('button', { name: '保存角色关联', exact: true }).click();
  await character.waitFor({ state: 'hidden' });
  await portfolioReady(page);
  await portfolioAction(page, '载入已接受的导演镜头');
  await portfolioAction(page, '添加镜头');
  const manualShot = page.getByRole('dialog', { name: '添加镜头', exact: true });
  await manualShot.getByLabel('镜头名称').fill('人工确认镜头');
  await manualShot.getByRole('button', { name: '保存镜头', exact: true }).click();
  await manualShot.waitFor({ state: 'hidden' });
  await portfolioReady(page);
  const before = await promptView(page),
    factHash = JSON.stringify(before.state.director);
  const versions = before.state.history.core.versions.map((item) => item.id);
  const panel = page.locator('[data-panel="SHOT"]');
  await panel.getByLabel('生成目标配置').selectOption(config.execution[model]);
  await portfolioAction(page, '从导演结果编译此镜头', panel);
  await portfolioAction(page, '关联镜头提示词', panel);
  await portfolioAction(page, '规划生成段', panel);
  let loaded = await portfolioView(page);
  const generated = loaded.production.state.generationSegments.filter(
    (item) => item.segmentId === segment.id,
  );
  assert.ok(generated.length > 1);
  assert.ok(generated.every((item) => item.durationSeconds <= (model === 'minimax_h3' ? 8 : 24)));
  assert.equal(
    loaded.production.state.segments.find((item) => item.id === segment.id).durationSeconds,
    segment.durationSeconds,
  );
  assert.equal(JSON.stringify((await promptView(page)).state.director), factHash);
  assert.deepEqual(
    (await promptView(page)).state.history.core.versions
      .slice(0, versions.length)
      .map((item) => item.id),
    versions,
  );
  const first = panel.locator('.pf-generation-row').first();
  await portfolioAction(page, '建立执行包并验证能力', first);
  await portfolioAction(page, '采用执行包', first);
  loaded = await portfolioView(page);
  const pkg = loaded.production.state.packageBindings
    .filter((item) => item.segmentId === segment.id)
    .at(-1);
  assert.ok(pkg);
  await portfolioAction(page, '关联已有视频结果');
  const result = page.getByRole('dialog', { name: '关联已有视频结果', exact: true });
  await result.getByLabel('结果来源执行包').selectOption(pkg.id);
  await result.getByLabel('正式视频资产').selectOption(media.assetId);
  await result.getByLabel('准确资产版本').selectOption(media.versionId);
  await result.getByRole('button', { name: '保存结果引用', exact: true }).click();
  await result.waitFor({ state: 'hidden' });
  await portfolioReady(page);
  await portfolioAction(page, '采用结果');
  const video = page.getByLabel('视频结果预览', { exact: true });
  await video.waitFor({ timeout: 30000 });
  await video.evaluate(async (element) => {
    await new Promise((resolve, reject) => {
      if (element.readyState >= 2) return resolve();
      element.addEventListener('loadeddata', resolve, { once: true });
      element.addEventListener('error', () => reject(new Error('Actual WebM decode failed')), {
        once: true,
      });
      element.load();
    });
    await element.play();
    await new Promise((resolve) => setTimeout(resolve, 150));
    element.pause();
  });
  assert.ok(
    await video.evaluate(
      (element) =>
        element.videoWidth === 320 && element.videoHeight === 180 && element.currentTime > 0,
    ),
  );
  loaded = await portfolioView(page);
  assert.equal(
    loaded.production.state.results.find((item) => item.segmentId === segment.id).assetVersionId,
    media.versionId,
  );
  return {
    segmentId: segment.id,
    shots: loaded.production.state.shots.filter((item) => item.segmentId === segment.id).length,
    generations: generated.length,
    duration: segment.durationSeconds,
    model,
    packageId: pkg.executionPackageId,
    decodedVideo: true,
  };
}
