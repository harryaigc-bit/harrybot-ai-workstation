/** Manual real-account test. Uses Codex image-generation allowance; no image/API fixtures.
 * Creates its own hidden Electron profile and never restarts an existing review application.
 * Run: node scripts/agent/codex-character-smoke.mjs
 */
import { _electron } from 'playwright-core';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
const root = resolve(import.meta.dirname, '../..');
const req = createRequire(join(root, 'apps/desktop/package.json'));
const out = join(root, '.tmp/m14', `codex-character-sheet-${Date.now()}`);
const profile = join(out, 'profile');
mkdirSync(profile, { recursive: true });
const reference = join(root, 'docs/m14/facs-photo-reference/asian-neutral-reference-v1.png');
const bootstrap = join(out, 'bootstrap.cjs');
writeFileSync(
  bootstrap,
  `global.__testRequire=require;const {app,BrowserWindow,dialog}=require('electron');
app.setAppPath(${JSON.stringify(join(root, 'apps/desktop'))}); app.setPath('userData',${JSON.stringify(profile)});
BrowserWindow.prototype.show=function(){this.setOpacity(0);this.showInactive();};
const original=dialog.showOpenDialog.bind(dialog);
dialog.showOpenDialog=(...args)=>{if(global.__pickAgentReference){global.__pickAgentReference=false;return Promise.resolve({canceled:false,filePaths:[${JSON.stringify(reference)}]});}return original(...args);};
require(${JSON.stringify(join(root, 'apps/desktop/dist/main/index.cjs'))});`,
);
const env = {
  ...process.env,
  HAIRUIBO_AGENT_USER_DATA: profile,
  HAIRUIBO_REFERENCE_LIBRARY_DIR: 'C:/Users/MECHREVO/Desktop/hairuibo-reference-db/v1.9.2',
  HAIRUIBO_COMFYUI_HOST: '127.0.0.1',
  HAIRUIBO_COMFYUI_PORT: '8194',
};
delete env.NODE_OPTIONS;
delete env.ELECTRON_RUN_AS_NODE;
delete env.HAIRUIBO_ELECTRON_DEV_SERVER_URL;
const app = await _electron.launch({
  executablePath: req('electron'),
  args: [bootstrap],
  env,
  timeout: 90000,
});
const evidence = {
  startedAt: new Date().toISOString(),
  profile,
  realAccount: true,
  imageFixture: false,
};
try {
  let page;
  for (let attempt = 0; attempt < 150; attempt++) {
    page = app.windows().find((p) => p.url().includes('/renderer/index.html'));
    if (page) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.ok(page, 'Renderer not found');
  await page.waitForFunction(() => !!window.hairuiboCodex && !!window.hairuiboAPI);
  await page.locator('[data-shell]').waitFor({ timeout: 60000 });
  const character = await page.evaluate(async () => {
    const api = window.hairuiboAPI;
    const projectId = 'general-character-library';
    const { collection } = await api.createCharacterCollection({
      projectId,
      name: 'Agent 三视图测试',
      platform: 'MOVIE',
    });
    const main = await api.createCharacter({
      projectId,
      collectionId: collection.id,
      name: '沈砚 · Agent 测试',
    });
    const friend = await api.createCharacter({
      projectId,
      collectionId: collection.id,
      name: '林知夏 · 关联测试',
    });
    const stateId = main.defaultState.id;
    await api.updateCharacterState({
      projectId,
      stateId,
      ageLabel: '28岁',
      coreBiographyOverride: '沈砚是一名建筑师，与林知夏共同修复老建筑。',
      corePersonalityOverride: '沉稳、耐心',
      visualMetadata: JSON.stringify({
        appearance: '亚洲中性成年人，自然短黑发；人物面容以关联正面参考照为准。',
        outfit: '纯灰色圆领短袖T恤、黑色直筒长裤、白色运动鞋，无配饰；自然放松站姿。',
      }),
      profileFields: { gender: '中性外观', height: '175 cm' },
    });
    await api.createCharacterRelation({
      projectId,
      fromCharacterId: main.character.id,
      toCharacterId: friend.character.id,
      label: '工作搭档',
      tone: 'POSITIVE',
      note: '共同修复老建筑，画面只生成沈砚本人。',
    });
    const event = await api.createTimelineEvent({
      projectId,
      eventType: 'CAREER',
      title: '老建筑修复项目',
      description: '28岁，参与修复项目；此次造型为现代日常工作服。',
      storyTimeLabel: '现在',
    });
    await api.addTimelineParticipant({
      projectId,
      eventId: event.id ?? event.event?.id,
      characterId: main.character.id,
      participantRole: '建筑师',
    });
    localStorage.setItem(
      `hairuibo.characters.selection.${projectId}`,
      JSON.stringify({
        platform: 'MOVIE',
        collectionId: collection.id,
        characterId: main.character.id,
        section: 'assets',
      }),
    );
    return {
      projectId,
      collectionId: collection.id,
      characterId: main.character.id,
      stateId,
      otherCharacterId: friend.character.id,
    };
  });
  await app.evaluate(() => {
    global.__pickAgentReference = true;
  });
  const imported = await page.evaluate(async (s) => {
    const result = await window.hairuiboAPI.importAsset({ projectId: s.projectId });
    if (result.status !== 'IMPORTED') throw Error('Reference import failed');
    await window.hairuiboAPI.attachAssetReference({
      projectId: s.projectId,
      assetId: result.assetId,
      domainType: 'CHARACTER',
      targetType: 'CHARACTER_STATE',
      targetId: s.stateId,
      role: 'PORTRAIT',
    });
    return result.assetId;
  }, character);
  await page.evaluate(() => {
    location.hash = '#characters';
  });
  await page.locator('[data-od-id="plat-general"]').click();
  await page.getByRole('heading', { name: '角色资产', exact: true }).waitFor();
  await page.getByLabel('打开 Codex 助手', { exact: true }).click();
  const read = () => page.evaluate(() => window.hairuiboCodex.read());
  const wait = async (predicate, ms) => {
    const until = Date.now() + ms;
    for (;;) {
      const state = await read();
      if (predicate(state)) return state;
      if (Date.now() > until) throw Error('Codex status timeout');
      await new Promise((r) => setTimeout(r, 500));
    }
  };
  let state = await wait((s) => ['ready', 'error'].includes(s.status), 90000);
  assert.equal(state.status, 'ready', state.error);
  assert.ok(
    state.models.some((m) => m.id === 'gpt-6.1-sol'),
    '6.1 Sol absent',
  );
  await page.getByLabel('Codex 执行模型').selectOption('gpt-6.1-sol');
  const started = Date.now();
  await page
    .getByLabel('发送给 Codex 的指令')
    .fill(
      '为当前角色只调用一次内置image_gen，直接生成一张完整的高清四视图总图，左43%面部特写，右边等宽排列正面无头无脖子身体、完整90度侧面、完整背面，背景连贯、脚底对齐，没有拼接边框。先读取当前资料和参考图。生成后用save_character_sheet保存同一张总图并裁切超分。禁止分别生成或重新生成四个部位；不能用UI拼图替代；不使用另配Key的API。若第一次总图不合格如实说明不要再生图。报告总图、四张裁片与超分的实际结果。',
    );
  await page.getByLabel('发送 Codex 指令', { exact: true }).click();
  state = await wait(
    (s) => s.messages.some((m) => m.role === 'user') && ['ready', 'error'].includes(s.status),
    900000,
  );
  const references = await page.evaluate(
    (s) =>
      window.hairuiboAPI.queryCharacterStateReferences({
        projectId: s.projectId,
        stateId: s.stateId,
      }),
    character,
  );
  const other = await page.evaluate(
    (s) =>
      window.hairuiboAPI.queryCharacterStateReferences({
        projectId: s.projectId,
        stateId: s.stateId,
      }),
    {
      ...character,
      stateId: (
        await page.evaluate(
          (s) =>
            window.hairuiboAPI.listCharacterStates({
              projectId: s.projectId,
              characterId: s.otherCharacterId,
            }),
          character,
        )
      ).states[0].id,
    },
  );
  const outputSizes = await app.evaluate(
    async (_electron, input) => {
      const Database = global.__testRequire(input.sqlite);
      const db = new Database(input.db, { readonly: true });
      try {
        return db
          .prepare(
            'SELECT r.role, a.id, a.name, a.storage_path, v.width, v.height, v.size_bytes FROM t_asset_reference r JOIN t_asset a ON a.id=r.asset_id JOIN t_asset_version v ON v.id=a.current_version_id WHERE r.target_id=?',
          )
          .all(input.stateId);
      } finally {
        db.close();
      }
    },
    {
      sqlite: req.resolve('better-sqlite3'),
      db: join(profile, 'general-library/project.db'),
      stateId: character.stateId,
    },
  );
  writeFileSync(join(out, 'output-sizes.json'), JSON.stringify(outputSizes, null, 2));
  Object.assign(evidence, {
    completedAt: new Date().toISOString(),
    elapsedSeconds: Math.round((Date.now() - started) / 1000),
    character,
    originalReferenceAssetId: imported,
    status: state.status,
    model: state.model,
    models: state.models,
    imageCount: state.messages.filter((m) => m.imageId).length,
    messages: state.messages,
    error: state.error,
    references,
    unrelatedCharacterReferences: other,
  });
  writeFileSync(join(out, 'evidence.json'), JSON.stringify(evidence, null, 2));
  for (const [index, message] of state.messages.filter((m) => m.imageId).entries()) {
    const data = await page.evaluate((id) => window.hairuiboCodex.image(id), message.imageId);
    writeFileSync(
      join(out, ['sheet.png'][index] ?? `image-${index}.png`),
      Buffer.from(data.split(',')[1], 'base64'),
    );
  }
  await page.screenshot({ path: join(out, 'conversation.png') });
  await page.getByLabel('收起 Codex 对话').click();
  await page.screenshot({ path: join(out, 'character-assets.png') });
  console.log(
    JSON.stringify({
      out,
      status: state.status,
      model: state.model,
      imageCount: evidence.imageCount,
      elapsedSeconds: evidence.elapsedSeconds,
      references,
      unrelatedCharacterReferences: other,
      activities: state.messages.filter((m) => m.role === 'activity').map((m) => m.text),
      replies: state.messages
        .filter((m) => m.role === 'assistant' && !m.imageId)
        .map((m) => m.text),
      error: state.error,
    }),
  );
  assert.equal(state.status, 'ready', state.error);
  assert.equal(evidence.imageCount, 1);
  assert.deepEqual(references.references.map((r) => r.role).sort(), [
    'BACK_VIEW',
    'FACE_CLOSEUP',
    'PORTRAIT',
    'SIDE_VIEW',
    'TURNAROUND',
  ]);
  assert.equal(other.references.length, 0);
  assert.ok(state.messages.some((m) => m.role === 'activity' && m.text === '读取角色参考图完成'));
  assert.ok(
    state.messages.some(
      (m) => m.role === 'activity' && m.text === '保存四视图总图、裁切与超分完成',
    ),
  );
} catch (error) {
  evidence.failure = error.message;
  writeFileSync(join(out, 'failure.json'), JSON.stringify(evidence, null, 2));
  console.error(JSON.stringify({ out, error: error.message }));
  process.exitCode = 1;
} finally {
  await app.close();
}
