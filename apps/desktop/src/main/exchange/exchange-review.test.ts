import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import AdmZip from 'adm-zip';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import { ScriptService } from '@hairuibo/screenplay-engine';
import { StoryService } from '@hairuibo/story-engine';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
import { applyReviewedExchange, exchangeRevision, loadExchangeBaseline, reviewExchangeReply, saveExchangeBaseline } from './exchange-review';
import { readExchangeSnapshot } from './export-creative-pack';
import { decodeReplyArchive } from './reply-archive';

const timestamp = '2026-12-03T12:00:00Z';
function replyZip(projectId: string, revision: number, requestId: string): AdmZip {
  const archive = new AdmZip();
  archive.addFile('manifest.json', Buffer.from(JSON.stringify({
    protocol: 'harrybot-exchange/v1', packageType: 'creative_reply',
    replyId: 'reply-test', inReplyTo: requestId, generatedAt: timestamp,
    project: { id: projectId, title: '样稿', formatTrack: 'MOVIE', expectedRevision: revision },
    summary: '补齐简介和世界观',
    downstreamImpacts: ['续写需沿用雨夜'],
    validationReport: { passed: true, checkedAt: timestamp, checksRun: [], warnings: [] },
  })));
  archive.addFile('patches.json', Buffer.from(JSON.stringify({
    briefPatch: { synopsis: '回执简介' },
    worldBiblePatch: { spacetimeBackground: '雨夜' },
  })));
  archive.addFile('preview.md', Buffer.from('# 创作稿'));
  return archive;
}

describe('Gemini reply archives', () => {
  it('reads the three required entries and rejects extra files or ZIP symlinks', () => {
    const archive = replyZip('project', 12, 'request');
    expect(decodeReplyArchive(archive.toBuffer()).patches.briefPatch).toEqual({ synopsis: '回执简介' });
    const extra = replyZip('project', 12, 'request');
    extra.addFile('outside.txt', Buffer.from('unexpected entry'));
    expect(() => decodeReplyArchive(extra.toBuffer())).toThrow(/非法路径|文件清单/u);
    const linked = replyZip('project', 12, 'request');
    linked.getEntry('preview.md')!.attr = (0xa1ff << 16) >>> 0;
    expect(() => decodeReplyArchive(linked.toBuffer())).toThrow('非法路径');
  });

  it('accepts an advisory SOP plan and rejects extra execution fields and scripts', () => {
    const archive = replyZip('project', 12, 'request');
    const plan = {
      sopVersion: 'SOP-HB-SYNC-1.0',
      steps: [{ stage: 'SOP-02', readbackChecks: ['作品简介已保存'] }],
    };
    archive.addFile('assistant_autofill_plan.json', Buffer.from(JSON.stringify(plan)));
    expect(decodeReplyArchive(archive.toBuffer()).autofillPlan).toEqual(plan);
    const rejected = { ...plan, steps: [{ ...plan.steps[0], command: 'unexpected' }] };
    archive.updateFile('assistant_autofill_plan.json', Buffer.from(JSON.stringify(rejected)));
    expect(() => decodeReplyArchive(archive.toBuffer())).toThrow('回填计划格式无效');
    archive.addFile('apply.py', Buffer.from('# unexpected'));
    expect(() => decodeReplyArchive(archive.toBuffer())).toThrow('非法路径');
  });
});

