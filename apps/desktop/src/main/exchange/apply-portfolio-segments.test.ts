import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { AssetRepository } from '@hairuibo/asset-core';
import {
  DATABASE_SCOPES,
  DailiesTakeRepository,
  DatabaseClient,
  MigrationRunner,
  getMigrationsForScope,
} from '@hairuibo/database';
import {
  PortfolioProductionRepository,
  WorkEntryService,
} from '@hairuibo/portfolio-production';
import { StoryService } from '@hairuibo/story-engine';
import { ProjectManifestService, ProjectRepository } from '@hairuibo/project-core';
import { loadDirectorCore, type DirectorCorePublicApi } from '@hairuibo/prompt-engine';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AgentError } from '../agent/contracts';
import { creativeWorkDefinitions, invokeCreativeWork } from '../agent/creative-work';
import { AGENT_TOOLS, GEMINI_CREATIVE_TOOLS, GEMINI_PRODUCTION_TOOLS } from '../../shared/agent';
import { readExchangeSnapshot } from './export-creative-pack';

function createTempProjectDb() {
  const base = resolve('../../.tmp/m09/portfolio-segments-tests');
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, 'case-'));
  const client = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: root });
  client.connect();
  const db = client.getDb();
  const migrated = new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT));
  expect(migrated.errors).toEqual([]);
  const projects = new ProjectRepository(db);
  const project = projects.create({ name: 'Gemini直写测试工程', type: 'MOVIE', storagePath: root });
  const manifests = new ProjectManifestService();
  manifests.writeManifest(root, manifests.createManifestFromProject(project));
  return {
    base,
    root,
    projectId: project.id,
    db,
    cleanup() {
      client.disconnect();
      if (root.startsWith(base + sep)) rmSync(root, { recursive: true, force: true });
    },
  };
}

