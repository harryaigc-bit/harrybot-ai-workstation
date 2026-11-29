import assert from 'node:assert/strict';
import {
  portfolioAction,
  portfolioReady,
  portfolioView,
  workspaceView,
} from './runtime-portfolio-ui.mjs';
export async function exerciseManualRestore(page, config) {
  let saved = await portfolioView(page);
  const workspace = await workspaceView(page),
    current = workspace.state.selectedSegmentId;
  const link = saved.production.state.characterBindings.find(
    (item) => item.segmentId === current && item.state !== 'ARCHIVED',
  );
  assert.ok(link);
  await page.getByRole('button', { name: '管理角色关联', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '管理角色关联', exact: true });
  await dialog.getByLabel('角色定位').fill('手动确认主角');
  await dialog.getByRole('button', { name: '保存角色关联', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await portfolioReady(page);
  assert.equal(
    (await portfolioView(page)).production.state.characterBindings.find(
      (item) => item.id === link.id,
    ).role,
    '手动确认主角',
  );
  await page.getByRole('button', { name: '管理角色关联', exact: true }).click();
  await dialog.getByLabel('出场关系').fill('保留与其他人物的出场关系');
  await dialog.getByRole('button', { name: '保存角色关联', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await portfolioReady(page);
  const beforeSnapshot = (await portfolioView(page)).production.state.characterBindings.find(
    (item) => item.id === link.id,
  ).workCharacterSnapshotId;
  await page.evaluate(
    async (config) =>
      window.hairuiboAPI.updateCharacter({
        projectId: config.project.id,
        characterId: config.characterId,
        name: '林岚 · 角色库更新',
      }),
    config,
  );
  await page.getByRole('button', { name: 'Database Entries', exact: true }).click();
  await page.getByRole('button', { name: '作品集', exact: true }).click();
  await portfolioReady(page);
  assert.equal(
    (await portfolioView(page)).production.state.characterBindings.find(
      (item) => item.id === link.id,
    ).workCharacterSnapshotId,
    beforeSnapshot,
  );
  await portfolioAction(page, '一键同步');
  saved = await portfolioView(page);
  const synchronized = saved.production.state.characterBindings.find((item) => item.id === link.id);
  assert.notEqual(synchronized.workCharacterSnapshotId, beforeSnapshot);
  assert.equal(synchronized.role, '手动确认主角');
  assert.equal(synchronized.relationshipNotes, '保留与其他人物的出场关系');
  await page.getByLabel('视频位置', { exact: true }).selectOption('TOP');
  await portfolioReady(page);
  assert.ok(
    await page.evaluate(() =>
      document.querySelector('.pf-production').firstElementChild.classList.contains('pf-video'),
    ),
  );
  await page.getByLabel('视频位置', { exact: true }).selectOption('BOTTOM');
  await portfolioReady(page);
  assert.ok(
    await page.evaluate(() =>
      document.querySelector('.pf-production').lastElementChild.classList.contains('pf-video'),
    ),
  );
  const nodes = saved.production.state.nodes.filter(
    (item) => item.actOrEpisodeId === workspace.state.actOrEpisodeId && item.state === 'ACTIVE',
  );
  const last = nodes.at(-1);
  await page
    .getByRole('button', { name: `节点 ${last.label}`, exact: true })
    .click({ button: 'right' });
  await page.getByRole('menuitem', { name: '编辑节点', exact: true }).click();
  const editor = page.getByRole('dialog', { name: '编辑节点', exact: true });
  await editor.getByLabel('节点名称').fill('人工确认尾声');
  await editor.getByLabel('节点时间').fill('0');
  await editor.getByRole('button', { name: '保存节点', exact: true }).click();
  await page.locator('.pf-error').waitFor();
  assert.equal(await editor.getByLabel('节点名称').inputValue(), '人工确认尾声');
  assert.equal(await editor.getByLabel('节点时间').inputValue(), '0');
  assert.equal(
    (await portfolioView(page)).production.state.nodes.find((item) => item.id === last.id)
      .timeSeconds,
    last.timeSeconds,
  );
  await editor.getByLabel('节点时间').fill(String(last.timeSeconds));
  await editor.getByRole('button', { name: '保存节点', exact: true }).click();
  await editor.waitFor({ state: 'hidden' });
  await portfolioReady(page);
  const after = await portfolioView(page);
  assert.equal(
    await page.evaluate(async () => {
      const context = await window.hairuiboAPI.getCurrentProjectContext();
      const saved = await window.hairuiboAPI.portfolio.WORKSPACE_LOAD({
        projectId: context.projectId,
        sessionId: context.sessionId,
        revision: 0,
        requestId: crypto.randomUUID(),
        latest: true,
      });
      return window.hairuiboAPI.portfolio.DRAFT_LOAD({
        projectId: context.projectId,
        sessionId: context.sessionId,
        revision: 0,
        requestId: crypto.randomUUID(),
        workId: saved.state.workId,
        actOrEpisodeId: saved.state.actOrEpisodeId,
        segmentId: saved.state.selectedSegmentId,
      });
    }),
    null,
  );
  assert.ok(
    after.production.state.promptBindings
      .filter((item) => item.segmentId === current)
      .every((item) => item.stale && item.needsRegeneration),
  );
  assert.equal(
    after.production.state.segments.find((item) => item.id === current).adoptedPromptBindingId,
    saved.production.state.segments.find((item) => item.id === current).adoptedPromptBindingId,
  );
  assert.deepEqual(after.production.state.results, saved.production.state.results);
  return {
    explicitSync: true,
    manualChoicesPreserved: true,
    videoPlacement: true,
    staleHistoryPreserved: true,
    actualSaveFailurePreservesInput: true,
  };
}
