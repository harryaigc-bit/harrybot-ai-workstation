import assert from 'node:assert/strict';
export async function view(page) {
  return page.evaluate(async () => {
    const context = await window.hairuiboAPI.getCurrentProjectContext();
    return window.hairuiboAPI.promptWorkspace.LOAD({
      projectId: context.projectId,
      sessionId: context.sessionId,
      revision: 0,
      requestId: crypto.randomUUID(),
    });
  });
}
export async function ready(page, timeout = 180000) {
  await page.waitForFunction(
    () =>
      !document.querySelector('.prompt-workspace button')?.disabled &&
      !Array.from(document.querySelectorAll('button')).some(
        (button) => button.textContent === '取消',
      ),
    {},
    { timeout },
  );
  const errors = await page.getByRole('alert').allTextContents();
  assert.deepEqual(errors, [], `UI error: ${errors.join(' ')}`);
}
export async function action(page, label) {
  await page.getByRole('button', { name: label, exact: true }).click();
  await ready(page);
}
export async function generate(page, profile, kind, executionModel, config) {
  await page.getByLabel('创作类型', { exact: true }).selectOption(profile ?? '');
  await page.getByLabel('输入方式', { exact: true }).selectOption(kind);
  await page.getByLabel('目标模型', { exact: true }).selectOption('minimax_h3');
  await page
    .getByLabel('生成方式', { exact: true })
    .selectOption(kind === 'SCRIPT' ? 'i2v' : 't2v');
  await page.getByLabel('规划模型', { exact: true }).selectOption(config.planningModelId);
  await page.getByLabel('执行能力来源', { exact: true }).selectOption(executionModel);
  await page
    .getByLabel('创作需求', { exact: true })
    .fill(
      kind === 'SCRIPT' ? '保留原剧本事实。' : '林岚在雨棚下阅读消息后，将手机收入口袋，安静等待。',
    );
  await page.getByLabel('目标时长', { exact: true }).fill('61');
  await page.getByLabel('必须执行的要求', { exact: true }).fill('将手机收入口袋');
  await page.getByLabel('禁止的内容', { exact: true }).fill('哭泣');
  await action(page, '生成');
  const result = await view(page);
  console.log(
    JSON.stringify({ generatedVersionId: result.state.history.core.versions.at(-1)?.id }),
  );
  assert.equal(result.state.configuration.creativeProfile, profile);
  assert.equal(result.state.input.kind, kind);
  assert.equal(result.state.director.planning.validation.valid, true);
  assert.ok(result.state.history.core.versions.at(-1).prompt);
  return result;
}
export async function adoptAndExecute(page) {
  await action(page, '采用当前版本');
  await action(page, '创建执行包并检查能力');
  assert.equal(await page.getByRole('status').textContent(), '执行包已创建，能力检查通过。');
  const result = await view(page);
  assert.ok(result.state.executionPackages.at(-1));
  return result;
}
export async function chooseSources(page, config, withAsset) {
  await page.getByLabel('故事', { exact: true }).selectOption(config.selection.storyId);
  await page
    .getByLabel('场景', { exact: true })
    .locator(`option[value="${config.selection.sceneId}"]`)
    .waitFor({ state: 'attached' });
  await page.getByLabel('场景', { exact: true }).selectOption(config.selection.sceneId);
  await page.getByLabel('剧本', { exact: true }).selectOption(config.selection.scriptId);
  await page.getByLabel('地点', { exact: true }).selectOption(config.selection.locationId);
  await page.getByRole('checkbox', { name: /^林岚/ }).check();
  if (withAsset) {
    await page.getByRole('checkbox', { name: /^固定人物参考/ }).check();
    await page.getByLabel('固定人物参考用途', { exact: true }).selectOption('inputImage');
  }
}

export const rejectRuntimeRequest = async (page, method, extra) =>
  page.evaluate(
    async ({ method, extra }) => {
      const current = await window.hairuiboAPI.getCurrentProjectContext();
      try {
        await window.hairuiboAPI.promptWorkspace[method]({
          projectId: current?.projectId,
          sessionId: current?.sessionId,
          revision: 0,
          requestId: crypto.randomUUID(),
          ...extra,
        });
        return { rejected: false };
      } catch (error) {
        return {
          rejected: true,
          message: String(error.message ?? error),
          code: error.code ?? null,
        };
      }
    },
    { method, extra },
  );
