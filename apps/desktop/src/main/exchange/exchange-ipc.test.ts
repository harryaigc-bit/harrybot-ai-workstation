import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
const fixtures = vi.hoisted(() => ({
  save: vi.fn(),
  send: vi.fn(),
  show: vi.fn(),
}));
vi.mock('electron', async () => {
  const { electronMock, harness } = await import('../ipc/native-harness');
  return {
    ...electronMock,
    dialog: { ...electronMock.dialog, showSaveDialog: fixtures.save },
    BrowserWindow: {
      ...electronMock.BrowserWindow,
      fromWebContents: () => ({}),
      getAllWindows: () => [{
        isDestroyed: () => false, webContents: Object.assign(harness.sender, { send: fixtures.send }),
      }],
    },
    shell: { showItemInFolder: fixtures.show },
  };
});

import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import AdmZip from 'adm-zip';
import { ProjectService } from '@hairuibo/project-core';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import { StoryProfileService, StoryService } from '@hairuibo/story-engine';
import { ScriptService } from '@hairuibo/screenplay-engine';
import { EXCHANGE_CHANNELS as C } from '../../shared/gemini-exchange';
import { call, callAs, fail, harness, newBase, usePaths } from '../ipc/native-harness';
import { configureLegacyIpcGuard } from '../ipc/legacy-ipc-boundary';
import { getSharedProjectSession } from '../ipc/project-session-access';
import { registerGeminiExchange } from './exchange-ipc';
import { summarizeCreativeFiles } from './creative-pack-contract';
import { decodeReplyJson } from './reply-archive';

