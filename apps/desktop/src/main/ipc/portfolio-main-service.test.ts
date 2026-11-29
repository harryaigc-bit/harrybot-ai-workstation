import assert from 'node:assert/strict';
import { it as test } from 'vitest';
import { Buffer } from 'node:buffer';
import { HairuiboError } from '@hairuibo/error-codes';
import type { PortfolioActiveSession } from './portfolio-session-guard';
import { randomUUID, createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
} from '@hairuibo/database';
import { PortfolioProductionService, WorkLinkService } from '@hairuibo/portfolio-production';
import { ScriptService } from '@hairuibo/screenplay-engine';
import { StoryService } from '@hairuibo/story-engine';
import { AssetRepository } from '@hairuibo/asset-core';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
import { PortfolioMainService } from './portfolio-main-service';
import { portfolioIpcError } from './portfolio-ipc-error';
const fixture = useWorkspaceFixture();
function defined<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Required fixture entity is missing.');
  return value;
}
function mainFixture() {
  const registry = new DatabaseClient({
    scope: DATABASE_SCOPES.APP_REGISTRY,
    directoryPath: join(fixture.root, 'registry'),
  });
  registry.connect();
  assert.deepEqual(
    new MigrationRunner().run(registry.getDb(), getMigrationsForScope(DATABASE_SCOPES.APP_REGISTRY))
      .errors,
    [],
  );
  let current: PortfolioActiveSession | null = {
    projectId: fixture.projectId,
    sessionId: 'active-native-session',
    readOnly: false,
  };
  const scope = {
    projectId: fixture.projectId,
    sessionId: 'active-native-session',
    revision: 0,
    requestId: randomUUID(),
  };
  const service = new PortfolioMainService({
    db: fixture.db,
    registryDb: registry.getDb(),
    projectRoot: fixture.root,
    current: () => current,
    execution: async () => {
      throw new Error('No configured target in this boundary test.');
    },
  });
  return {
    registry,
    service,
    scope,
    change(next: PortfolioActiveSession | null) {
      current = next;
    },
  };
}
test('preparation reads the authored scene and detects the missing prompt without reconciling or writing', async () => {
  const f = mainFixture();
  try {
    const read = (workId?: string) => f.service.run('hairuibo:portfolio:preparation', { ...f.scope, workId });
    const projectId = fixture.projectId;
    const work = new WorkLinkService(fixture.db).createWithCategory(projectId, '河畔片场', 'MOVIE');
    const stories = new StoryService(fixture.db);
    const act = stories.createAct({ projectId, storyId: work.storyId, title: '起' });
    const sequence = stories.createSequence({ projectId, actId: act.id, title: '渡口' });
    const scene = stories.createScene({ projectId, sequenceId: sequence.id, title: '第1场：夜渡', location: '渡口' });
    stories.updateStory(work.storyId, projectId, { synopsis: '船夫守着渡口与一盏旧灯。' });
    fixture.db.prepare(`INSERT INTO t_wd_note (id, project_id, story_id, kind, title, body, scene_id, created_at, updated_at)
      VALUES (?, ?, ?, 'NOTE', ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`)
      .run(randomUUID(), projectId, work.storyId, '人物设定：船夫', '沉默寡言，守着渡口。', scene.id);
    fixture.db.prepare(`INSERT INTO t_wd_note (id, project_id, story_id, kind, title, body, scene_id, created_at, updated_at)
      VALUES (?, ?, ?, 'NOTE', ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`)
      .run(randomUUID(), projectId, work.storyId, '道具需求：旧灯', '黄铜灯罩，有使用痕迹。', scene.id);
    fixture.db.prepare(`INSERT INTO t_wd_world_entry
      (id, project_id, story_id, kind, title, body, created_at, updated_at)
      VALUES (?, ?, ?, 'SETTING', '渡口', '夜航是渡口唯一的生计。', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`)
      .run(randomUUID(), projectId, work.storyId);
    const scripts = new ScriptService(fixture.db);
    const script = scripts.createDocument({ projectId, storyId: work.storyId, title: '河畔片场' });
    scripts.addBlock(projectId, { documentId: script.id, type: 'SCENE_HEADING', text: '第1场 外景 渡口 夜', index: 0 });
    scripts.addBlock(projectId, { documentId: script.id, type: 'ACTION', text: '船夫打开旧灯。', index: 1 });
    const loaded = defined((await f.service.run('hairuibo:portfolio:load', f.scope)).production);
    const production = await f.service.run('hairuibo:portfolio:mutate', {
      ...f.scope, revision: loaded.revision,
      command: { action: 'create-segment', workId: work.storyId, actOrEpisodeId: scene.id, durationSeconds: 8 },
    });
    const part = defined(production.state.segments[0]);
    new WorkLinkService(fixture.db).createWithCategory(projectId, '另一个作品', 'MOVIE');
    f.change({ projectId, sessionId: f.scope.sessionId, readOnly: true });
    const before = fixture.db.prepare('SELECT total_changes() AS count').get();
    const result = await read(work.storyId);
    assert.equal(result.works.length, 2);
    assert.equal((await read()).work, null);
    assert.equal(result.work?.title, '河畔片场');
    assert.deepEqual(result.work?.profile.outline, { acts: 1, scenes: 1, purposes: 0, beats: 0, scenesWithBeats: 0 });
    assert.equal(result.work?.profile.introductionSaved, true);
    assert.equal(result.work?.profile.worldEntries, 1);
    assert.deepEqual(result.work?.profile.people, [
      { name: '船夫', draftSaved: true, created: false, profileGaps: [], looks: [], voiceprintSaved: false },
    ]);
    assert.deepEqual(result.work?.profile.materials, [
      { name: '旧灯', kind: 'PROP', entrySaved: false, imageSaved: false, nanoRefined: false },
    ]);

    const row = defined(result.work?.scenes[0]);
    assert.equal(row.id, scene.id);
    assert.equal(result.work?.scenes.length, 1);
    assert.equal(row.script, 'saved');
    assert.deepEqual(row.location, { name: '渡口', assetSaved: false });
    assert.equal(row.segments[0]?.id, part.id);
    assert.equal(row.segments[0]?.prompt, 'missing');
    assert.equal(row.segments[0]?.castReview, true);
    assert.deepEqual(fixture.db.prepare('SELECT total_changes() AS count').get(), before);
    const { StoryProfileService } = await import('@hairuibo/story-engine');
    new StoryProfileService(fixture.db).setScenePurpose(projectId, scene.id, '建立夜渡危机氛围');
    stories.createBeat({ projectId, sceneId: scene.id, beatType: 'CUSTOM', content: '船夫点亮旧灯笼。' });
    stories.createBeat({ projectId, sceneId: scene.id, beatType: 'CUSTOM', content: '' });
    const afterOutlineFill = await read(work.storyId);
    assert.deepEqual(afterOutlineFill.work?.profile.outline, { acts: 1, scenes: 1, purposes: 1, beats: 1, scenesWithBeats: 1 });
    stories.createScene({ projectId, sequenceId: sequence.id, title: '第1场：另一处场景' });
    const ambiguous = defined((await read(work.storyId)).work);
    assert.deepEqual(ambiguous.scenes.map(({ script }) => script), ['missing', 'missing', 'unlinked']);
  } finally {
    f.registry.disconnect();
  }
});