describe('Gemini reply review and confirmation', () => {
  const base = mkdtempSync(join(tmpdir(), 'harrybot-gemini-review-'));
  const fixture = useWorkspaceFixture();
  afterAll(() => rmSync(base, { recursive: true, force: true }));

  it('detects stale reviews, applies the unchanged section once and keeps a conflicting local edit', () => {
    const { db, projectId } = fixture;
    const work = new WorkLinkService(db).createWithCategory(projectId, '样稿', 'MOVIE');
    const snapshot = readExchangeSnapshot(db, projectId, work.storyId).snapshot;
    const revision = exchangeRevision(snapshot);
    saveExchangeBaseline(base, {
      requestId: 'req-review', projectId, storyId: work.storyId, formatTrack: 'MOVIE', baseRevision: revision,
    }, snapshot);
    const loaded = loadExchangeBaseline(base, 'req-review');
    const { assetPlans: _assets, sopContext: _sop, ...legacySections } = loaded.sections;
    const baseline = { ...loaded, sections: legacySections };
    const reply = decodeReplyArchive(replyZip(projectId, revision, baseline.requestId).toBuffer());
    const first = reviewExchangeReply(db, projectId, work.storyId, reply, baseline);
    expect(first.preview.status).toBe('ready');
    const stories = new StoryService(db);
    stories.updateStory(work.storyId, projectId, { synopsis: '我刚改过的本地简介' });
    expect(() => applyReviewedExchange(db, first, {
      previewId: first.preview.previewId, selectedPatchIds: ['brief', 'world'], conflictStrategy: 'overwrite',
    })).toThrow('重新预览');
    const second = reviewExchangeReply(db, projectId, work.storyId, reply, baseline);
    expect(second.preview.status).toBe('conflict');
    expect(second.preview.items.map(({ id, conflict }) => [id, conflict])).toEqual([['brief', true], ['world', false]]);
    expect(applyReviewedExchange(db, second, {
      previewId: second.preview.previewId, selectedPatchIds: ['brief', 'world'], conflictStrategy: 'non-conflicting',
    })).toMatchObject({ saved: true, appliedPatchIds: ['world'] });
    expect(stories.getStory(work.storyId, projectId).synopsis).toBe('我刚改过的本地简介');
    const third = reviewExchangeReply(db, projectId, work.storyId, reply, baseline);
    expect(third.preview.items.map(({ id }) => id)).toEqual(['brief']);
    expect(applyReviewedExchange(db, third, {
      previewId: third.preview.previewId, selectedPatchIds: ['brief'], conflictStrategy: 'overwrite',
    })).toMatchObject({ saved: true, appliedPatchIds: ['brief'] });
    expect(stories.getStory(work.storyId, projectId).synopsis).toBe('回执简介');
    expect(reviewExchangeReply(db, projectId, work.storyId, reply, baseline).preview.items).toEqual([]);
    const other = new WorkLinkService(db).createWithCategory(projectId, '另一部', 'MOVIE');
    expect(() => reviewExchangeReply(db, projectId, other.storyId, reply, baseline)).toThrow('其他项目或作品');
  });

  it('resolves temporary scene keys when applying the outline and screenplay in separate confirmations', () => {
    const { db, projectId } = fixture;
    const work = new WorkLinkService(db).createWithCategory(projectId, '分两次导入', 'MOVIE');
    const current = readExchangeSnapshot(db, projectId, work.storyId);
    const revision = exchangeRevision(current.snapshot);
    const requestId = 'req-stage-test';
    saveExchangeBaseline(base, {
      requestId, projectId, storyId: work.storyId, formatTrack: 'MOVIE', baseRevision: revision,
    }, current.snapshot);
    const baseline = loadExchangeBaseline(base, requestId);
    const archive = replyZip(projectId, revision, requestId);
    archive.updateFile('patches.json', Buffer.from(JSON.stringify({
      outlinePatch: {
        containers: [{ op: 'upsert', containerType: 'ACT', containerId: null, tempContainerKey: 'temp_act_1', index: 1, title: '第一幕' }],
        scenes: [{
          op: 'upsert', sceneId: null, tempSceneKey: 'temp_scene_1', parentContainerRef: 'temp_act_1',
          sceneCode: '1-1', title: '雨夜渡口', location: '渡口', intExt: '外', timeOfDay: '夜',
          summary: '风雨里点灯', purpose: '有人要渡河', beats: ['船夫抬灯', '听见脚步', '举灯照见来客'],
        }],
      },
      screenplayPatches: [{
        op: 'upsert', sceneId: null, tempSceneKey: 'temp_scene_1',
        slugline: '渡口 夜外', castList: ['船夫'], rawFormattedText: '△船夫举灯。',
      }],
    })));
    const reply = decodeReplyArchive(archive.toBuffer());
    const first = reviewExchangeReply(db, projectId, work.storyId, reply, baseline);
    const outline = applyReviewedExchange(db, first, {
      previewId: first.preview.previewId, selectedPatchIds: ['outline'], conflictStrategy: 'non-conflicting',
    });
    const sceneId = outline.scenes?.['temp_scene_1'];
    expect(sceneId).toBeTruthy();
    const second = reviewExchangeReply(db, projectId, work.storyId, reply, baseline);
    expect(second.preview.items).toEqual([expect.objectContaining({ id: 'screenplay', conflict: false })]);
    expect(applyReviewedExchange(db, second, {
      previewId: second.preview.previewId, selectedPatchIds: ['screenplay'], conflictStrategy: 'non-conflicting',
    }).appliedPatchIds).toEqual(['screenplay']);
    const scripts = new ScriptService(db);
    const [main] = scripts.listDocumentsByStory(projectId, work.storyId);
    expect(scripts.listBlocks(main!.id)).toEqual(expect.arrayContaining([
      expect.objectContaining({ text: expect.stringContaining('船夫举灯'), sceneId }),
    ]));
  });

  it('upserts t_gemini_exchange_reply without UNIQUE conflicts when applySavedCreativeCandidate runs after a prior partial receipt', async () => {
    const { saveCreativeCandidate } = await import('./creative-candidates');
    const { creativeEntityRevisions } = await import('./creative-pack-contract');
    const { applySavedCreativeCandidate } = await import('./exchange-review');
    const { db, projectId } = fixture;
    const work = new WorkLinkService(db).createWithCategory(projectId, '候选合并导入', 'MOVIE');
    const current = readExchangeSnapshot(db, projectId, work.storyId);
    const revision = exchangeRevision(current.snapshot);
    const fingerprint = 'f'.repeat(64);
    db.prepare(`INSERT INTO t_gemini_exchange_reply
      (story_id, request_id, reply_id, fingerprint, applied_items_json, applied_sections_json, scene_mapping_json, submission_markdown, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      work.storyId, 'req-merge', 'rep-merge', fingerprint, JSON.stringify(['outline']),
      JSON.stringify({ outline: 'abc' }), JSON.stringify({ temp_s1: 'existing-mapped-scene' }), null, timestamp,
    );
    const candidateId = saveCreativeCandidate(db, work.storyId, {
      requestId: 'req-merge',
      replyId: 'rep-merge',
      fingerprint,
      baseRevision: revision,
      patches: { briefPatch: { synopsis: '合并后简介' } },
      patchIds: ['brief'],
      entityRevisions: creativeEntityRevisions(current.snapshot),
      summary: '补齐简介',
      previewMarkdown: '# 补齐简介',
    });
    const applied = applySavedCreativeCandidate(db, projectId, work.storyId, candidateId);
    expect(applied.saved).toBe(true);
    const row = db.prepare(`SELECT applied_items_json, scene_mapping_json FROM t_gemini_exchange_reply
      WHERE story_id = ? AND request_id = ? AND reply_id = ?`).get(work.storyId, 'req-merge', 'rep-merge') as {
      applied_items_json: string; scene_mapping_json: string;
    };
    expect(JSON.parse(row.applied_items_json)).toEqual(['outline', 'brief']);
    expect(JSON.parse(row.scene_mapping_json)).toMatchObject({ temp_s1: 'existing-mapped-scene' });
  });

  it('shows why a previously saved candidate with a wrong image reference cannot apply', async () => {
    const { saveCreativeCandidate } = await import('./creative-candidates');
    const { creativeEntityRevisions } = await import('./creative-pack-contract');
    const { previewSavedCreativeCandidate } = await import('./exchange-review');
    const { db, projectId } = fixture;
    const work = new WorkLinkService(db).createWithCategory(projectId, '素材修订', 'MOVIE');
    const { snapshot } = readExchangeSnapshot(db, projectId, work.storyId);
    const candidateId = saveCreativeCandidate(db, work.storyId, {
      requestId: 'mcp:fixture', replyId: 'asset-revision', fingerprint: 'a'.repeat(64),
      baseRevision: exchangeRevision(snapshot), entityRevisions: creativeEntityRevisions(snapshot),
      patches: { assetPlanPatches: { props: [{ assetKey: 'lamp', name: '油灯', status: 'reuse',
        existingAssetId: 'design-card-id', boundSceneRefs: [], holderCharacterName: '守夜人',
        styleAndEra: '民国', material: '铜', scaleProportion: '五寸', physicalState: '点亮',
      }] } },
      patchIds: ['assets'], summary: '素材修订', previewMarkdown: '复用旧油灯',
    });
    const preview = previewSavedCreativeCandidate(db, projectId, work.storyId, candidateId);
    expect(preview).toMatchObject({
      status: 'conflict', candidateBlockingReason: expect.stringContaining('油灯'),
      items: [expect.objectContaining({ id: 'assets', conflict: true })],
    });
  });
});