describe('Gemini request and reply through desktop IPC', () => {
  const base = newBase('gemini-exchange-ipc');
  let projectId: string;
  beforeAll(async () => {
    const paths = usePaths(base);
    vi.stubEnv('HAIRUIBO_REFERENCE_LIBRARY_DIR', join(base, 'uninstalled-library'));
    const created = await new ProjectService().create({
      storageParent: paths.parent, name: '回执 IPC 临时项目', type: 'MOVIE',
    });
    projectId = created.project.id;
    await getSharedProjectSession().open({ projectId, projectRoot: created.projectRoot });
    configureLegacyIpcGuard({
      isTrustedSender: (sender) => sender === harness.sender,
      getActiveProjectId: () => projectId,
    });
    registerGeminiExchange();
    Object.assign(harness.sender, { once: vi.fn(), removeListener: vi.fn() });
  });
  afterAll(async () => {
    configureLegacyIpcGuard(null);
    await getSharedProjectSession().close();
    vi.unstubAllEnvs();
    rmSync(base, { recursive: true, force: true });
  });

  it('exports a request, previews the matching ZIP, and applies it only after confirmation', async () => {
    const db = getSharedProjectSession().getDb();
    const work = new WorkLinkService(db).createWithCategory(projectId, '夜渡', 'MOVIE');
    const requestFile = join(base, '夜渡-request.hbpack.zip');
    fixtures.save.mockResolvedValue({ canceled: false, filePath: requestFile });
    const exported = await call(C.exportRequest, {
      storyId: work.storyId,
      task: {
        taskType: 'work_brief', targetScope: { actIds: [], episodeNumbers: [], sceneIds: [], characterIds: [] },
        strictBeatCheck: true, targetVideoModel: 'veo_3_1', generationMode: 'r2v',
        directorDepth: 'director', userPrompt: '补充夜渡的作品简介',
      },
    });
    const request = new AdmZip(requestFile);
    const manifest = JSON.parse(request.readAsText('manifest.json'));
    expect(manifest).toMatchObject({
      protocol: 'harrybot-exchange/v1', packageType: 'creative_request', requestId: exported.requestId,
      project: { id: projectId, title: work.title, baseRevision: exported.baseRevision },
    });
    await call(C.showExport, { requestId: exported.requestId });
    expect(fixtures.show).toHaveBeenCalledWith(requestFile);

    const replyFile = join(base, '夜渡.hbreply.zip');
    const zip = new AdmZip();
    const time = '2026-12-03T12:05:00Z';
    zip.addFile('manifest.json', Buffer.from(JSON.stringify({
      protocol: manifest.protocol, packageType: 'creative_reply', replyId: 'night-reply',
      inReplyTo: manifest.requestId, generatedAt: time,
      project: {
        id: projectId, title: work.title, formatTrack: 'MOVIE', expectedRevision: manifest.project.baseRevision,
      },
      summary: '新增简介', downstreamImpacts: [],
      validationReport: { passed: true, checkedAt: time, checksRun: [], warnings: [] },
    })));
    zip.addFile('patches.json', Buffer.from(JSON.stringify({ briefPatch: { synopsis: '船夫在雨夜渡人。' } })));
    zip.addFile('preview.md', Buffer.from('# 夜渡'));
    zip.writeZip(replyFile);
    const story = new StoryService(db);
    const guessed = { previewId: randomUUID(), selectedPatchIds: ['brief'], conflictStrategy: 'non-conflicting' };
    expect(await fail(C.applyReply, call(C.applyReply, guessed))).toMatchObject({ message: '请先预览要导入的回执。' });
    await fail(C.previewReply, callAs(harness.untrusted, C.previewReply, { storyId: work.storyId, path: replyFile }));
    const preview = await call(C.previewReply, { path: replyFile });
    expect(preview.status).toBe('ready');
    expect(story.getStory(work.storyId, projectId).synopsis).toBeNull();
    expect(await call(C.applyReply, { ...guessed, previewId: preview.previewId })).toMatchObject({
      saved: true, appliedPatchIds: ['brief'],
    });
    expect(story.getStory(work.storyId, projectId).synopsis).toBe('船夫在雨夜渡人。');
    expect(fixtures.send).toHaveBeenCalledWith('hairuibo:agent:writing-changed', expect.objectContaining({ storyId: work.storyId }));
  });

  it('previews a new work with no active story, rolls back invalid selections, and resumes the same fresh work', async () => {
    const db = getSharedProjectSession().getDb();
    const works = new WorkLinkService(db);
    const before = works.list(projectId).length;
    const archive = new AdmZip();
    const time = '2026-12-03T12:05:00Z';
    archive.addFile('manifest.json', Buffer.from(JSON.stringify({
      protocol: 'harrybot-exchange/v1', packageType: 'creative_reply', replyId: 'fresh-reply',
      inReplyTo: 'fresh-req', generatedAt: time,
      project: { id: 'new_project', title: '雨夜立项', formatTrack: 'SHORT_DRAMA', expectedRevision: 0 },
      summary: '简介、大纲和人物', downstreamImpacts: [],
      validationReport: { passed: true, checkedAt: time, checksRun: [], warnings: [] },
    })));
    archive.addFile('patches.json', Buffer.from(JSON.stringify({
      briefPatch: {
        title: '雨夜渡客', logline: '陌生人出现了。', synopsis: '船夫发出了信号。', genre: '悬疑', tone: '克制',
        theme: '互助', coreConflict: '错过最后一船', targetEpisodeCount: 8, targetDurationMinutes: 24, targetAudience: '影迷',
      },
      outlinePatch: { scenes: [{
        op: 'upsert', sceneId: null, tempSceneKey: 'temp_scene_1', parentContainerRef: 'missing_act',
        sceneCode: '1-1', title: '渡口', location: '渡口', intExt: '外', timeOfDay: '夜',
        summary: '船夫举灯', purpose: '送信号', beats: ['船夫抬灯', '听见脚步', '举灯照见来客'],
      }] },
      characterPatches: [{ op: 'upsert', characterId: null, stage: 'formal_archive', name: '船夫' }],
    })));
    archive.addFile('preview.md', Buffer.from('# 雨夜'));
    const path = join(base, 'fresh.hbreply.zip');
    archive.writeZip(path);
    const preview = await call(C.previewReply, { path });
    expect(preview).toMatchObject({ status: 'ready', targetKind: 'new-work', targetProjectId: projectId });
    expect(works.list(projectId)).toHaveLength(before);
    const approve = (previewId: string, items: string[]) => call(C.applyReply, {
      previewId, selectedPatchIds: items, conflictStrategy: 'non-conflicting',
    });
    await fail(C.applyReply, approve(preview.previewId, ['brief', 'outline']));
    expect(works.list(projectId)).toHaveLength(before);
    const made = await approve(preview.previewId, ['brief']);
    expect(made.storyId).toEqual(expect.any(String));
    expect(works.list(projectId)).toHaveLength(before + 1);
    expect(works.get(projectId, made.storyId)).toMatchObject({ title: '雨夜渡客', category: 'SHORT_DRAMA' });
    expect(new StoryService(db).getStory(made.storyId, projectId)).toMatchObject({ logline: '陌生人出现了。', synopsis: '船夫发出了信号。', genre: '悬疑', tone: '克制' });
    expect(new StoryProfileService(db).getStoryProfile(projectId, made.storyId)).toMatchObject({
      theme: '互助', coreConflict: '错过最后一船', targetEpisodeCount: 8, targetDurationMinutes: 24, targetAudience: '影迷',
    });
    const second = await call(C.previewReply, { path });
    expect(second).toMatchObject({ status: 'ready', targetKind: 'existing-work' });
    expect(second.items.map(({ id }: { id: string }) => id)).toEqual(['outline', 'characters']);
    expect(await approve(second.previewId, ['characters'])).toMatchObject({ saved: true, storyId: made.storyId });
    expect(works.list(projectId)).toHaveLength(before + 1);
  });

  it('dry-runs all phases using the active work and reads the checkpoint on the next request', async () => {
    const db = getSharedProjectSession().getDb();
    const work = new WorkLinkService(db).createWithCategory(projectId, '空跑样本', 'SHORT_DRAMA');
    const started = await call(C.flowStatus, { storyId: work.storyId });
    expect(started.stages.every((stage: { status: string }) => stage.status === 'PENDING')).toBe(true);
    const partial = await call(C.runFlow, { storyId: work.storyId, stage: 'C08' });
    expect(partial.stages.slice(0, 8).every((stage: { status: string }) => stage.status === 'SIMULATED')).toBe(true);
    expect(partial.stages.at(-1).status).toBe('PENDING');
    const completed = await call(C.runFlow, { storyId: work.storyId, stage: 'C18' });
    expect(completed.platform).toBe('SHORT_DRAMA');
    expect(completed.stages).toHaveLength(18);
    expect(completed.stages.every((stage: { status: string; knowledgeIds: string[] }) =>
      stage.status === 'SIMULATED' && stage.knowledgeIds.length)).toBe(true);
    expect(completed.stages.at(-1).gaps.join('')).toContain('缺成片');
    expect(await call(C.flowStatus, { storyId: work.storyId })).toEqual(completed);
    expect(new StoryService(db).getStory(work.storyId, projectId).synopsis).toBeNull();
  });

  it('validates a frozen scoped request and stores, deduplicates and undoes a candidate without overwriting canon', async () => {
    const db = getSharedProjectSession().getDb();
    const works = new WorkLinkService(db);
    const work = works.createWithCategory(projectId, '候选样本', 'MOVIE');
    const stories = new StoryService(db);
    stories.updateStory(work.storyId, projectId, { synopsis: '作者已经确认的简介' });
    const act = stories.createAct({ projectId, storyId: work.storyId, title: '第一幕' });
    const seq = stories.createSequence({ projectId, actId: act.id, title: '渡口' });
    const target = stories.createScene({ projectId, sequenceId: seq.id, title: '目标场' });
    const other = stories.createScene({ projectId, sequenceId: seq.id, title: '无关原稿' });
    const requestFile = join(base, 'candidate.hbpack.zip');
    const image = join(base, '本机原路径不可导出.png');
    const pixels = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jvZkAAAAASUVORK5CYII=', 'base64');
    writeFileSync(image, pixels);
    harness.dialogQueue.push({ canceled: false, filePaths: [image] });
    fixtures.save.mockResolvedValue({ canceled: false, filePath: requestFile });
    await call(C.exportRequest, {
      storyId: work.storyId, creativeProtocol: true, selectMaterials: true,
      task: {
        taskType: 'screenplay_scenes', targetScope: { actIds: [], episodeNumbers: [], sceneIds: [target.id], characterIds: [] },
        strictBeatCheck: true, targetVideoModel: 'veo_3_1', generationMode: 'r2v',
        directorDepth: 'director', userPrompt: '只补目标场',
      },
    });
    const zip = new AdmZip(requestFile);
    const manifest = JSON.parse(zip.readAsText('manifest.json'));
    expect(manifest).toMatchObject({ package_kind: 'request', platform: 'MOVIE', work_id: work.storyId });
    expect(manifest.files).toEqual(summarizeCreativeFiles(zip.getEntries().filter((file) => file.entryName !== 'manifest.json')));
    expect(zip.readAsText('work.json')).not.toContain(other.id);
    expect(zip.readAsText('work.json')).not.toContain('无关原稿');
    expect(zip.readAsText('work.json')).not.toContain('本机原路径不可导出');
    expect(zip.readFile('materials/reference-1.png')).toEqual(pixels);
    expect(zip.readAsText('creative-requirements.md')).toBe('只补目标场');
    expect(zip.getEntries().filter((file) => file.entryName.endsWith('SKILL.md'))).toHaveLength(1);
    const { '说明': _instructions, ...example } = JSON.parse(zip.readAsText('reply-example.json'));
    expect(decodeReplyJson(Buffer.from(JSON.stringify(example))).creative).toMatchObject({
      work_id: work.storyId, request_id: manifest.requestId, base_revision: manifest.base_revision,
    });
    const workJson = JSON.parse(zip.readAsText('work.json'));
    const reply = new AdmZip();
    const data = {
      ...Object.fromEntries(['schema_version', 'request_id', 'work_id', 'platform', 'base_revision', 'core_version',
        'knowledge_bundle_version'].map((key) => [key, manifest[key]])),
      package_kind: 'result',
      base_rev: { [target.id]: workJson.base_rev[target.id] },
      protocol: manifest.protocol, packageType: 'creative_reply', replyId: 'candidate-fixture',
      inReplyTo: manifest.requestId, generatedAt: '2026-12-04T00:00:00Z',
      project: { id: projectId, title: work.title, formatTrack: 'MOVIE', expectedRevision: manifest.base_revision },
      summary: '夹具占位', downstreamImpacts: [],
      validationReport: { passed: false, checkedAt: '2026-12-04T00:00:00Z', checksRun: [], warnings: [] },
    };
    const writePatch = (path: string, sceneId: string) => {
      reply.addFile('patches.json', Buffer.from(JSON.stringify({ screenplayPatches: [
        { op: 'upsert', sceneId, slugline: '外景 渡口 夜', castList: [], rawFormattedText: '夹具占位。' },
      ] })));
      reply.addFile('preview.md', Buffer.from('# 占位剧本'));
      reply.addFile('missing-items.json', Buffer.from(JSON.stringify({
        missing: [], media: [{ kind: 'image', label: '渡口环境图', status: 'missing' }],
      })));
      reply.addFile('manifest.json', Buffer.from(JSON.stringify({
        ...data, files: summarizeCreativeFiles(reply.getEntries().filter((file) => file.entryName !== 'manifest.json')),
      })));
      reply.writeZip(path);
    };
    const dangling = join(base, 'dangling.hbreply.zip');
    writePatch(dangling, other.id);
    expect((await fail(C.previewReply, call(C.previewReply, { storyId: work.storyId, path: dangling }))).message).toContain('断链');
    const path = join(base, 'candidate.hbreply.zip');
    writePatch(path, target.id);
    const another = works.createWithCategory(projectId, '另一部', 'MOVIE');
    await fail(C.previewReply, call(C.previewReply, { storyId: another.storyId, path }));
    const view = await call(C.previewReply, { storyId: work.storyId, path });
    expect(view).toMatchObject({ candidateOnly: true, status: 'ready', missingFields: ['渡口环境图 · 缺实物'] });
    const count = () => (db.prepare('SELECT COUNT(*) AS n FROM t_creative_exchange_candidate').get() as { n: number }).n;
    expect(count()).toBe(0);
    const result = await call(C.applyReply, {
      previewId: view.previewId, selectedPatchIds: ['screenplay'], conflictStrategy: 'non-conflicting',
    });
    expect(result.candidateId).toBeTruthy();
    expect(count()).toBe(1);
    expect(await call(C.listCandidates, { storyId: work.storyId })).toMatchObject([
      { id: result.candidateId, replyId: 'candidate-fixture', patchIds: ['screenplay'] },
    ]);
    expect(await call(C.listCandidates, { storyId: another.storyId })).toEqual([]);
    expect(await call(C.previewReply, { path })).toMatchObject({ candidateId: result.candidateId, items: [{ id: 'screenplay' }] });
    expect(stories.getStory(work.storyId, projectId).synopsis).toBe('作者已经确认的简介');
    expect(await call(C.undoCandidate, { storyId: work.storyId, candidateId: result.candidateId })).toBe(true);
    expect(count()).toBe(0);
    expect(await call(C.listCandidates, { storyId: work.storyId })).toEqual([]);
    const jsonPath = join(base, 'candidate.hbreply.json');
    writeFileSync(jsonPath, JSON.stringify({
      'manifest.json': { ...data, replyId: 'candidate-json' },
      'patches.json': JSON.parse(reply.readAsText('patches.json')),
      'preview.md': '# 通过纯文本回执更新目标场',
      'missing-items.json': JSON.parse(reply.readAsText('missing-items.json')),
    }));
    const json = await call(C.previewReply, { storyId: work.storyId, path: jsonPath });
    const saved = await call(C.applyReply, {
      previewId: json.previewId, selectedPatchIds: ['screenplay'], conflictStrategy: 'non-conflicting', applyCreativeResult: true,
    });
    expect(saved).toMatchObject({ storyId: work.storyId, saved: true, appliedPatchIds: ['screenplay'] });
    expect(saved.candidateId).toBeUndefined();
    const scripts = new ScriptService(db);
    const document = scripts.listDocumentsByStory(projectId, work.storyId).find((item) => item.documentType === 'MAIN')!;
    expect(scripts.listBlocks(document.id)).toContainEqual(expect.objectContaining({ sceneId: target.id, text: '夹具占位。' }));
    expect(scripts.listBlocks(document.id).some((block) => block.sceneId === other.id)).toBe(false);
    expect((await call(C.previewReply, { storyId: work.storyId, path: jsonPath })).items).toEqual([]);
    stories.updateStory(work.storyId, projectId, { synopsis: '作者后来手改的简介' });
    const stale = await call(C.previewReply, { path });
    expect(stale).toMatchObject({ status: 'conflict', items: [expect.objectContaining({ conflict: true })] });
    await fail(C.applyReply, call(C.applyReply, {
      previewId: stale.previewId, selectedPatchIds: ['screenplay'], conflictStrategy: 'overwrite',
    }));
    expect(count()).toBe(0);
    reply.updateFile('preview.md', Buffer.from('被改动'));
    reply.writeZip(path);
    expect((await fail(C.previewReply, call(C.previewReply, { path }))).message).toContain('摘要校验失败');
  });
});