test('Portfolio source version changes for writes from either database connection', async () => {
  const f = mainFixture();
  const other = new DatabaseClient({
    scope: DATABASE_SCOPES.PROJECT,
    directoryPath: fixture.root,
  });
  try {
    const version = () => f.service.run('hairuibo:portfolio:source-version', f.scope);
    const initial = await f.service.run('hairuibo:portfolio:load', f.scope);
    assert.equal(await version(), initial.sourceVersion);
    new WorkLinkService(fixture.db).createWithCategory(fixture.projectId, '应用内新作品', 'MOVIE');
    const internal = await version();
    assert.notEqual(internal, initial.sourceVersion);

    other.connect();
    new WorkLinkService(other.getDb()).createWithCategory(fixture.projectId, '其他连接新作品', 'MOVIE');
    assert.notEqual(await version(), internal);
    const loaded = await f.service.run('hairuibo:portfolio:load', f.scope);
    assert.ok(loaded.sources.works.some((work) => work.title === '其他连接新作品'));
    assert.equal(await version(), loaded.sourceVersion);
  } finally {
    other.disconnect();
    f.registry.disconnect();
  }
});
test('production Main creates real Movie and Short Drama hierarchy, isolates wrong project/work/division/segment parents and preserves native data', async () => {
  const f = mainFixture();
  try {
    // the 作品集 has no creation command: a work comes from the one creation entry (Story + collection + link)
    new WorkLinkService(fixture.db).createWithCategory(fixture.projectId, '正式电影作品', 'MOVIE');
    let saved = defined((await f.service.run('hairuibo:portfolio:load', f.scope)).production);
    saved = await f.service.run('hairuibo:portfolio:mutate', {
      ...f.scope,
      revision: saved.revision,
      command: {
        action: 'create-division',
        workId: defined(saved.state.works[0]).id,
        title: '第一幕',
      },
    });
    saved = await f.service.run('hairuibo:portfolio:mutate', {
      ...f.scope,
      revision: saved.revision,
      command: {
        action: 'create-segment',
        workId: defined(saved.state.works[0]).id,
        actOrEpisodeId: defined(saved.state.divisions[0]).id,
        durationSeconds: 30,
      },
    });
    const selection = {
      workId: defined(saved.state.works[0]).id,
      actOrEpisodeId: defined(saved.state.divisions[0]).id,
      segmentId: defined(saved.state.segments[0]).id,
    };
    await assert.rejects(
      f.service.run('hairuibo:portfolio:mutate', {
        ...f.scope,
        revision: saved.revision,
        command: { action: 'resize-segment', ...selection, durationSeconds: 30.1 },
      }),
      /30/,
    );
    saved = await f.service.run('hairuibo:portfolio:mutate', {
      ...f.scope,
      revision: saved.revision,
      command: { action: 'resize-segment', ...selection, durationSeconds: 20 },
    });
    assert.equal(defined(saved.state.segments[0]).durationSeconds, 20);
    new WorkLinkService(fixture.db).createWithCategory(
      fixture.projectId,
      '正式短剧作品',
      'SHORT_DRAMA',
    );
    saved = defined((await f.service.run('hairuibo:portfolio:load', f.scope)).production);
    const before = new PortfolioProductionService(fixture.db).repository.load(fixture.projectId);
    assert.ok(before);
    for (const wrong of [
      { ...selection, workId: defined(saved.state.works[1]).id },
      { ...selection, actOrEpisodeId: randomUUID() },
      { ...selection, segmentId: randomUUID() },
    ]) {
      await assert.rejects(
        f.service.run('hairuibo:portfolio:segment-view', { ...f.scope, ...wrong }),
      );
      await assert.rejects(
        f.service.run('hairuibo:portfolio:mutate', {
          ...f.scope,
          revision: before.revision,
          command: { action: 'resize-segment', ...wrong, durationSeconds: 15 },
        }),
      );
    }
    await assert.rejects(
      f.service.run('hairuibo:portfolio:load', { ...f.scope, projectId: fixture.otherId }),
    );
    await assert.rejects(
      f.service.run('hairuibo:portfolio:mutate', {
        ...f.scope,
        revision: before.revision - 1,
        command: { action: 'create-shot', ...selection, label: '错误修订' },
      }),
    );
    assert.deepEqual(
      new PortfolioProductionService(fixture.db).repository.load(fixture.projectId),
      before,
    );
    const view = await f.service.run('hairuibo:portfolio:load', f.scope);
    assert.equal(defined(view.sources.works[0]).title, '正式电影作品');
    assert.equal(defined(view.sources.divisions[0]).title, '第一幕');
    assert.equal(defined(defined(view.production).state.segments[0]).durationSeconds, 20);
    assert.deepEqual(fixture.db.pragma('foreign_key_check'), []);
    assert.equal(fixture.db.pragma('integrity_check', { simple: true }), 'ok');
  } finally {
    f.registry.disconnect();
  }
});

