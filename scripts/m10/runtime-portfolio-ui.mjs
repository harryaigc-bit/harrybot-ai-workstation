import assert from 'node:assert/strict';
export async function portfolioView(page) {
  return page.evaluate(async () => {
    const context = await window.hairuiboAPI.getCurrentProjectContext();
    return window.hairuiboAPI.portfolio.LOAD({
      projectId: context.projectId,
      sessionId: context.sessionId,
      requestId: crypto.randomUUID(),
      revision: 0,
    });
  });
}
export async function workspaceView(page) {
  return page.evaluate(async () => {
    const context = await window.hairuiboAPI.getCurrentProjectContext();
    return window.hairuiboAPI.portfolio.WORKSPACE_LOAD({
      projectId: context.projectId,
      sessionId: context.sessionId,
      requestId: crypto.randomUUID(),
      revision: 0,
      latest: true,
    });
  });
}
export async function portfolioReady(page) {
  await page.waitForFunction(
    () => {
      const root = document.querySelector('.portfolio-page');
      return (
        root &&
        !root.querySelector('.pf-project-select select')?.disabled &&
        root.querySelector('.pf-page-header [role="status"]')?.textContent !== '保存中'
      );
    },
    {},
    { timeout: 180000 },
  );
  assert.deepEqual(await page.locator('.portfolio-page [role="alert"]').allTextContents(), []);
}
export async function portfolioAction(page, label, scope) {
  await (scope ?? page).getByRole('button', { name: label, exact: true }).click();
  await portfolioReady(page);
}
export async function createWork(page, kind, title, division, duration) {
  await page.getByRole('button', { name: '作品集', exact: true }).click();
  await portfolioReady(page);
  const navigation = page.getByRole('complementary', { name: '作品集导航' });
  const latest = await workspaceView(page);
  if (latest && latest.state.route !== 'PLATFORM') {
    if (latest?.state.workId)
      await portfolioAction(
        page,
        latest.state.platform === 'MOVIE' ? '← 电影台' : '← 短剧台',
        navigation,
      );
    await portfolioAction(page, '← 作品集', navigation);
  }
  await portfolioAction(page, kind === 'MOVIE' ? '电影台' : '短剧台', navigation);
  await portfolioAction(page, '＋ 添加作品', navigation);
  await page.getByLabel('作品名称', { exact: true }).fill(title);
  await portfolioAction(page, '创建', navigation);
  assert.equal(await page.getByRole('button', { name: '作品总览', exact: true }).count(), 1);
  assert.equal(await page.getByRole('button', { name: '作品简介', exact: true }).count(), 1);
  await portfolioAction(page, kind === 'MOVIE' ? '＋ 添加幕' : '＋ 添加集', navigation);
  await page.getByLabel('幕/集名称', { exact: true }).fill(division);
  await portfolioAction(page, '创建', navigation);
  await page.getByLabel('新增段时长', { exact: true }).fill(String(duration));
  await portfolioAction(page, '添加段');
  const result = await portfolioView(page),
    workspace = await workspaceView(page);
  const part = result.production.state.segments.find(
    (item) => item.id === workspace.state.selectedSegmentId,
  );
  assert.equal(part.durationSeconds, duration);
  assert.equal(
    result.production.state.divisions.find((item) => item.id === part.actOrEpisodeId).kind,
    kind === 'MOVIE' ? 'ACT' : 'EPISODE',
  );
  return part;
}
export async function bindFromPromptPage(page, workTitle, divisionTitle, versionId) {
  await page.getByRole('button', { name: '保存到作品集段', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '保存到作品集段', exact: true });
  await dialog.getByLabel('保存目标作品').selectOption({
    label: `${workTitle.startsWith('M10 Movie') ? '电影' : '短剧'} · ${workTitle}`,
  });
  await dialog.getByLabel('保存目标幕集').selectOption({ label: divisionTitle });
  const loaded = await portfolioView(page),
    part = loaded.production.state.segments.filter((item) => item.state === 'ACTIVE').at(-1);
  await dialog.getByLabel('保存目标段').selectOption(part.id);
  await dialog.getByRole('button', { name: '保存版本绑定', exact: true }).click();
  await dialog
    .getByRole('status')
    .filter({ hasText: '已保存真实版本引用' })
    .waitFor({ timeout: 120000 });
  assert.equal(
    (await portfolioView(page)).production.state.promptBindings.find(
      (item) => item.segmentId === part.id,
    ).promptVersionId,
    versionId,
  );
  await dialog.getByRole('button', { name: '关闭对话框' }).click();
}