function seedProjectImageAsset(
  db: ReturnType<DatabaseClient['getDb']>,
  projectId: string,
  name: string,
): { assetId: string; versionId: string } {
  const repo = new AssetRepository(db);
  const versionId = randomUUID();
  const asset = repo.create({
    projectId,
    type: 'IMAGE',
    name,
    mimeType: 'image/png',
    storagePath: `assets/${versionId}.png`,
    sizeBytes: 128,
    hashSha256: 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef',
    lifecycleState: 'ACTIVE',
    healthState: 'HEALTHY',
  });
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO t_asset_version (
      id, asset_id, version_number, storage_path, hash_sha256, size_bytes, mime_type,
      width, height, duration_ms, created_by_operation, metadata_snapshot, created_at
    ) VALUES (?, ?, 1, ?, ?, 128, 'image/png', 1024, 1024, NULL, 'TEST_SEED', '{}', ?)`,
  ).run(
    versionId,
    asset.id,
    `assets/${versionId}.png`,
    'deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef',
    now,
  );
  db.prepare('UPDATE t_asset SET current_version_id = ? WHERE id = ?').run(versionId, asset.id);
  return { assetId: asset.id, versionId };
}

describe('applyDirectPortfolioSegmentsAndPrompts via save_creative_work', () => {
  let directorCore: DirectorCorePublicApi;
  let fixture: ReturnType<typeof createTempProjectDb>;

  beforeAll(async () => {
    directorCore = await loadDirectorCore();
  });

  beforeEach(() => {
    fixture = createTempProjectDb();
  });

  afterEach(() => {
    fixture.cleanup();
  });

  it('directly writes MOVIE timeline segments, asset/character bindings, voice text specs, and adopted prompts', async () => {
    const owner = randomUUID();
    const sceneImage = seedProjectImageAsset(fixture.db, fixture.projectId, '老宅书房空镜.png');
    const created = invokeCreativeWork(
      fixture.db,
      fixture.projectId,
      owner,
      false,
      'save_creative_work',
      {
        operationId: randomUUID(),
        target: { kind: 'new', title: '深夜证物', platform: 'MOVIE' },
        patches: {
          briefPatch: {
            synopsis: '侦探在书房翻检遗失的旧账本。',
            genre: '悬疑',
            tone: '冷峻',
          },
          characterPatches: [
            {
              op: 'upsert',
              characterId: null,
              tempCharacterKey: 'char_lin',
              stage: 'formal_archive',
              name: '林深',
              roleLabel: '男主',
              profileTier: 'CORE',
              identity: '私人调查员',
              age: '34岁',
              positioning: '核心男主',
              goal: '找到十年前失火账本的缺页',
              speechStyle: '低沉冷静，句尾微收不留情绪',
              baseVoiceReferenceOverride: '青年男性中低音，胸腔共鸣偏实，微哑气声收尾',
              voiceProfile: {
                timbre: '男中音胸腔共鸣，声带略带干燥沙哑颗粒感，气息平稳克制',
                pace: '每字咬字清晰，关键转折前留半拍停顿',
                habitualTone:
                  '压低音量沉稳追问；试音台词：账本第三页的签名被撕掉了，但钢笔压痕还留在背面上。',
                catchphrase: '纸张不会撒谎。',
              },
              profileFields: {
                gender: '男',
                height: '181cm',
                bodyType: '清瘦挺拔',
                skinTone: '偏冷白',
                hairStyle: '微乱碎短发',
                hairColor: '黑',
                face: '窄长下颌，眼窝偏深',
                features: '左眉尾浅疤',
                bodyTraits: '右手食指有旧茧',
                topWear: '深灰长风衣配黑色高领衫',
                bottomWear: '深色直筒西裤',
                shoes: '旧牛皮短靴',
                accessories: '黄铜机械腕表',
                props: '随身手电',
                strengths: '观察极细微物证',
                weaknesses: '过度执拗',
                fears: '旧案真相牵连至亲',
                desires: '彻查真相',
                motives: '洗清冤屈',
                speechPace: '偏慢沉稳，问句短促有力',
                catchphrase: '纸张不会撒谎。',
                voiceTimbre: '男中低音带轻微颗粒嘶哑，共鸣克制内敛',
                emotionActions: '指尖摩挲纸页边缘后骤停',
                signatureActions: '倾斜手电逆光检视纸面压痕',
              },
              sceneLooks: [
                {
                  lookKey: 'lin_rain_coat',
                  label: '雨夜潜入风衣造型',
                  boundSceneRefs: ['scene_1'],
                  visualPromptZh: '34岁中国男性身穿湿透的深灰长风衣、左眉尾浅疤，夜色书房冷侧光。',
                  continuityState: { dayIndex: 1, weatherState: '小雨夜', injuryState: '左腕擦伤' },
                  profileFields: { topWear: '肩头打湿的深灰风衣' },
                },
              ],
            },
          ],
          outlinePatch: {
            containers: [
              {
                op: 'upsert',
                containerType: 'ACT',
                containerId: null,
                tempContainerKey: 'act_1',
                index: 1,
                title: '第一幕',
                summary: '夜探老宅书房。',
              },
            ],
            scenes: [
              {
                op: 'upsert',
                sceneId: null,
                tempSceneKey: 'scene_1',
                parentContainerRef: 'act_1',
                sceneCode: '1',
                title: '书房取证',
                location: '老宅书房',
                intExt: '内',
                timeOfDay: '夜',
                summary: '林深手电照明发现被撕掉的一页账本压痕。',
                purpose: '确认案发现场被人提前动过手脚',
                beats: ['推门环视书桌', '手电照射旧账本', '指腹摸到背面压痕'],
              },
            ],
          },
          screenplayPatches: [
            {
              op: 'upsert',
              sceneId: null,
              tempSceneKey: 'scene_1',
              slugline: '内景 老宅书房 夜',
              castList: ['林深'],
              rawFormattedText: '△林深轻手推开书房木门。\n林深（低声）：账本少了一页。',
              sceneRequirements: ['老宅书房'],
              propRequirements: ['旧账本'],
            },
          ],
          assetPlanPatches: {
            scenes: [
              {
                assetKey: 'study_room',
                name: '老宅书房',
                status: 'reuse',
                existingAssetId: sceneImage.assetId,
                boundSceneRefs: ['scene_1'],
                spatialDesign: {
                  doorWindowOrientation: '北侧单窗',
                  keyLightPosition: '西侧窄巷透入冷月光',
                  landmarkProps: ['红木长书桌'],
                  colorAndMaterial: '胡桃木、旧纸张与灰尘',
                },
              },
            ],
            props: [
              {
                assetKey: 'old_ledger',
                name: '旧账本',
                status: 'new',
                holderCharacterName: '林深',
                styleAndEra: '民国末年线装账簿',
                material: '泛黄竹纸配蓝布封面',
                scaleProportion: '长26厘米宽18厘米',
                physicalState: '第三页被利落撕走',
                boundSceneRefs: ['scene_1'],
              },
            ],
          },
          segmentAndPromptPatches: [
            {
              sceneRef: 'scene_1',
              segmentIndex: 1,
              durationSec: 3.5,
              targetVideoModel: 'minimax_h3',
              generationMode: 't2v',
              finalCompiledPromptZh:
                '近景跟拍，老宅书房门缝缓缓推开，深灰风衣男子林深停在门内警惕环视，月光从北窗斜切落下。',
              referenceBindings: {
                sceneAndPropsFirst: ['study_room'],
                charactersAndLooksSecond: ['lin_rain_coat'],
              },
            },
            {
              sceneRef: 'scene_1',
              segmentIndex: 2,
              durationSec: 9,
              targetVideoModel: 'seedance_2_5',
              generationMode: 'r2v',
              finalCompiledPromptZh:
                '中景推移至红木书桌，林深抬起手电扫过桌面旧账本，翻开第三页露出整齐撕口与纸背凹痕，光影层次锐利。',
              referenceBindings: {
                sceneAndPropsFirst: ['study_room', 'old_ledger'],
                charactersAndLooksSecond: ['林深:lin_rain_coat'],
              },
            },
            {
              sceneRef: 'scene_1',
              segmentIndex: 3,
              durationSec: 12,
              targetVideoModel: 'google_omni_flash_1_2',
              generationMode: 'i2v',
              finalCompiledPromptZh:
                '特写慢推，林深右手食指沿账本背面签名压痕缓缓抚过，眼神微凝沉声低语，窗外夜雨反光隐约掠过桌面。',
              referenceBindings: {
                sceneAndPropsFirst: ['study_room'],
                charactersAndLooksSecond: ['林深'],
              },
            },
          ],
        },
      },
      null,
      { directorCore },
    ) as {
      storyId: string;
      saved: boolean;
      scenes: Record<string, string>;
      portfolioSegmentsApplied?: {
        divisionIds: readonly string[];
        segmentCount: number;
        adoptedPromptCount: number;
      };
    };

    expect(created.saved).toBe(true);
    expect(created.portfolioSegmentsApplied?.segmentCount).toBe(3);
    expect(created.portfolioSegmentsApplied?.adoptedPromptCount).toBe(3);

    const sceneId = created.scenes['scene_1']!;
    expect(sceneId).toBeTruthy();

    // Verify rich voice text fields saved on Character snapshot
    const formalSnap = readExchangeSnapshot(fixture.db, fixture.projectId, created.storyId).snapshot
      .characters.formal;
    expect(formalSnap).toHaveLength(1);
    expect(formalSnap[0]?.profileFields?.['gender']).toBe('男');
    expect(formalSnap[0]?.profileFields?.['voiceTimbre']).toContain('胸腔共鸣');
    expect(formalSnap[0]?.profileFields?.['speechPace']).toContain('咬字清晰');
    expect(formalSnap[0]?.speechStyle).toContain('低沉冷静');

    // Verify PortfolioProductionRepository persistence
    const portfolio = new PortfolioProductionRepository(fixture.db).load(fixture.projectId);
    expect(portfolio).not.toBeNull();
    const activeSegs = portfolio!.state.segments
      .filter((seg) => seg.actOrEpisodeId === sceneId && seg.state === 'ACTIVE')
      .sort((a, b) => a.order - b.order);
    expect(activeSegs.map((s) => s.durationSeconds)).toEqual([3.5, 9, 12]);
    expect(activeSegs[0]?.linkedAssetIds).toEqual([sceneImage.assetId]);
    expect(activeSegs.every((s) => Boolean(s.adoptedPromptBindingId))).toBe(true);

    // Character binding with explicit scene look stateId
    const seg1CharBindings = portfolio!.state.characterBindings.filter(
      (b) => b.segmentId === activeSegs[0]?.id && b.state === 'ACTIVE',
    );
    expect(seg1CharBindings).toHaveLength(1);
    expect(seg1CharBindings[0]?.stateId).toBeTruthy();

    // Verify canonical PromptWorkspaceRepository load & validation passes
    const promptLoaded = await new PromptWorkspaceRepository(fixture.db).load(fixture.projectId);
    expect(promptLoaded).not.toBeNull();
    const adoptedVersionIds = activeSegs.map(
      (seg) =>
        portfolio!.state.promptBindings.find((b) => b.id === seg.adoptedPromptBindingId)
          ?.promptVersionId,
    );
    const promptsById = new Map(
      promptLoaded!.state.history.core.versions.map((v) => [v.id, v.prompt]),
    );
    expect(promptsById.get(adoptedVersionIds[0]!)).toContain('老宅书房门缝缓缓推开');
    expect(promptsById.get(adoptedVersionIds[1]!)).toContain('红木书桌');
    expect(promptsById.get(adoptedVersionIds[2]!)).toContain('签名压痕');
  });

  it('persists SHORT_DRAMA episodes totaling ~180s onto EPISODE division and protects existing videos', () => {
    const owner = randomUUID();
    const saved = invokeCreativeWork(
      fixture.db,
      fixture.projectId,
      owner,
      false,
      'save_creative_work',
      {
        operationId: randomUUID(),
        target: { kind: 'new', title: '三分钟反转', platform: 'SHORT_DRAMA' },
        patches: {
          briefPatch: {
            synopsis: '实习生三分钟内亮出真实审计报告反转全场。',
            targetEpisodeCount: 10,
            targetDurationMinutes: 30,
          },
          characterPatches: [
            {
              op: 'upsert',
              characterId: null,
              tempCharacterKey: 'char_su',
              stage: 'formal_archive',
              name: '苏晚',
              roleLabel: '女主',
              profileTier: 'SUPPORT',
              identity: '审计实习生',
              age: '24岁',
              speechStyle: '清脆利落，语锋带刺',
              profileFields: {
                gender: '女',
                voiceTimbre: '女中高音清亮穿透感强',
                speechPace: '短句快节奏，重音落得干脆',
                catchphrase: '核对一下印章编号。',
              },
              voiceProfile: {
                timbre: '年轻清亮女声，头腔共鸣清晰，吐字如珠落玉盘',
                pace: '较快干脆，反驳时句尾上扬有力',
                habitualTone:
                  '冷静犀利；试音台词：各位董事看清楚了，这份签字日期比公章刻制早了整整半年。',
                catchphrase: '核对一下印章编号。',
              },
            },
          ],
          outlinePatch: {
            containers: [
              {
                op: 'upsert',
                containerType: 'EPISODE',
                containerId: null,
                tempContainerKey: 'ep_1',
                index: 1,
                title: '第一集',
                summary: '会议室当场拆穿假合同。',
              },
            ],
            scenes: [
              {
                op: 'upsert',
                sceneId: null,
                tempSceneKey: 'ep1_s1',
                parentContainerRef: 'ep_1',
                sceneCode: '1-1',
                title: '会议室',
                location: '集团会议室',
                intExt: '内',
                timeOfDay: '日',
                summary: '开篇3秒甩出原始公章比对图。',
                purpose: '打断副总逼宫并反转局势',
                beats: ['3秒拍案抛证', '董事围看', '副总变色强辩'],
              },
              {
                op: 'upsert',
                sceneId: null,
                tempSceneKey: 'ep1_s2',
                parentContainerRef: 'ep_1',
                sceneCode: '1-2',
                title: '走廊',
                location: '电梯厅走廊',
                intExt: '内',
                timeOfDay: '日',
                summary: '苏晚拦截准备销毁备份的秘书。',
                purpose: '留出本集末尾钩子',
                beats: ['急步截住', '手机录音响起', '神秘电话切入'],
              },
            ],
          },
          screenplayPatches: [
            {
              op: 'upsert',
              sceneId: null,
              tempSceneKey: 'ep1_s1',
              episodeHeader: '第一集',
              slugline: '1-1集团会议室日内',
              castList: ['苏晚'],
              rawFormattedText: '△苏晚将文件夹摔在长桌中央。\n苏晚（冷笑）：核对一下印章编号。',
            },
            {
              op: 'upsert',
              sceneId: null,
              tempSceneKey: 'ep1_s2',
              slugline: '1-2电梯厅走廊日内',
              castList: ['苏晚'],
              rawFormattedText: '△电梯门将闭，苏晚一手抵住门缝。\n苏晚：现在走是不是太早了？',
              isEpisodeEnd: true,
              cliffhangerType: '危险逼近',
            },
          ],
          segmentAndPromptPatches: [
            {
              sceneRef: 'ep1_s1',
              segmentIndex: 1,
              durationSec: 4,
              targetVideoModel: 'minimax_h3',
              generationMode: 't2v',
              finalCompiledPromptZh: '竖屏紧景，苏晚利落抬手将红头文件狠摔在会议长桌正中，纸页散开。',
              referenceBindings: { sceneAndPropsFirst: [], charactersAndLooksSecond: ['苏晚'] },
            },
            {
              sceneRef: 'ep1_s1',
              segmentIndex: 2,
              durationSec: 18,
              targetVideoModel: 'minimax_h3',
              generationMode: 't2v',
              finalCompiledPromptZh: '环摇镜头扫过董事们错愕神情，苏晚俯身指着公章细节冷声质问。',
              referenceBindings: { sceneAndPropsFirst: [], charactersAndLooksSecond: ['苏晚'] },
            },
            {
              sceneRef: 'ep1_s1',
              segmentIndex: 3,
              durationSec: 28,
              targetVideoModel: 'minimax_h3',
              generationMode: 't2v',
              finalCompiledPromptZh: '中近景正反打，苏晚条分缕析拆解伪造账目逻辑，长桌冷光映面。',
              referenceBindings: { sceneAndPropsFirst: [], charactersAndLooksSecond: ['苏晚'] },
            },
            {
              sceneRef: 'ep1_s1',
              segmentIndex: 4,
              durationSec: 20,
              targetVideoModel: 'minimax_h3',
              generationMode: 't2v',
              finalCompiledPromptZh: '推轨特写，屏幕比对曲线重合，全场一片哗然。',
              referenceBindings: { sceneAndPropsFirst: [], charactersAndLooksSecond: ['苏晚'] },
            },
            {
              sceneRef: 'ep1_s1',
              segmentIndex: 5,
              durationSec: 20,
              targetVideoModel: 'minimax_h3',
              generationMode: 't2v',
              finalCompiledPromptZh: '中景，苏晚收起文件转身大步推门离开会议室。',
              referenceBindings: { sceneAndPropsFirst: [], charactersAndLooksSecond: ['苏晚'] },
            },
            {
              sceneRef: 'ep1_s2',
              segmentIndex: 1,
              durationSec: 12,
              targetVideoModel: 'seedance_2_5',
              generationMode: 't2v',
              finalCompiledPromptZh: '跟拍走廊快走，高跟鞋清脆敲击石砖，前方电梯门正欲合拢。',
              referenceBindings: { sceneAndPropsFirst: [], charactersAndLooksSecond: ['苏晚'] },
            },
            {
              sceneRef: 'ep1_s2',
              segmentIndex: 2,
              durationSec: 26,
              targetVideoModel: 'seedance_2_5',
              generationMode: 't2v',
              finalCompiledPromptZh: '侧逆光近景，苏晚抬手硬生生抵住电梯金属门缝，迫使门重新弹开。',
              referenceBindings: { sceneAndPropsFirst: [], charactersAndLooksSecond: ['苏晚'] },
            },
            {
              sceneRef: 'ep1_s2',
              segmentIndex: 3,
              durationSec: 22,
              targetVideoModel: 'seedance_2_5',
              generationMode: 't2v',
              finalCompiledPromptZh: '特写，苏晚亮出手机实时录音界面，眼神锋利逼近镜头。',
              referenceBindings: { sceneAndPropsFirst: [], charactersAndLooksSecond: ['苏晚'] },
            },
            {
              sceneRef: 'ep1_s2',
              segmentIndex: 4,
              durationSec: 30,
              targetVideoModel: 'google_omni_flash_1_2',
              generationMode: 't2v',
              finalCompiledPromptZh: '大特写定格钩子，来电显示弹出匿名警告，电梯冷白顶灯微闪骤暗。',
              referenceBindings: { sceneAndPropsFirst: [], charactersAndLooksSecond: ['苏晚'] },
            },
          ],
        },
      },
      null,
      { directorCore },
    ) as {
      storyId: string;
      revision: number;
      portfolioSegmentsApplied?: { divisionIds: readonly string[]; segmentCount: number };
    };

    const episodeDivId = saved.portfolioSegmentsApplied?.divisionIds[0]!;
    expect(episodeDivId).toBeTruthy();

    const portfolio = new PortfolioProductionRepository(fixture.db).load(fixture.projectId);
    const epSegs = portfolio!.state.segments
      .filter((s) => s.actOrEpisodeId === episodeDivId && s.state === 'ACTIVE')
      .sort((a, b) => a.order - b.order);
    const totalSec = epSegs.reduce((sum, s) => sum + s.durationSeconds, 0);
    expect(totalSec).toBe(180);
    expect(epSegs.every((s) => Boolean(s.adoptedPromptBindingId))).toBe(true);

    // Seed an existing rendered video take on this episode division
    const videoAsset = new AssetRepository(fixture.db).create({
      projectId: fixture.projectId,
      type: 'VIDEO',
      name: 'ep1-take1.mp4',
      mimeType: 'video/mp4',
      storagePath: 'assets/ep1-take1.mp4',
      sizeBytes: 2048,
      hashSha256: 'cafebabecafebabecafebabecafebabecafebabecafebabecafebabecafebabe',
      lifecycleState: 'ACTIVE',
      healthState: 'HEALTHY',
    });
    new DailiesTakeRepository(fixture.db).create({
      projectId: fixture.projectId,
      workId: saved.storyId,
      divisionId: episodeDivId,
      segmentId: epSegs[0]!.id,
      scope: 'SEGMENT',
      assetId: videoAsset.id,
      label: 'Take 1',
      sourceKind: 'IMPORTED',
      isCircleTake: true,
    });

    const firstSceneId =
      epSegs[0]!.sourceSceneId ??
      new WorkEntryService(fixture.db)
        .list({ projectId: fixture.projectId, workId: saved.storyId, libraryKey: 'SCENE', limit: 1, offset: 0 })
        .entries[0]?.id;
    expect(firstSceneId || episodeDivId).toBeTruthy();

    const actSceneId = new StoryService(fixture.db).getStorySnapshot(
      saved.storyId,
      fixture.projectId,
    ).acts[0]!.sequences[0]!.scenes[0]!.scene.id;

    // Without overwriteExistingVideos: true -> must fail with CREATIVE_PORTFOLIO_VIDEO_LOCKED
    let thrown: unknown;
    try {
      invokeCreativeWork(
        fixture.db,
        fixture.projectId,
        owner,
        false,
        'save_creative_work',
        {
          operationId: randomUUID(),
          target: { kind: 'existing', storyId: saved.storyId, expectedRevision: saved.revision },
          patches: {
            segmentAndPromptPatches: [
              {
                sceneRef: actSceneId,
                segmentIndex: 1,
                durationSec: 10,
                targetVideoModel: 'minimax_h3',
                generationMode: 't2v',
                finalCompiledPromptZh: '试图未授权覆盖已有视频分场。',
                referenceBindings: { sceneAndPropsFirst: [], charactersAndLooksSecond: [] },
              },
            ],
          },
        },
        null,
        { directorCore },
      );
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(AgentError);
    expect((thrown as AgentError).code).toBe('CREATIVE_PORTFOLIO_VIDEO_LOCKED');

    // With overwriteExistingVideos: true -> allowed
    const overwritten = invokeCreativeWork(
      fixture.db,
      fixture.projectId,
      owner,
      false,
      'save_creative_work',
      {
        operationId: randomUUID(),
        target: { kind: 'existing', storyId: saved.storyId, expectedRevision: saved.revision },
        patches: {
          segmentAndPromptPatches: [
            {
              sceneRef: actSceneId,
              segmentIndex: 1,
              durationSec: 12,
              targetVideoModel: 'minimax_h3',
              generationMode: 't2v',
              overwriteExistingVideos: true,
              finalCompiledPromptZh: '显式确认覆盖已有视频分场并重新生成第1镜。',
              referenceBindings: { sceneAndPropsFirst: [], charactersAndLooksSecond: [] },
            },
          ],
        },
      },
      null,
      { directorCore },
    ) as { saved: boolean; portfolioSegmentsApplied?: { segmentCount: number } };
    expect(overwritten.saved).toBe(true);
    expect(overwritten.portfolioSegmentsApplied?.segmentCount).toBe(1);
    const afterOverwrite = new PortfolioProductionRepository(fixture.db).load(fixture.projectId)!;
    const afterActive = afterOverwrite.state.segments.filter(
      (s) => s.actOrEpisodeId === episodeDivId && s.state === 'ACTIVE',
    );
    expect(afterActive.map((s) => s.durationSeconds)).toEqual([12]);
  });

  it('validates both SHORT_DRAMA and MOVIE examples in GEMINI_MCP_SYNC_SPEC.md and verifies Gemini voiceprint boundary', () => {
    expect((GEMINI_PRODUCTION_TOOLS as readonly string[])).not.toContain(
      'generate_character_voiceprint',
    );
    expect((GEMINI_CREATIVE_TOOLS as readonly string[])).not.toContain(
      'generate_character_voiceprint',
    );
    expect(AGENT_TOOLS).toContain('generate_character_voiceprint');

    const specPath = resolve(__dirname, '../../../../../GEMINI_MCP_SYNC_SPEC.md');
    const specContent = readFileSync(specPath, 'utf8');
    const jsonBlocks = [...specContent.matchAll(/```json\r?\n([\s\S]*?)\r?\n```/g)];
    expect(jsonBlocks).toHaveLength(2);

    const shortDramaInput = JSON.parse(jsonBlocks[0]![1]!) as Record<string, unknown>;
    const movieInput = JSON.parse(jsonBlocks[1]![1]!) as Record<string, unknown>;

    const parsedShort = creativeWorkDefinitions.save_creative_work.schema.parse(shortDramaInput);
    const parsedMovie = creativeWorkDefinitions.save_creative_work.schema.parse(movieInput);
    expect(parsedShort.patches.segmentAndPromptPatches).toHaveLength(9);
    expect(
      (parsedShort.patches.segmentAndPromptPatches ?? []).reduce((s, p) => s + p.durationSec, 0),
    ).toBe(180);
    expect(parsedMovie.patches.segmentAndPromptPatches).toHaveLength(3);

    const owner = randomUUID();
    const shortRes = invokeCreativeWork(
      fixture.db,
      fixture.projectId,
      owner,
      false,
      'save_creative_work',
      shortDramaInput,
      null,
      { directorCore },
    ) as { saved: boolean; portfolioSegmentsApplied?: { segmentCount: number } };
    expect(shortRes.saved).toBe(true);
    expect(shortRes.portfolioSegmentsApplied?.segmentCount).toBe(9);

    const movieRes = invokeCreativeWork(
      fixture.db,
      fixture.projectId,
      owner,
      false,
      'save_creative_work',
      movieInput,
      null,
      { directorCore },
    ) as { saved: boolean; portfolioSegmentsApplied?: { segmentCount: number } };
    expect(movieRes.saved).toBe(true);
    expect(movieRes.portfolioSegmentsApplied?.segmentCount).toBe(3);
  });
});