test('Main load splits editable legacy long segments once, retaining the old segment and total duration', async () => {
  const f = mainFixture();
  try {
    new WorkLinkService(fixture.db).createWithCategory(fixture.projectId, '旧段上限', 'MOVIE');
    const core = new PortfolioProductionService(fixture.db);
    let saved = defined((await f.service.run('hairuibo:portfolio:load', f.scope)).production);
    saved = core.createDivision(
      fixture.projectId,
      saved.revision,
      defined(saved.state.works[0]).id,
      '第一幕',
    );
    saved = core.createSegment(
      fixture.projectId,
      saved.revision,
      defined(saved.state.divisions[0]).id,
      45.2,
    );
    const original = defined(saved.state.segments[0]);
    const loaded = defined((await f.service.run('hairuibo:portfolio:load', f.scope)).production);
    assert.equal(
      defined(loaded.state.segments.find((x) => x.id === original.id)).state,
      'ARCHIVED',
    );
    assert.deepEqual(
      loaded.state.segments.filter((x) => x.state === 'ACTIVE').map((x) => x.durationSeconds),
      [22.6, 22.6],
    );
    assert.equal(defined(loaded.state.timelines[0]).totalDurationSeconds, 45.2);
    const again = defined((await f.service.run('hairuibo:portfolio:load', f.scope)).production);
    assert.deepEqual(again, loaded);
  } finally {
    f.registry.disconnect();
  }
});
test('fresh request witnesses reject closed/reopened/read-only sessions and do not cache an earlier request ID', async () => {
  const f = mainFixture();
  try {
    new WorkLinkService(fixture.db).createWithCategory(fixture.projectId, '只读作品', 'MOVIE');
    const readonlyWork = defined(
      defined((await f.service.run('hairuibo:portfolio:load', f.scope)).production).state.works[0],
    );
    const producedBefore = (await f.service.run('hairuibo:portfolio:load', f.scope)).production;
    f.change({ ...f.scope, readOnly: true });
    await assert.rejects(
      f.service.run('hairuibo:portfolio:mutate', {
        ...f.scope,
        command: { action: 'create-division', workId: readonlyWork.id, title: '不可写' },
      }),
    );
    f.change(null);
    await assert.rejects(f.service.run('hairuibo:portfolio:load', f.scope));
    f.change({ ...f.scope, sessionId: 'new-session', readOnly: false });
    await assert.rejects(f.service.run('hairuibo:portfolio:load', f.scope));
    // the refused read-only write left the production exactly as it was before the attempt
    assert.deepEqual(
      (
        await f.service.run('hairuibo:portfolio:load', {
          ...f.scope,
          requestId: randomUUID(),
          sessionId: 'new-session',
        })
      ).production,
      producedBefore,
    );
  } finally {
    f.registry.disconnect();
  }
});
test('late async Main load rejects the origin session after closure and never returns a borrowed project snapshot', async () => {
  const f = mainFixture();
  try {
    const pending = f.service.run('hairuibo:portfolio:load', f.scope);
    f.change(null);
    await assert.rejects(
      pending,
      (error: unknown) => error instanceof HairuiboError && error.code === 'HAIRUIBO_PTF_E_0008',
    );
    assert.equal(
      new PortfolioProductionService(fixture.db).repository.load(fixture.projectId),
      null,
    );
  } finally {
    f.registry.disconnect();
  }
});
test('Main media reads real scoped bytes through the existing safe reader, rejects foreign assets and caller paths, and serializes no raw SQL/path/secret', async () => {
  const f = mainFixture();
  try {
    const bytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN9sAAAAASUVORK5CYII=',
      'base64',
    );
    mkdirSync(join(fixture.root, 'assets'), { recursive: true });
    writeFileSync(join(fixture.root, 'assets/face.png'), bytes);
    const assets = new AssetRepository(fixture.db);
    const input = {
      type: 'IMAGE',
      name: '真实头像',
      mimeType: 'image/png',
      storagePath: 'assets/face.png',
      sizeBytes: bytes.length,
      hashSha256: createHash('sha256').update(bytes).digest('hex'),
    };
    const owned = assets.create({ ...input, projectId: fixture.projectId }),
      foreign = assets.create({ ...input, projectId: fixture.otherId });
    const media = await f.service.run('hairuibo:portfolio:media', {
      ...f.scope,
      assetId: owned.id,
    });
    assert.equal(media.mimeType, 'image/png');
    assert.deepEqual(Buffer.from(media.data, 'base64'), bytes);
    await assert.rejects(
      f.service.run('hairuibo:portfolio:media', { ...f.scope, assetId: foreign.id }),
    );
    await assert.rejects(
      f.service.run('hairuibo:portfolio:media', {
        ...f.scope,
        assetId: owned.id,
        path: 'C:/secret',
      }),
    );
    const wire = JSON.stringify(portfolioIpcError(new Error('SQLITE C:/private apiKey=secret')));
    for (const unsafe of ['SQLITE', 'C:/private', 'apiKey=secret'])
      assert.equal(wire.includes(unsafe), false);
  } finally {
    f.registry.disconnect();
  }
});

