import { createHash, randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { ScriptService } from '@hairuibo/screenplay-engine';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
import { GEMINI_CREATIVE_TOOLS, GEMINI_PRODUCTION_TOOLS } from '../../shared/agent';
import { invokeCreativeWork } from './creative-work';
import { invokeCreativeRun } from './gemini-creative-run';
import { createGeminiOAuth } from './gemini-oauth';
import { GeminiMcpActivityLog } from './gemini-mcp-activity';
import { startAgentHttp } from './server';
import type { GeminiGrant } from './settings';
import { previewSavedCreativeCandidate } from '../exchange/exchange-review';
import { creativeMcpCallRules } from '../exchange/creative-knowledge';

describe('Gemini OAuth and creative writing through MCP', () => {
  const work = useWorkspaceFixture();
  const cleanup: (() => Promise<void>)[] = [];
  afterEach(async () => {
    for (const close of cleanup.splice(0).reverse()) await close();
  });

  it('includes personal IP and behavior profile guidance in the MCP rules excerpt', () => {
    expect(creativeMcpCallRules).toContain('个人 IP');
    expect(creativeMcpCallRules).toContain('每部作品独立建档');
    expect(creativeMcpCallRules).toContain('`ipOrigin`');
    expect(creativeMcpCallRules).toContain('`characterBehaviors`');
    expect(creativeMcpCallRules).toContain('`behaviorHabits`');
    expect(creativeMcpCallRules).toContain('`characterPatches[].profileFields`');
    expect(creativeMcpCallRules).toContain('strengths/weaknesses/fears/desires/motives');
    expect(creativeMcpCallRules).toContain('`-32602`');
    expect(creativeMcpCallRules).toContain('`list_work_character_states`');
    expect(creativeMcpCallRules).toContain('`breakpoint.missingSlotsToFill`');
    expect(creativeMcpCallRules).toContain('下一批沿用回执的 `revision`');
  });

  it('returns to the official callback and keeps refresh tokens usable across restarts and retries', async () => {
    const origin = 'https://test-harrybot.example.org';
    const redirect = 'https://oauth-redirect.googleusercontent.com/r/fixture';
    const principal = { id: randomUUID(), projectId: work.projectId, tools: [...GEMINI_CREATIVE_TOOLS] };
    let stored: GeminiGrant[] = [];
    const onApprovalRequested = vi.fn();
    const storage = { get previous() { return stored; }, save: (grants: GeminiGrant[]) => { stored = grants; }, onApprovalRequested };
    const oauth = createGeminiOAuth(origin, principal, storage);
    const server = await startAgentHttp({ host: '127.0.0.1', port: 0, authenticate: oauth.authenticate, gemini: oauth,
      invoke: async () => ({ fixture: true }) });
    cleanup.push(server.close);
    const url = (path: string) => new URL(path, server.address);
    const request = (path: string, body: URLSearchParams) =>
      fetch(url(path), { method: 'POST', redirect: 'manual', headers: { Origin: origin }, body });
    const unauthenticated = await fetch(server.address);
    expect(unauthenticated.status).toBe(401);
    expect(unauthenticated.headers.get('www-authenticate')).toContain(origin + '/.well-known/oauth-protected-resource/mcp');
    expect(await (await fetch(url('/.well-known/oauth-protected-resource/mcp'))).json()).toMatchObject({
      resource: origin + '/mcp', authorization_servers: [origin],
    });
    const register = (redirects: string[]) => fetch(url('/register'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ redirect_uris: redirects }),
    });
    expect((await register(['https://oauth-redirect.googleusercontent.com.evil.example/r/fixture'])).status).toBe(400);
    const registeredCallbacks = ['oauth-redirect', 'oauth-redirect-sandbox', 'oauth-redirect-test'].flatMap((host) =>
      ['r', 'a'].map((prefix) => 'https://' + host + '.googleusercontent.com/' + prefix + '/fixture'));
    const registration = await register(registeredCallbacks);
    expect(registration.status).toBe(201);
    const { client_id: clientId } = await registration.json() as { client_id: string };
    const verifier = 'p'.repeat(48);
    const auth = url('/authorize');
    auth.search = new URLSearchParams({
      client_id: clientId, redirect_uri: redirect, state: 'fixture-state',
      response_type: 'code', code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    }).toString();
    const page = await fetch(auth);
    expect(page.headers.get('referrer-policy')).toBe('no-referrer');
    expect(page.headers.get('cache-control')).toBe('no-store');
    expect(page.headers.get('content-security-policy')).toContain("script-src 'none'");
    const browser = await page.text();
    const path = /href="(\/authorize\/continue\?id=[A-Za-z0-9_-]+)"/u.exec(browser)?.[1];
    const approval = oauth.authorizationStatus().approvals[0]!;
    expect(path).toBe('/authorize/continue?id=' + approval.id);
    expect(browser).toContain(approval.id.slice(-6));
    expect(browser).toContain('http-equiv="refresh" content="2;');
    expect(onApprovalRequested).toHaveBeenCalledTimes(1);
    expect(await (await fetch(auth)).text()).toContain(approval.id.slice(-6));
    expect(onApprovalRequested).toHaveBeenCalledTimes(1);
    const follow = () => fetch(url(path!), { redirect: 'manual' });
    expect((await follow()).status).toBe(200);
    expect((await request('/authorize', new URLSearchParams({ id: approval.id }))).status).toBe(404);
    expect(oauth.approve('incorrect')).toBe(false);
    expect(oauth.approve(approval.id)).toBe(true);
    expect(oauth.authorizationStatus()).toMatchObject({ waitingForToken: true, linked: false, approvals: [] });
    const authorized = await follow();
    expect(authorized.status).toBe(303);
    const callback = new URL(authorized.headers.get('location')!);
    expect((await follow()).headers.get('location')).toBe(callback.href);
    expect(callback.origin + callback.pathname).toBe(redirect);
    expect(callback.searchParams.get('state')).toBe('fixture-state');
    const token = (codeVerifier: string) => request('/token', new URLSearchParams({
      grant_type: 'authorization_code', client_id: clientId, redirect_uri: redirect,
      code: callback.searchParams.get('code')!, code_verifier: codeVerifier, resource: origin + '/mcp',
    }));
    expect((await token('q'.repeat(48))).status).toBe(400);
    const signed = await token(verifier);
    expect(signed.status).toBe(200);
    expect(oauth.authorizationStatus()).toMatchObject({ waitingForToken: false, linked: true, approvals: [] });
    expect((await follow()).status).toBe(410);
    const tokens = await signed.json() as { access_token: string; refresh_token: string };
    expect((await token(verifier)).status).toBe(400);
    const client = new Client({ name: 'gemini-oauth-test', version: '1' });
    await client.connect(new StreamableHTTPClientTransport(new URL(server.address), {
      requestInit: { headers: { Authorization: 'Bearer ' + tokens.access_token } },
    }));
    cleanup.push(() => client.close());
    expect(client.getServerVersion()).toMatchObject({
      name: 'harrybot-workstation', title: 'Harrybot AI Workstation',
    });
    expect((await client.listTools()).tools.map(({ name }) => name)).toEqual([...GEMINI_CREATIVE_TOOLS]);
    expect(JSON.stringify(stored)).not.toContain(tokens.access_token);
    expect(JSON.stringify(stored)).not.toContain(tokens.refresh_token);
    expect(stored[0]?.redirects).toEqual(registeredCallbacks);
    const restored = createGeminiOAuth(origin, principal, storage);
    expect(restored.authenticate(tokens.access_token)).toEqual(principal);
    const next = await startAgentHttp({ host: '127.0.0.1', port: 0, authenticate: restored.authenticate, gemini: restored,
      invoke: async () => ({}) });
    cleanup.push(next.close);
    const refresh = (refreshToken = tokens.refresh_token) => fetch(new URL('/token', next.address), { method: 'POST', body: new URLSearchParams({
      grant_type: 'refresh_token', client_id: clientId, refresh_token: refreshToken,
    }) });
    const refreshed = await refresh();
    expect(refreshed.status).toBe(200);
    expect(await refreshed.json()).toMatchObject({ refresh_token: tokens.refresh_token });
    const retry = await refresh();
    expect(retry.status).toBe(200);
    const retried = await retry.json() as typeof tokens;
    expect(retried.refresh_token).toBe(tokens.refresh_token);
    expect((await refresh('incorrect')).status).toBe(400);
    expect(createGeminiOAuth(origin, principal, storage).authenticate(retried.access_token)).toEqual(principal);
    expect(restored.authenticate(tokens.access_token)).toEqual(principal);
    expect(createGeminiOAuth(origin, principal, storage).authenticate(tokens.access_token)).toEqual(principal);
    const unknownClient = await fetch(new URL('/token', next.address), {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: 'unknown-client',
        refresh_token: tokens.refresh_token,
      }),
    });
    expect(unknownClient.status).toBe(400);
    expect(await unknownClient.json()).toMatchObject({ error: 'invalid_client' });
  });

  it('keeps both locally approved connections usable after either finishes pairing and after a restart', async () => {
    const origin = 'https://test-harrybot.example.org';
    const redirect = 'https://oauth-redirect.googleusercontent.com/r/fixture';
    const principal = { id: randomUUID(), projectId: work.projectId, tools: [...GEMINI_CREATIVE_TOOLS] };
    let stored: GeminiGrant[] = [];
    const storage = { get previous() { return stored; }, save: (grants: GeminiGrant[]) => { stored = grants; } };
    const oauth = createGeminiOAuth(origin, principal, storage);
    const server = await startAgentHttp({ host: '127.0.0.1', port: 0, authenticate: oauth.authenticate,
      gemini: oauth, invoke: async () => ({}) });
    cleanup.push(server.close);
    const url = (path: string) => new URL(path, server.address);
    const verifier = 'p'.repeat(48);
    const postToken = (params: Record<string, string>) => fetch(url('/token'), {
      method: 'POST', body: new URLSearchParams(params),
    });

    async function pair(state: string) {
      const registration = await fetch(url('/register'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ redirect_uris: [redirect] }),
      });
      expect(registration.status).toBe(201);
      const { client_id: clientId } = await registration.json() as { client_id: string };
      const authorization = url('/authorize');
      authorization.search = new URLSearchParams({
        client_id: clientId, redirect_uri: redirect, state, response_type: 'code', code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      }).toString();
      expect((await fetch(authorization)).status).toBe(200);
      const approval = oauth.authorizationStatus().approvals[0]!;
      expect(oauth.approve(approval.id)).toBe(true);
      const callback = await fetch(url('/authorize/continue?id=' + approval.id), { redirect: 'manual' });
      expect(callback.status).toBe(303);
      const code = new URL(callback.headers.get('location')!).searchParams.get('code')!;
      return { clientId, code };
    }

    const redeem = ({ clientId, code }: Awaited<ReturnType<typeof pair>>) => postToken({
      grant_type: 'authorization_code', client_id: clientId, redirect_uri: redirect, code, code_verifier: verifier,
    });
    const first = await pair('first');
    const second = await pair('second');
    const firstResponse = await redeem(first);
    expect(firstResponse.status).toBe(200);
    const secondResponse = await redeem(second);
    expect(secondResponse.status).toBe(200);
    const firstTokens = await firstResponse.json() as { access_token: string; refresh_token: string };
    const secondTokens = await secondResponse.json() as typeof firstTokens;
    expect((await redeem(first)).status).toBe(400);

    const restored = createGeminiOAuth(origin, principal, storage);
    expect(restored.authenticate(firstTokens.access_token)).toEqual(principal);
    expect(restored.authenticate(secondTokens.access_token)).toEqual(principal);
    expect((await postToken({ grant_type: 'refresh_token', client_id: second.clientId,
      refresh_token: firstTokens.refresh_token })).status).toBe(400);
    const refreshed = await postToken({ grant_type: 'refresh_token', client_id: first.clientId,
      refresh_token: firstTokens.refresh_token });
    expect(refreshed.status).toBe(200);
    expect(oauth.authenticate(secondTokens.access_token)).toEqual(principal);
  });

  it('saves linked scenes one at a time with a receipt per scene and exports both tracks', async () => {
    const { db, projectId, otherId } = work;
    const token = 'k'.repeat(43);
    const principal = { id: randomUUID(), projectId, tools: [...GEMINI_CREATIVE_TOOLS, ...GEMINI_PRODUCTION_TOOLS] };
    const activity = new GeminiMcpActivityLog(() => {});
    const server = await startAgentHttp({ host: '127.0.0.1', port: 0,
      gemini: createGeminiOAuth('https://gemini-creative.example.org', principal),
      authenticate: (supplied) => supplied === token ? principal : null,
      onToolValidationError: (owner, tool, error) => activity.reportToolFailure(tool, error, owner.projectId, owner.id),
      invoke: activity.track(async (owner, tool, input) => tool === 'gemini_creative_run'
        ? invokeCreativeRun(db, owner.projectId, owner.id, false, input)
        : invokeCreativeWork(db, owner.projectId, owner.id, false, tool, input)) });
    cleanup.push(server.close);
    const client = new Client({ name: 'gemini-creative-test', version: '1' });
    await client.connect(new StreamableHTTPClientTransport(new URL(server.address), {
      requestInit: { headers: { Authorization: 'Bearer ' + token } },
    }));
    cleanup.push(() => client.close());
    const invoke = async (name: string, args: Record<string, unknown>) => {
      const result = await client.callTool({ name, arguments: args });
      const content = result.content as { type: string; text: string }[];
      const payload = content[0]!.text;
      if (!payload.startsWith('{')) throw new Error(payload);
      return { isError: result.isError, data: JSON.parse(payload) };
    };
    const tools = (await client.listTools()).tools;
    const available = tools.map(({ name }) => name);
    expect(available).toEqual([
      'get_creative_work', 'save_creative_work', 'export_creative_script', 'list_work_character_states', 'query_reference_db',
      'report_creative_progress', 'agent_context', 'list_creative_actions', 'execute_creative_action', 'gemini_creative_run',
      'generate_prompt', 'generate_three_view', 'generate_character_voiceprint',
      'generate_work_reference', 'refine_production_image',
    ]);
    expect(tools.find(({ name }) => name === 'list_work_character_states')).toMatchObject({
      annotations: { readOnlyHint: true, destructiveHint: false },
      inputSchema: { properties: { characterIds: { type: 'array', minItems: 1, maxItems: 8 } } },
    });
    expect((await invoke('gemini_creative_run', { action: 'list' })).data).toEqual({ jobs: [] });
    const writeSchema = JSON.stringify(tools.find(({name}) => name === 'save_creative_work')?.inputSchema);
    expect(tools.find(({ name }) => name === 'save_creative_work')?.inputSchema).toMatchObject({
      properties: {
        target: {
          anyOf: expect.arrayContaining([
            expect.objectContaining({ properties: expect.objectContaining({ kind: expect.objectContaining({ const: 'new' }) }) }),
            expect.objectContaining({ properties: expect.objectContaining({ kind: expect.objectContaining({ const: 'existing' }) }) }),
          ]),
        },
        characterLinks: { type: 'array', maxItems: 20 },
        patches: { properties: { screenplayPatches: { anyOf: expect.arrayContaining([
          expect.objectContaining({ type: 'array', maxItems: 3 }),
        ]) } } },
        reviewRevision: { properties: { summary: { maxLength: 200 } } },
      },
    });
    expect(writeSchema).not.toContain('"$ref"');
    expect(writeSchema).not.toContain('workstationFormattedText');
    expect(writeSchema).not.toContain('previewMarkdown');
    expect((await client.callTool({
      name: 'save_creative_work',
      arguments: { operationId: randomUUID(), target: { kind: 'bogus', storyId: randomUUID() }, patches: {} },
    })).isError).toBe(true);
    expect(activity.entries(db, projectId, principal.id)).toContainEqual(expect.objectContaining({
      status: 'failed',
      details: [expect.stringContaining('参数校验失败')],
    }));
    const progress = { summary: '已阅读作品现状', targetScenes: ['1-1 渡口'], nextStep: '准备第一场' };
    expect((await invoke('report_creative_progress', progress)).data).toEqual({ reported: true });
    expect(activity.entries(db, projectId, principal.id)[0]).toMatchObject({
      status: 'reported', details: ['已阅读作品现状', '目标场次：1-1 渡口', '下一步：准备第一场'],
    });
    expect((await client.callTool({ name: 'report_creative_progress',
      arguments: { ...progress, summary: '长'.repeat(501) } })).isError).toBe(true);
    const getTools = (encoding: string) => fetch(server.address, {
      method: 'POST', headers: { Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'Accept-Encoding': encoding },
      body: JSON.stringify({ jsonrpc: '2.0', id: 17, method: 'tools/list' }),
    });
    const compressed = await getTools('gzip');
    expect(compressed.headers.get('content-encoding')).toBe('gzip');
    expect(compressed.headers.get('connection')).toBe('close');
    expect((await compressed.json()).result.tools).toHaveLength(tools.length);
    const plain = await getTools('gzip;q=0');
    expect(plain.headers.get('content-encoding')).toBeNull();
    expect(plain.headers.get('connection')).toBe('close');
    expect((await plain.json()).result.tools).toHaveLength(tools.length);
    expect((await client.callTool({ name: 'generate_video', arguments: {} })).isError).toBe(true);
    const other = new WorkLinkService(db).createWithCategory(otherId, '另一项目', 'MOVIE');
    expect((await invoke('get_creative_work', { storyId: other.storyId })).isError).toBe(true);

    const short = {
      operationId: randomUUID(), target: { kind: 'new', platform: 'SHORT_DRAMA', title: '临时样稿·逆风信号' },
      patches: {
        briefPatch: { synopsis: '运货员发现最后一班船的线路灯亮反了，于是追查仓库里的信号器。', targetEpisodeCount: 1 },
        worldBiblePatch: { spacetimeBackground: '民国，河港禁航夜', continuityHardRules: ['红灯表示禁航'] },
        characterPatches: [{ op: 'upsert', characterId: null, tempCharacterKey: 'carrier', stage: 'formal_archive',
          name: '小许', identity: '运货员', coreGoal: '确认仓库信号' }],
        outlinePatch: {
          containers: [{ op: 'upsert', containerType: 'EPISODE', containerId: null, tempContainerKey: 'episode-1', index: 1, title: '第一集' }],
          scenes: ['渡口', '仓库', '桥边'].map((location, index) => ({
            op: 'upsert', sceneId: null, tempSceneKey: 'scene-' + index, parentContainerRef: 'episode-1',
            sceneCode: '1-' + (index + 1), title: location, location, intExt: '外', timeOfDay: '夜',
            summary: ['灯号反常', '找到仓库钥匙', '报警电话断线'][index], purpose: '追查信号',
            beats: ['观察信号', '尝试处置', '发现下一线索'],
          })),
        },
        screenplayPatches: ['△小许把红灯转向岸边，灯底露出半枚钥匙。', '△小许用钥匙打开仓库，里面的电话响了。', '△小许追到桥边举起听筒，电话线被人剪断。'].map((text, index) => ({
          op: 'upsert', sceneId: null, tempSceneKey: 'scene-' + index, episodeHeader: '第一集',
          slugline: '1-' + (index + 1) + ['渡口', '仓库', '桥边'][index] + '夜外', castList: ['小许'],
          rawFormattedText: text, sceneRequirements: ['河港'], propRequirements: ['信号红灯'],
          ...(index === 2 ? { isEpisodeEnd: true, cliffhangerType: '危险逼近' } : {}),
        })),
        assetPlanPatches: {
          scenes: [{ assetKey: 'pier', name: '河港', status: 'new', boundSceneRefs: ['scene-0', 'scene-2'],
            spatialDesign: { doorWindowOrientation: '仓库门朝南', keyLightPosition: '河北', landmarkProps: ['栈桥'], colorAndMaterial: '灰色木材' } }],
          props: [{ assetKey: 'lamp', name: '信号红灯', status: 'new', holderCharacterName: '小许', boundSceneRefs: ['scene-0'],
            styleAndEra: '民国船灯', material: '铁皮', scaleProportion: '约一掌宽', physicalState: '玻璃完整' }],
        },
      },
    };
    const firstBatch = { ...short, patches: { ...short.patches, screenplayPatches: short.patches.screenplayPatches.slice(0, 1) } };
    const crossed = structuredClone(firstBatch);
    const overBatch = {
      ...short,
      patches: { ...short.patches, screenplayPatches: [...short.patches.screenplayPatches, short.patches.screenplayPatches[0]!] },
    };
    expect((await client.callTool({ name: 'save_creative_work', arguments: overBatch })).isError).toBe(true);
    crossed.patches.screenplayPatches[0]!.slugline = '2-1渡口夜外';
    expect((await invoke('save_creative_work', crossed)).data.code).toBe('CREATIVE_BINDING_INVALID');
    expect(new WorkLinkService(db).list(projectId)).toHaveLength(0);
    expect(activity.entries(db, projectId, principal.id)).toContainEqual(expect.objectContaining({
      status: 'failed', title: '保存剧本与制作资料',
    }));
    const saved = (await invoke('save_creative_work', firstBatch)).data;
    expect(saved).toMatchObject({ saved: true, reused: false, scenes: {
      'scene-0': expect.any(String), 'scene-1': expect.any(String), 'scene-2': expect.any(String),
    } });
    const writingStatus = (await invoke('get_creative_work', { storyId: saved.storyId })).data;
    expect(writingStatus.breakpoint.missingSlotsToFill.length).toBeGreaterThan(0);
    expect(saved.sopEvidence).toMatchObject({
      earliestIncompleteSopStage: writingStatus.breakpoint.earliestIncompleteSopStage,
      missingSlotCount: writingStatus.breakpoint.missingSlotsToFill.length,
      stages: expect.arrayContaining([expect.objectContaining({ id: 'SOP-01', missingSlotCount: expect.any(Number) })]),
    });
    expect(saved.sopEvidence.stages.reduce((count: number, stage: { missingSlotCount: number }) => count + stage.missingSlotCount, 0))
      .toBe(saved.sopEvidence.missingSlotCount);
    expect(JSON.stringify(saved.sopEvidence)).not.toMatch(/missingSlots|evidenceIds/);
    expect((await invoke('save_creative_work', firstBatch)).data).toMatchObject({
      reused: true, storyId: saved.storyId, revision: saved.revision, sopEvidence: saved.sopEvidence,
    });
    const characterId = writingStatus.work.characters.formal[0].characterId;
    expect((await invoke('list_work_character_states', { storyId: saved.storyId, characterIds: [characterId] })).data)
      .toMatchObject({ storyId: saved.storyId, characters: [{ characterId, name: '小许',
        states: [{ stateId: expect.any(String), isDefault: true }] }] });
    expect((await invoke('list_work_character_states', { storyId: other.storyId, characterIds: [characterId] })).isError)
      .toBe(true);
    let writingRevision = saved.revision;
    for (const scene of short.patches.screenplayPatches.slice(1)) {
      const { tempSceneKey, ...body } = scene;
      const kind = writingRevision === saved.revision ? 'existing_story' : 'existing';
      const next = (await invoke('save_creative_work', {
        operationId: randomUUID(),
        target: { kind, storyId: saved.storyId, expectedRevision: writingRevision },
        patches: { screenplayPatches: [{ ...body, sceneId: saved.scenes[tempSceneKey] }] },
      })).data;
      expect(next.saved).toBe(true);
      writingRevision = next.revision;
    }
    expect(new WorkLinkService(db).list(projectId)).toHaveLength(1);
    const writing = activity.entries(db, projectId, principal.id).filter(({ status }) => status === 'saved');
    expect(writing).toHaveLength(3);
    expect(writing.find(({ id }) => id === saved.storyId + ':' + firstBatch.operationId)?.details).toEqual(expect.arrayContaining([
      expect.stringContaining('大纲与分场'), expect.stringContaining('正文 1 场 · 1-1渡口夜外'),
      '人物 · 小许', '场景设计 · 河港', '道具设计 · 信号红灯',
    ]));
    const reopened = new GeminiMcpActivityLog(() => {});
    expect(reopened.entries(db, projectId, principal.id)[0]).toMatchObject({
      status: 'saved', title: '临时样稿·逆风信号', details: [expect.stringContaining('分场剧本')],
    });
    expect(reopened.entries(db, projectId, randomUUID())).toEqual([]);
    const script = (await invoke('export_creative_script', { storyId: saved.storyId })).data;
    expect(script).toMatchObject({ platform: 'SHORT_DRAMA', format: 'douyin_submission' });
    expect(script.content).toMatch(/第一集[\s\S]*1-1渡口夜外[\s\S]*1-2仓库夜外[\s\S]*1-3桥边夜外[\s\S]*（本集完）/u);
    expect(script.content).not.toContain('道具需求');
    const blocks = new ScriptService(db).listBlocks(saved.documentId);
    expect(blocks).toContainEqual(expect.objectContaining({ sceneId: saved.scenes['scene-0'], text: '道具需求：信号红灯' }));
    const current = (await invoke('get_creative_work', { storyId: saved.storyId, sceneIds: [saved.scenes['scene-1']] })).data;
    const invalidReuse = await invoke('save_creative_work', {
      operationId: randomUUID(), target: { kind: 'existing', storyId: saved.storyId, expectedRevision: current.revision },
      reviewRevision: { summary: '引用错误的素材图' },
      patches: { assetPlanPatches: { props: [{
        ...short.patches.assetPlanPatches.props[0], assetKey: 'bad-image', name: '测试缺图', status: 'reuse',
        existingAssetId: randomUUID(), boundSceneRefs: [saved.scenes['scene-1']],
      }] } },
    });
    expect(invalidReuse.data).toMatchObject({ code: 'CREATIVE_BINDING_INVALID', message: expect.stringContaining('测试缺图') });
    expect(current.work.characters.formal).toMatchObject([{ name: '小许' }]);
    expect(current.work.assetPlans.map(({ name }: { name: string }) => name)).toEqual(expect.arrayContaining(['河港', '信号红灯']));
    expect(current.work.screenplay.documents[0].blocks.every(({ sceneId }: { sceneId: string }) => sceneId === saved.scenes['scene-1'])).toBe(true);
    expect((await client.callTool({ name: 'get_creative_work', arguments: {
      storyId: saved.storyId, sceneIds: [...Object.values(saved.scenes), saved.scenes['scene-0']],
    } })).isError).toBe(true);
    const currentWork = (await invoke('get_creative_work', { storyId: saved.storyId })).data;
    const directory = currentWork.work;
    expect(currentWork.mcpCallRules).toContain('characterLinks');
    expect(currentWork.mcpCallRules).toContain('listCharacterStates');
    expect(currentWork.mcpCallRules).toContain('operationId');
    expect(currentWork).not.toHaveProperty('creativeSkill');
    expect(directory).not.toHaveProperty('worldBible');
    expect(directory).not.toHaveProperty('screenplay');
    expect(directory.outline.acts[0].sequences[0].scenes[0]).toMatchObject({ hasScreenplay: true });
    expect((await invoke('save_creative_work', {
      operationId: randomUUID(), target: { kind: 'existing', storyId: saved.storyId, expectedRevision: 0 },
      patches: { briefPatch: { synopsis: '不应写入' } },
    })).data).toMatchObject({
      code: 'CREATIVE_REVISION_CONFLICT',
      message: expect.stringContaining(`revision=${currentWork.revision}`),
    });
    const revision = {
      operationId: randomUUID(), target: { kind: 'existing', storyId: saved.storyId, expectedRevision: current.revision },
      reviewRevision: { summary: '调整简介，保留三场剧情' },
      patches: { briefPatch: { synopsis: '运货员追查港口的假信号。' } },
    };
    expect((await client.callTool({ name: 'save_creative_work', arguments: {
      ...revision, reviewRevision: { summary: '长'.repeat(201) },
    } })).isError).toBe(true);
    const archive = (await invoke('save_creative_work', revision)).data;
    expect(archive).toMatchObject({ saved: true, revisionId: expect.any(String) });
    expect(archive).not.toHaveProperty('candidateId');
    expect(reopened.entries(db, projectId, principal.id)).toContainEqual(expect.objectContaining({
      id: saved.storyId + ':' + revision.operationId, status: 'saved', revisionId: archive.revisionId,
      details: ['作品简介'],
    }));
    expect((await invoke('save_creative_work', revision)).data).toMatchObject({ reused: true, revisionId: archive.revisionId });
    const diff = previewSavedCreativeCandidate(db, projectId, saved.storyId, archive.revisionId);
    expect(diff).toMatchObject({ archivedRevision: true, items: [{
      id: 'brief', before: expect.stringContaining(short.patches.briefPatch.synopsis), after: expect.stringContaining('假信号'),
    }] });
    expect((await invoke('get_creative_work', { storyId: saved.storyId })).data.work.brief.synopsis).toBe(revision.patches.briefPatch.synopsis);
    const revisionToApply = (await invoke('get_creative_work', { storyId: saved.storyId })).data.revision;
    const direct = await invoke('save_creative_work', {
      operationId: randomUUID(), target: { kind: 'existing', storyId: saved.storyId, expectedRevision: revisionToApply },
      applyRevision: true, patches: { briefPatch: { synopsis: '运货员直接追到信号源。' } },
    });
    expect(direct.data).toMatchObject({ saved: true, savedPatchIds: ['brief'] });
    expect(direct.data).not.toHaveProperty('candidateId');
    expect((await invoke('get_creative_work', { storyId: saved.storyId })).data.work.brief.synopsis).toBe('运货员直接追到信号源。');

    const movie = (await invoke('save_creative_work', {
      operationId: randomUUID(), target: { kind: 'new', platform: 'MOVIE', title: '临时样稿·渡岸' },
      patches: {
        outlinePatch: {
          containers: [{ op: 'upsert', containerType: 'ACT', containerId: null, tempContainerKey: 'act-1', index: 1, title: '第一幕' }],
          scenes: [{ ...short.patches.outlinePatch.scenes[0], parentContainerRef: 'act-1', sceneCode: '1' }],
        },
        screenplayPatches: [{ op: 'upsert', sceneId: null, tempSceneKey: 'scene-0',
          slugline: '外景 渡口 夜', castList: [], rawFormattedText: '河风吹熄了船头的灯。' }],
      },
    })).data;
    expect(movie.saved).toBe(true);
    expect((await invoke('export_creative_script', { storyId: movie.storyId })).data).toMatchObject({
      platform: 'MOVIE', format: 'plain_text', content: expect.stringContaining('河风吹熄了船头的灯。'),
    });
    const latest = (await invoke('get_creative_work', { storyId: saved.storyId })).data;
    expect((await invoke('save_creative_work', {
      operationId: randomUUID(),
      target: { kind: 'existing', storyId: saved.storyId, expectedRevision: latest.revision },
      patches: {
        screenplayPatches: [{
          op: 'upsert',
          sceneId: null,
          tempSceneKey: saved.scenes['scene-0'],
          slugline: '1-1渡口夜外',
          castList: [],
          rawFormattedText: '△试图用 tempSceneKey 覆盖已有分场。',
        }],
      },
    })).data.code).toBe('CREATIVE_BINDING_INVALID');
    const more = await invoke('save_creative_work', {
      operationId: randomUUID(),
      target: { kind: 'existing', storyId: saved.storyId, expectedRevision: latest.revision },
      patches: {
        outlinePatch: {
          containers: [{ op: 'upsert', containerType: 'EPISODE', containerId: null,
            tempContainerKey: 'episode-2', index: 2, title: '第二集' }],
          scenes: [{ ...short.patches.outlinePatch.scenes[0], tempSceneKey: 'next-scene',
            parentContainerRef: 'episode-2', sceneCode: '2-1' }],
        },
        screenplayPatches: [{ ...short.patches.screenplayPatches[0], tempSceneKey: 'next-scene',
          episodeHeader: '第二集', slugline: '2-1渡口夜外' }],
      },
    });
    expect(more.data).toMatchObject({ saved: true });
    expect((await invoke('export_creative_script', { storyId: saved.storyId })).data.code).toBe('CREATIVE_EXPORT_BATCH');
    const largeQuery = '河'.repeat(110_000); // > 256 KiB UTF-8 JSON-RPC request body
    const largeResponse = await fetch(server.address, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 'large-body-check',
        method: 'tools/call',
        params: { name: 'query_reference_db', arguments: { query: largeQuery } },
      }),
    });
    expect(largeResponse.status).toBe(200);
  });
});
