// The open work is INTERNAL identity: there is no workspace selector, label or badge anywhere in the UI. The smokes
// read it, and switch it where a scenario needs another work, through the same project IPC the application uses
// (real Main-side validation, ownership and permission checks), then reload the window like a restart would.
const TYPE_LABEL = {
  MOVIE: '电影',
  SHORT_DRAMA: '短剧',
  MV: 'MV',
  SERIES: '系列',
  CUSTOM: '自定义',
};

/** The open work as plain data: { projectId, name, type, readOnly } or null. */
export async function currentWork(page) {
  return page.evaluate(async () => {
    const context = await window.hairuiboAPI.getCurrentProjectContext();
    if (!context) return null;
    const list = await window.hairuiboAPI.listProjects({ limit: 200 });
    const entry = list.projects.find((item) => item.projectId === context.projectId);
    return {
      projectId: context.projectId,
      name: entry?.name ?? null,
      type: entry?.type ?? null,
      readOnly: context.readOnly,
    };
  });
}

/** "名称 类型 可编辑 / 只读" — a description for assertions, built from internal state (never read from the UI). */
export async function workDescription(page) {
  const work = await currentWork(page);
  if (!work) return '未打开';
  return `${work.name ?? ''} ${TYPE_LABEL[work.type] ?? work.type ?? ''} ${work.readOnly ? '只读' : '可编辑'}`;
}

/** Opens another registered work through the project IPC and reloads the window. */
export async function openWork(page, projectId, { readOnly = false } = {}) {
  await page.evaluate((request) => window.hairuiboAPI.openProjectById(request), {
    projectId,
    readOnly,
  });
  await page.reload();
  await page.waitForSelector('#u1 a[data-mod]');
}

/** No workspace UI of any kind exists: selector, identity strip, badges, menus, dialogs. */
export async function assertNoWorkspaceUi(page, assert) {
  const found = await page.evaluate(() => ({
    elements: document.querySelectorAll(
      '.proj, .projbtn, .projmenu, .wk-head, .wk-recovery, .pn, .pt, .pro, [data-od-id$="-project-context"]',
    ).length,
    text: ['新建项目', '打开项目', '切换项目', '选择已有项目', '未打开工作区'].filter((label) =>
      document.body.innerText.includes(label),
    ),
    titlebar: document.querySelector('.titlebar')?.innerText.replace(/\s+/g, ' ').trim(),
  }));
  assert.equal(found.elements, 0, 'no workspace control, strip or badge');
  assert.deepEqual(found.text, [], 'no workspace selection / setup wording');
  assert.equal(
    found.titlebar,
    'H 哈睿波特 AI 工作站',
    'the title bar is identity + window controls',
  );
}
