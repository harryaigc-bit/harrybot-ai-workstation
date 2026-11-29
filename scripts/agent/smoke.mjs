/** SDK -> real Electron -> existing character asset services, isolated fresh profile.
 * The image provider is a deterministic fixture, NOT a paid/image-quality verdict.
 * No live profile is opened or copied. No secret is included in evidence.
 */
import { _electron } from 'playwright-core';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const root = resolve(import.meta.dirname, '../..');
const req = createRequire(join(root, 'apps/desktop/package.json'));
const { Client } = req('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = req('@modelcontextprotocol/sdk/client/stdio.js');
const { StreamableHTTPClientTransport } = req('@modelcontextprotocol/sdk/client/streamableHttp.js');
const out = join(root, '.tmp/m14/agent-entry', `smoke-${Date.now()}`);
const profile = join(out, 'profile');
mkdirSync(profile, { recursive: true });
const bootstrap = join(out, 'bootstrap.cjs');
writeFileSync(
  bootstrap,
  `const {app,net,nativeImage,BrowserWindow}=require('electron');
const path=require('node:path');const root=${JSON.stringify(root)};
app.setAppPath(path.join(root,'apps/desktop'));app.setPath('userData',${JSON.stringify(profile)});
require('node:fs').writeFileSync(${JSON.stringify(join(out, 'isolated.pid'))},String(process.pid));
BrowserWindow.prototype.show=function(){this.setOpacity(0);this.showInactive();};
global.__agentFixtureCalls=[];const realFetch=net.fetch.bind(net);
net.fetch=async(url,init)=>{if(String(url).startsWith('https://agent-fixture.invalid/v1/images/')){
const form=init.body;const prompt=typeof form==='string'?JSON.parse(form).prompt:form.get('prompt');
const view=prompt.includes('one full-body side')?'side':prompt.includes('one full-body back')?'back':'front';
global.__agentFixtureCalls.push({view,references:typeof form==='string'?0:form.getAll('image[]').length});
if(global.__agentFailView===view)return new Response('fixture failure',{status:500});
const size=64;const pixels=Buffer.alloc(size*size*4);for(let i=0;i<pixels.length;i+=4){pixels[i]=view==='front'?200:60;pixels[i+1]=view==='side'?200:60;pixels[i+2]=view==='back'?200:60;pixels[i+3]=255;}
const bytes=nativeImage.createFromBitmap(pixels,{width:size,height:size}).toPNG();
return new Response(JSON.stringify({data:[{b64_json:bytes.toString('base64')}]}),{headers:{'content-type':'application/json'}});
}return realFetch(url,init);};
require(path.join(root,'apps/desktop/dist/main/index.cjs'));`,
);
const env = {
  ...process.env,
  HAIRUIBO_AGENT_USER_DATA: profile,
  HAIRUIBO_REFERENCE_LIBRARY_DIR: 'C:/Users/MECHREVO/Desktop/hairuibo-reference-db/v1.9.2',
};
delete env.NODE_OPTIONS;
delete env.ELECTRON_RUN_AS_NODE;
delete env.HAIRUIBO_ELECTRON_DEV_SERVER_URL;
const evidence = {
  profile,
  startedAt: new Date().toISOString(),
  imageMode: 'deterministic fixture (not AI generated)',
  checks: {},
};
const referenceFile = join(env.HAIRUIBO_REFERENCE_LIBRARY_DIR, 'database.db');
const referenceHash = () => createHash('sha256').update(readFileSync(referenceFile)).digest('hex');
const originalReferenceHash = referenceHash();
const app = await _electron.launch({
  executablePath: req('electron'),
  args: [bootstrap],
  env,
  timeout: 90000,
});
const initialPid = app.process().pid;
const clients = [];
let coldPid = null;
app.process().stderr.on('data', (bytes) => {
  const text = bytes.toString();
  if (text.includes('[Agent]')) console.error(text.trim());
});
try {
  await app.firstWindow();
  let page;
  for (let attempt = 0; attempt < 100; attempt++) {
    page = app.windows().find((p) => p.url().includes('/renderer/index.html'));
    if (page) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.ok(
    page,
    `No renderer window: ${app
      .windows()
      .map((p) => p.url())
      .join(',')}`,
  );
  await page.waitForFunction(() => !!window.hairuiboAgent && !!window.hairuiboAPI, {
    timeout: 45000,
  });
  await page
    .waitForFunction(async () => {
      try {
        await window.hairuiboAgent.status();
        return true;
      } catch (e) {
        window.__agentTestError = e.message;
        return false;
      }
    })
    .catch(async (error) => {
      console.error(
        await page.evaluate(() => ({
          url: location.href,
          agent: typeof window.hairuiboAgent,
          error: window.__agentTestError,
        })),
      );
      throw error;
    });
  assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), profile);
  const state = await page.evaluate(async () => {
    const projectId = 'general-character-library';
    const { collection } = await window.hairuiboAPI.createCharacterCollection({
      projectId,
      name: '通用角色',
      platform: 'MOVIE',
    });
    const created = await window.hairuiboAPI.createCharacter({
      projectId,
      collectionId: collection.id,
      name: 'MCP 测试角色（非生图）',
    });
    const states = await window.hairuiboAPI.listCharacterStates({
      projectId,
      characterId: created.character.id,
    });
    return { projectId, characterId: created.character.id, stateId: states.states[0].id };
  });
  const stdio = new Client({ name: 'hairuibo-smoke', version: '1' });
  const localClient = await page.evaluate(() =>
    window.hairuiboAgent.issue(
      'local smoke',
      ['agent_context', 'query_reference_db', 'generate_prompt', 'generate_three_view'],
      'general-character-library',
    ),
  );
  const transport = new StdioClientTransport({
    command: req('electron'),
    args: [join(root, 'apps/desktop/dist/main/agent-stdio.cjs'), join(root, 'apps/desktop')],
    env: { ...env, ELECTRON_RUN_AS_NODE: '1', HAIRUIBO_AGENT_TOKEN: localClient.token },
    stderr: 'pipe',
  });
  transport.stderr.on('data', (data) => {
    const s = data.toString().replaceAll(localClient.token, '[redacted]');
    console.error(s.slice(0, 1500).trim());
  });
  console.log('Isolated renderer and character ready; connecting stdio');
  await stdio.connect(transport);
  clients.push(stdio);
  console.log('Stdio initialized');
  evidence.checks.stdioTools = (await stdio.listTools()).tools.map((t) => t.name);
  assert.equal(evidence.checks.stdioTools.length, 4);
  const request = {
    projectId: state.projectId,
    stateId: state.stateId,
    requestId: randomUUID(),
    description: 'Neutral Asian character in a black coat',
  };
  const before = await stdio.callTool({ name: 'generate_three_view', arguments: request });
  assert.equal(before.isError, true);
  assert.match(before.content[0].text, /IMAGE_NOT_CONFIGURED/);
  evidence.checks.unconfigured = 'IMAGE_NOT_CONFIGURED; 0 provider calls';
  await page.evaluate(() =>
    window.hairuiboAgent.saveImage(
      'https://agent-fixture.invalid/v1',
      'gpt-image-fixture',
      'fixture-not-a-real-key',
    ),
  );
  const result = await stdio.callTool({ name: 'generate_three_view', arguments: request });
  assert.notEqual(result.isError, true, JSON.stringify(result));
  const generated = JSON.parse(result.content[0].text);
  assert.equal(generated.views.length, 3);
  const refs = await page.evaluate(
    (s) =>
      window.hairuiboAPI.queryCharacterStateReferences({
        projectId: s.projectId,
        stateId: s.stateId,
      }),
    state,
  );
  evidence.checks.boundRoles = refs.references.map((r) => r.role).sort();
  assert.deepEqual(evidence.checks.boundRoles, ['BACK_VIEW', 'PORTRAIT', 'SIDE_VIEW']);
  const replay = await stdio.callTool({ name: 'generate_three_view', arguments: request });
  assert.deepEqual(replay, result);
  evidence.checks.imageCalls = await app.evaluate(() => global.__agentFixtureCalls);
  assert.equal(evidence.checks.imageCalls.length, 3);
  const query = await stdio.callTool({
    name: 'query_reference_db',
    arguments: { query: '微笑', pageSize: 5 },
  });
  assert.notEqual(query.isError, true, JSON.stringify(query));
  const found = JSON.parse(query.content[0].text);
  evidence.checks.referenceQuery = { total: found.total, returned: found.hits.length };
  const port = 44100 + Math.floor(Math.random() * 1000);
  const status = await page.evaluate((port) => window.hairuiboAgent.start('127.0.0.1', port), port);
  const issued = await page.evaluate(() =>
    window.hairuiboAgent.issue(
      'read-only smoke',
      ['query_reference_db'],
      'general-character-library',
    ),
  );
  const http = new Client({ name: 'http-smoke', version: '1' });
  await http.connect(
    new StreamableHTTPClientTransport(new URL(status.address), {
      requestInit: { headers: { Authorization: `Bearer ${issued.token}` } },
    }),
  );
  clients.push(http);
  evidence.checks.httpTools = (await http.listTools()).tools.map((t) => t.name);
  assert.deepEqual(evidence.checks.httpTools, ['query_reference_db']);
  assert.equal(
    (await http.callTool({ name: 'generate_three_view', arguments: request })).isError,
    true,
  );
  const reader = await http.callTool({
    name: 'query_reference_db',
    arguments: { query: '微笑', pageSize: 3 },
  });
  assert.notEqual(reader.isError, true);
  evidence.checks.httpQueryReturned = JSON.parse(reader.content[0].text).hits.length;
  const clientId = issued.status.clients.find((c) => c.name === 'read-only smoke').id;
  await page.evaluate((id) => window.hairuiboAgent.revoke(id), clientId);
  evidence.checks.revokedStatus = (
    await fetch(status.address, {
      method: 'POST',
      headers: { Authorization: `Bearer ${issued.token}` },
    })
  ).status;
  assert.equal(evidence.checks.revokedStatus, 401);
  const writer = new Client({ name: 'http-writer-smoke', version: '1' });
  await writer.connect(
    new StreamableHTTPClientTransport(new URL(status.address), {
      requestInit: { headers: { Authorization: `Bearer ${localClient.token}` } },
    }),
  );
  clients.push(writer);
  const forbidden = await writer.callTool({
    name: 'generate_three_view',
    arguments: { ...request, projectId: randomUUID(), requestId: randomUUID() },
  });
  assert.equal(forbidden.isError, true);
  assert.match(forbidden.content[0].text, /PROJECT_FORBIDDEN/);
  const referenceInput = {
    ...request,
    requestId: randomUUID(),
    referenceAssetId: generated.views[0].assetId,
  };
  const referenceResult = await writer.callTool({
    name: 'generate_three_view',
    arguments: referenceInput,
  });
  assert.notEqual(referenceResult.isError, true, JSON.stringify(referenceResult));
  const newViews = JSON.parse(referenceResult.content[0].text).views;
  const secondRefs = await page.evaluate(
    (s) =>
      window.hairuiboAPI.queryCharacterStateReferences({
        projectId: s.projectId,
        stateId: s.stateId,
      }),
    state,
  );
  assert.equal(secondRefs.references.length, 3);
  await app.evaluate(() => {
    global.__agentFailView = 'side';
  });
  const failedInput = { ...referenceInput, requestId: randomUUID() };
  const failed = await writer.callTool({ name: 'generate_three_view', arguments: failedInput });
  assert.equal(failed.isError, true);
  assert.match(failed.content[0].text, /IMAGE_HTTP_500/);
  const afterFailure = await page.evaluate(
    (s) =>
      window.hairuiboAPI.queryCharacterStateReferences({
        projectId: s.projectId,
        stateId: s.stateId,
      }),
    state,
  );
  assert.deepEqual(afterFailure.references, secondRefs.references);
  const failedReplay = await writer.callTool({
    name: 'generate_three_view',
    arguments: failedInput,
  });
  assert.match(failedReplay.content[0].text, /THREE_VIEW_INTERRUPTED/);
  evidence.checks.allImageCalls = await app.evaluate(() => global.__agentFixtureCalls);
  assert.equal(evidence.checks.allImageCalls.length, 8);
  evidence.checks.referenceCalls = evidence.checks.allImageCalls.slice(3, 6);
  assert.deepEqual(
    evidence.checks.referenceCalls.map((c) => c.references),
    [1, 2, 2],
  );
  evidence.checks.partialFailureKeptBindings = afterFailure.references.length;
  evidence.checks.httpAddress = status.address;
  evidence.checks.tailscaleHosts = status.hosts.filter((h) => h !== '127.0.0.1');
  await page.click('#u1 a[data-mod="characters"]');
  await page.locator('[data-od-id="plat-general"]').click();
  await page.locator(`[data-od-id="character-${state.characterId}"]`).click();
  await page.getByRole('tab', { name: '角色资产', exact: true }).click();
  await page.getByRole('button', { name: '一键生成三视图', exact: true }).click();
  await page.getByLabel('三视图人物描述').fill('Neutral Asian character in a black coat');
  await page.getByText('使用当前正面图作为参考', { exact: true }).waitFor();
  await page
    .locator('[data-od-id="char-sec-assets"]')
    .screenshot({ path: join(out, 'character-three-view.png') });
  evidence.checks.characterUiReferenceAvailable = true;
  // Screenshot contains no token: navigate after token has been revoked; never render plaintext key.
  await page.click('#u1 a[data-mod="settings"]');
  await page.locator('#s-agent').scrollIntoViewIfNeeded();
  await page.locator('#s-agent').screenshot({ path: join(out, 'agent-settings.png') });
  evidence.checks.assetIds = newViews.map((v) => v.assetId);
  evidence.checks.imageBytes = await page.evaluate(async (ids) => {
    const data = [];
    for (const id of ids) {
      const a = await window.hairuiboAPI.getAsset({
        projectId: 'general-character-library',
        assetId: id,
      });
      data.push({ bytes: a.sizeBytes, mime: a.mimeType });
    }
    return data;
  }, evidence.checks.assetIds);
  evidence.checks.referenceDatabaseUnchanged = referenceHash() === originalReferenceHash;
  assert.equal(evidence.checks.referenceDatabaseUnchanged, true);
  writeFileSync(
    join(out, 'codex-config.toml'),
    (await page.evaluate(() => window.hairuiboAgent.status())).codexStdioConfig,
  );
  for (const client of clients.splice(0).reverse()) await client.close().catch(() => undefined);
  await app.close();
  const cold = new Client({ name: 'cold-start-smoke', version: '1' });
  clients.push(cold);
  await cold.connect(
    new StdioClientTransport({
      command: req('electron'),
      args: [join(root, 'apps/desktop/dist/main/agent-stdio.cjs'), bootstrap],
      env: { ...env, ELECTRON_RUN_AS_NODE: '1', HAIRUIBO_AGENT_TOKEN: localClient.token },
      stderr: 'pipe',
    }),
  );
  coldPid = Number(readFileSync(join(out, 'isolated.pid'), 'utf8'));
  assert.ok(Number.isSafeInteger(coldPid) && coldPid !== initialPid);
  evidence.checks.coldStartToolCount = (await cold.listTools()).tools.length;
  const resumed = await cold.callTool({ name: 'generate_three_view', arguments: referenceInput });
  assert.notEqual(resumed.isError, true, JSON.stringify(resumed));
  assert.deepEqual(JSON.parse(resumed.content[0].text).views, newViews);
  evidence.checks.restartReplaySameAssets = true;
  evidence.completedAt = new Date().toISOString();
  writeFileSync(join(out, 'evidence.json'), JSON.stringify(evidence, null, 2));
  console.log(
    JSON.stringify({ evidence: join(out, 'evidence.json'), checks: evidence.checks }, null, 2),
  );
} finally {
  for (const client of clients.reverse()) await client.close().catch(() => undefined);
  await app.close().catch(() => undefined);
  if (coldPid) {
    try {
      process.kill(coldPid);
    } catch {
      /* own isolated child already exited */
    }
  }
}
