import assert from 'node:assert/strict';
import {
  portfolioAction,
  portfolioReady,
  portfolioView,
  workspaceView,
} from './runtime-portfolio-ui.mjs';
export async function exerciseTimeline(page, initial) {
  const total = initial.durationSeconds + 600;
  await page.getByLabel('总时长', { exact: true }).fill(String(total));
  await portfolioAction(page, '保存时长');
  const before = (await portfolioView(page)).production.state.nodes
    .filter((item) => item.state === 'ACTIVE')
    .map((item) => [item.id, item.timeSeconds]);
  await page.getByLabel('时间比例', { exact: true }).selectOption('0.6');
  await portfolioReady(page);
  await page.getByLabel('时间比例', { exact: true }).selectOption('1.6');
  await portfolioReady(page);
  assert.deepEqual(
    (await portfolioView(page)).production.state.nodes
      .filter((item) => item.state === 'ACTIVE')
      .map((item) => [item.id, item.timeSeconds]),
    before,
  );
  await page.getByLabel('时间比例', { exact: true }).selectOption('1');
  await portfolioReady(page);
  await page.locator('.pf-timeline-track').click({ button: 'right', position: { x: 260, y: 110 } });
  await page.getByRole('menuitem', { name: '在当前位置新增节点', exact: true }).click();
  let dialog = page.getByRole('dialog', { name: '新增节点', exact: true });
  await dialog.getByLabel('节点名称').fill('甲乙丙丁戊己庚辛壬癸😀😃😄');
  assert.equal(Array.from(await dialog.getByLabel('节点名称').inputValue()).length, 12);
  await dialog.getByLabel('节点时间').fill(String(initial.durationSeconds / 2));
  await dialog.getByRole('button', { name: '保存节点', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await portfolioReady(page);
  let state = (await portfolioView(page)).production.state;
  const middle = state.nodes.find(
    (item) => item.state === 'ACTIVE' && item.label === '甲乙丙丁戊己庚辛壬癸😀😃',
  );
  assert.ok(middle);
  assert.equal(
    state.segments.filter(
      (item) => item.actOrEpisodeId === initial.actOrEpisodeId && item.state === 'ACTIVE',
    ).length,
    2,
  );
  let node = page.getByRole('button', { name: `节点 ${middle.label}`, exact: true });
  await node.click({ button: 'right' });
  await page.getByRole('menuitem', { name: '编辑节点', exact: true }).click();
  dialog = page.getByRole('dialog', { name: '编辑节点', exact: true });
  await dialog.getByLabel('节点名称').fill('中间节点');
  await dialog.getByRole('button', { name: '保存节点', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await portfolioReady(page);
  await page.locator('.pf-segment-switch button').first().click();
  await portfolioReady(page);
  state = (await portfolioView(page)).production.state;
  const later = state.nodes.find(
    (item) =>
      item.state === 'ACTIVE' &&
      item.actOrEpisodeId === initial.actOrEpisodeId &&
      item.timeSeconds === initial.durationSeconds,
  );
  const adjacent = state.segments.find(
    (item) => item.state === 'ACTIVE' && item.endNodeId === later.id,
  );
  await page
    .getByRole('button', { name: `节点 ${later.label}`, exact: true })
    .click({ button: 'right' });
  await page.getByRole('menuitem', { name: '编辑节点', exact: true }).click();
  dialog = page.getByRole('dialog', { name: '编辑节点', exact: true });
  await dialog.getByLabel('节点名称').fill('后续边界');
  await dialog.getByRole('button', { name: '保存节点', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await portfolioReady(page);
  assert.equal((await workspaceView(page)).state.selectedSegmentId, adjacent.id);
  node = page.getByRole('button', { name: '节点 中间节点', exact: true });
  await node.click({ position: { x: (await node.boundingBox()).width / 2, y: 15 } });
  await portfolioReady(page);
  await node.scrollIntoViewIfNeeded();
  const bounds = await node.boundingBox();
  assert.ok(bounds);
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + 15);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width / 2 + 300, bounds.y + 15, { steps: 10 });
  await page.mouse.up();
  await portfolioReady(page);
  state = (await portfolioView(page)).production.state;
  assert.ok(state.nodes.find((item) => item.id === middle.id).timeSeconds > middle.timeSeconds);
  assert.ok(
    state.nodes.find((item) => item.id === middle.id).timeSeconds < initial.durationSeconds,
  );
  await node.click({ button: 'right' });
  await page.getByRole('menuitem', { name: '删除节点', exact: true }).click();
  await portfolioReady(page);
  const saved = await portfolioView(page),
    workspace = await workspaceView(page);
  const segment = saved.production.state.segments.find(
    (item) => item.id === workspace.state.selectedSegmentId,
  );
  assert.equal(segment.durationSeconds, initial.durationSeconds);
  assert.equal(
    saved.production.state.nodes.find((item) => item.id === middle.id).state,
    'ARCHIVED',
  );
  assert.equal(
    saved.production.state.timelines.find((item) => item.id === segment.timelineId)
      .totalDurationSeconds,
    total,
  );
  assert.ok(
    saved.production.state.segments.filter((item) => item.state === 'ARCHIVED').length >= 3,
  );
  return segment;
}