test('portfolio:load reconciles missing prompt acting characters (e.g. [街道办干事]) without resurrecting manually removed ones', async () => {
  const f = mainFixture();
  try {
    const { CharacterService } = await import('@hairuibo/character-core');
    const { PortfolioProductionService } = await import('@hairuibo/portfolio-production');
    const { PromptWorkspaceRepository } = await import('@hairuibo/prompt-workspace');
    const { populatedState } = await import('../../../../../packages/prompt-workspace/tests/populated-state.mjs');

    const projectId = fixture.projectId;
    const work = new WorkLinkService(fixture.db).createWithCategory(projectId, '栖霞里19号', 'MOVIE');
    const stories = new StoryService(fixture.db);
    const act = stories.createAct({ projectId, storyId: work.storyId, title: '第1幕' });
    const seq = stories.createSequence({ projectId, actId: act.id, title: '序列1' });
    const scene = stories.createScene({ projectId, sequenceId: seq.id, title: '第1场' });

    const charService = new CharacterService(fixture.db);
    const { character: zhou } = charService.createCharacter({
      projectId,
      collectionId: work.collectionId!,
      name: '周建国',
      roleLabel: '主角',
    });
    const { character: officer } = charService.createCharacter({
      projectId,
      collectionId: work.collectionId!,
      name: '街道办干事',
      roleLabel: '配角',
    });

    const prod = new PortfolioProductionService(fixture.db);
    let saved = (await f.service.run('hairuibo:portfolio:load', f.scope)).production!;
    const seg1 = prod.createSegment(projectId, saved.revision, scene.id, 10);
    saved = prod.createSegment(projectId, seg1.revision, scene.id, 10);
    const createdSegs = saved.state.segments.filter((s) => s.actOrEpisodeId === scene.id && s.state === 'ACTIVE');
    const seg2 = createdSegs[1]!;

    const wsRepo = new PromptWorkspaceRepository(fixture.db);
    const h3Prompt = [
      '===== 提示词组 1 =====',
      '详细描述:',
      '[reference generation] 参考关系：<Picture 1>：外观/服装，支持 周建国',
      '[Shot 1] At 00:00.000, 周建国处于栖霞里19号黑木大门外。；[街道办干事]: 将浆糊桶放在脚边，刷平红纸；可观察面部表演：[街道办干事]: 面无表情。',
    ].join('\n');
    const { editWorkspacePromptVersion } = await import('@hairuibo/prompt-engine');
    const seededWs = await populatedState(fixture.draft());
    const editedHistory = await editWorkspacePromptVersion(
      seededWs.history,
      seededWs.history.core.versions[0]!.id,
      h3Prompt,
      new Date().toISOString(),
    );
    const savedWs = await wsRepo.save(projectId, { ...seededWs, history: editedHistory }, 0);
    const versionId = savedWs.state.history.core.versions.at(-1)!.id;

    // 1) Binding & adopting the H3 prompt via IPC immediately reconciles [街道办干事] (ignoring static header 周建国).
    saved = await f.service.run('hairuibo:portfolio:mutate', {
      ...f.scope,
      revision: saved.revision,
      command: {
        action: 'bind-prompt',
        workId: work.storyId,
        actOrEpisodeId: scene.id,
        segmentId: seg2.id,
        versionId,
        adopt: true,
      },
    });
    const afterBind = await f.service.run('hairuibo:portfolio:segment-view', {
      ...f.scope,
      workId: work.storyId,
      actOrEpisodeId: scene.id,
      segmentId: seg2.id,
    });
    assert.deepEqual(
      afterBind.characters.map((c) => c.binding.characterId),
      [officer.id],
    );

    const seg1Id = createdSegs[0]!.id;
    // 2) Simulate a legacy DB state on seg1 (prompt bound+adopted directly via PromptBindingService with plannedCharacters=[] and 0 characterBindings).
    const { PortfolioPromptBindingService } = await import('@hairuibo/portfolio-production');
    saved = await new PortfolioPromptBindingService(fixture.db).bind(
      projectId,
      saved.revision,
      seg1Id,
      versionId,
      { adopt: true },
    );
    saved = prod.mutate(projectId, saved.revision, (s) => {
      s.segments.find((item) => item.id === seg1Id)!.plannedCharacters = [];
    });
    assert.equal(saved.state.characterBindings.filter((b) => b.segmentId === seg1Id).length, 0);

    // Loading portfolio reconciles [街道办干事] on seg1 cleanly while NOT adding 周建国 from the static At/reference header.
    const reloaded = await f.service.run('hairuibo:portfolio:load', f.scope);
    const seg1View = await f.service.run('hairuibo:portfolio:segment-view', {
      ...f.scope,
      workId: work.storyId,
      actOrEpisodeId: scene.id,
      segmentId: seg1Id,
    });
    assert.deepEqual(
      seg1View.characters.map((c) => c.binding.characterId),
      [officer.id],
    );
    assert.notEqual(zhou.id, officer.id);

    // Removing the character sets ARCHIVED; subsequent portfolio:load must NOT resurrect it.
    await f.service.run('hairuibo:portfolio:mutate', {
      ...f.scope,
      revision: reloaded.production!.revision,
      command: {
        action: 'remove-character',
        workId: work.storyId,
        actOrEpisodeId: scene.id,
        segmentId: seg1Id,
        bindingId: seg1View.characters[0]!.binding.id,
      },
    });
    await f.service.run('hairuibo:portfolio:load', f.scope);
    const afterRemove = await f.service.run('hairuibo:portfolio:segment-view', {
      ...f.scope,
      workId: work.storyId,
      actOrEpisodeId: scene.id,
      segmentId: seg1Id,
    });
    assert.equal(afterRemove.characters.length, 0);
  } finally {
    f.registry.disconnect();
  }
});
