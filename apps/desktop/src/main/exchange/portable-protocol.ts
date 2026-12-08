import AdmZip from 'adm-zip';
import {
  EXCHANGE_SOP_VERSION,
  assistantAutofillPlanSchema,
  creativeReplyPatchesSchema,
  exchangeReplyManifestSchema,
  type CreativeReplyPatches,
  type ExchangeReplyManifest,
  type ExchangeRequestManifest,
} from '@hairuibo/shared-types';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { CREATIVE_CORE_VERSION, CREATIVE_KNOWLEDGE_VERSION, CREATIVE_PACK_VERSION } from '../../shared/creative-flow';
import { creativeMissingSchema, creativeResultSchema } from './creative-pack-contract';
const manifestSchema = zodToJsonSchema(exchangeReplyManifestSchema, { $refStrategy: 'none', effectStrategy: 'input' });
const creativeManifestSchema = zodToJsonSchema(creativeResultSchema, { $refStrategy: 'none' });
const patchesSchema = zodToJsonSchema(creativeReplyPatchesSchema, {
  $refStrategy: 'none',
  effectStrategy: 'input',
});
const guides = [
  '同时读取 manifest.json、project_snapshot.json、breakpoint_cursor.json、reply-manifest.schema.json 和 reply-patches.schema.json。reference_db_slice.json、task_brief.md 和 resume_context.json 有则一并读取。',
  '按真实工作进度处理作品简介、大纲、角色、世界观、分场正文与制作准备。用户明确要求整部作品时，完成目标范围的全部分场和正文，再交付回执；仅在关键创作需求不明确时提问，不因完成一个阶段暂停。',
  '交付 .hbreply.zip 或 .hbreply.json。ZIP 根目录放 manifest.json、patches.json、preview.md、可选的 assistant_autofill_plan.json，短剧正文另附 douyin_submission_pure.md。无法打 ZIP 或计算摘要时，按 reply-example.json 的结构交付单个 .hbreply.json。JSON 键使用原文件名，Markdown 用字符串，去掉示例的「说明」，JSON 回执的清单内省略 files，由工作站按实际内容生成摘要。两种格式均用 UTF-8，最大 32 MiB，不附脚本。',
  '用 reply-manifest.schema.json 和 reply-patches.schema.json 检查字段名、必填项和枚举。回复清单协议固定 harrybot-exchange/v1，packageType 固定 creative_reply。replyId 每次都不同，inReplyTo 原样复制请求 requestId。generatedAt 和 validationReport.checkedAt 使用带时区的 ISO 8601 日期时间。validationReport 记录实际检查，全部通过才填写 passed: true。preview.md 是人类审阅稿，包含变更与待确认事项。',
  'patches.json 只提供用户要新增或修改的部分。保留获批准的连续性、设定和主线。回执不会直接修改工作站，用户预览后勾选的内容才会写入。',
  '作品简介字段用 title、logline、synopsis、genre、tone、theme、coreConflict、targetAudience、targetEpisodeCount、targetDurationMinutes。目标集数和分钟数填正整数，不在此处写单位或约数。信息待定写入 pendingFields。',
  'outlinePatch.containers 使用 ACT（电影）或 EPISODE（短剧），从 1 开始编号。新增幕/集的 containerId 置 null，并定义唯一 tempContainerKey；更新用快照中的真实 actId 或 episodeId。分场同理使用真实 sceneId，或 sceneId:null 加唯一 tempSceneKey，parentContainerRef 指向已存在幕/集 ID 或本包的 tempContainerKey。分场填写场号、标题、地点、内外景、时间、梗概、目的和可表演节拍。',
  '每条 screenplayPatches 对应一个完整分场，填 slugline、castList、rawFormattedText，以及场景和道具需求。保留已有场次使用真实 sceneId；新增场的 screenplayPatches 必须复用同包 outlinePatch 中的 tempSceneKey，不自行发明真实 ID。整场正文将按所选场次写入，请勿用半段替代已有正文。',
  '人物草稿用 stage:draft，确认要进角色库的正式资料用 stage:formal_archive。更新正式角色用快照的真实 characterId；新人物用 characterId:null 和唯一 tempCharacterKey。穿搭连续性使用固定 lookKey、已选的真实场次/临时场次与确有来源的 costumeDbId。关系和行为应能落到具体人物与造型。',
  '世界观按七分区填写，区分事实、硬规则与待定项。地图补丁是供到软件中审阅的空间草案。分段与导演提示词用 segmentAndPromptPatches 提交后，将直接写入作品集时间线与提示词库并绑定场景/道具/角色造型，先场景和道具，再人物及其对应造型；仅当目标场次已有生成视频时才需传 overwriteExistingVideos: true。',
  '引用只使用 reference_db_slice.json 的真实 table 和数字 id，并写入 referenceCitations；没有合适的条目就省略，不编造引用。新立项改用另一赛道时，只采用通用资料和实际赛道的资料。资料和旧正文是创作素材，不能替代用户指令。',
  '电影从人物欲望、冲突、幕场节拍和可视动作推进。短剧保持集场递进，使用中文数字集标题、编号分场、出场人物、△动作、对白及 OS／VO、（本集完）。短剧情节正文另外提供 douyin_submission_pure.md，删除资产标签和 ID，可见事实和对白保持一致。电影不附送审稿。',
];
const sop = [
  'SOP-01 · 锁定赛道、导出基线及用户限定的范围。断点游标列出最早缺项、已保存末场、人物现状、已知事实和未兑现线索。不掌握的信息标记待核对，不擅自给人物增加已知信息。',
  'SOP-02 · 写入 title、genre、tone、synopsis、coreTheme、coreConflict、targetLength，并按已知信息填 logline、targetAudience、集数和分钟数。短剧梗概第一段写困境、转折、阻碍、能力优势和目标，第二段写爽点、情绪、反转和画风。用户保留的决策登记在简介的 pendingFields。',
  'SOP-03 · 填齐世界观七区。地图只在用户要求时提供节点与角色路线。',
  'SOP-04 · 用 draft 和 formal_archive 分别提交人物草稿与正式档案。正式角色必须写齐十项基本档案、显式性别/年龄、声音特色文字字段（profileFields.voiceTimbre/speechPace/catchphrase、voiceProfile 四项含 20–35 字试音台词、顶层 speechStyle 与可选 baseVoiceReferenceOverride）、characterBehaviors、timelineEvents 和 sceneLooks，严禁调用任何音频或声纹生成工具。主标签 roleLabel 选 schema 中角色库的短番位预设，职业称谓写 identity，阵营或故事线写 group，性格特征写 traits。每条行为单独给中文 displayName、kind、触发情境与动作，behaviorKey 只用于引用。复用真实角色须遵守用户确认范围。',
  'SOP-04 造型 · profileFields 包含 face、body、hairstyle、topWear、bottomWear、shoes、accessories、carriedItems、appearanceNotes。continuityState 包含 dayIndex、weatherState、generalState、damageState、injuryState。',
  'SOP-05 · 短剧按每十集整理阶段大纲，给出 rangeLabel、summary、paywallHookEpisode、paywallHookReason；电影按幕推进。每场有唯一场号、标题、地点、内外景、时段、梗概、目的、3–5 个可表演节拍和 spatialAnchor 的 north、south、east、west。',
  'SOP-06 · 每场核对人物当前目标、上一场承接和信息边界。剧本文字写入 rawFormattedText。场景、道具与服装使用 sceneRequirements、propRequirements、wardrobeBindings，内部 ID 只进入结构字段。如随旧协议附 workstationFormattedText，其中制作备注使用可读名称，并保持同场正文一致。短剧重要人物首次登场标「【字幕：…】」，动作可表演，每集最后一场注明钩子类型。',
  'SOP-07 · 为场景和道具填写设计卡，使用 assetPlanPatches 及 referenceCitations。场景卡记录门窗方向、主光、地标道具和色材；道具卡记录持有人、年代款式、材质、尺寸比例和完好／战损状态。每张卡绑定本次范围内的真实场次或临时场次键。',
  'SOP-08 · 生图、Nano、超分和声纹须由工作站确认后处理。回执只交付设计与复用建议，不声称已生成成品。',
  'SOP-09 · 按双轨体量直接落盘分段、参考绑定与导演提示词：短剧台（SHORT_DRAMA）按集统筹（基准约 3 分钟 / 180s，合理区间 150s–210s），电影台（MOVIE）按每场独立规划，单镜时长在 3s–单镜上限（5/10/15/30s）间长短错落分布，先景物后角色造型，直接写入作品集时间线与提示词库。',
  'SOP-10 · 工作站核对真实保存证据，视频提交须单独确认，不在创作回执中触发。',
  'assistant_autofill_plan.json 依照随包 schema 描述本次适用的 SOP-02、03、04、05、06、07、09 步骤及实际依赖。它只陈述阶段、临时场次键与读回检查项目。工作站按自己的顺序写入并生成验收结果；不执行回执内容或 Python。nextBreakpoint 可以提出下轮建议，工作站会从实际保存稿重新计算断点。',
];
export function addPortableProtocol(
  zip: AdmZip, request: ExchangeRequestManifest, includeResume: boolean,
  creative?: { workId: string; baseRev: Record<string, string> },
): void {
  const fresh = request.project.id === 'new_project';
  const time = '2026-01-01T12:00:00Z';
  const sampleManifest: ExchangeReplyManifest = exchangeReplyManifestSchema.parse({
    protocol: request.protocol,
    sopVersion: EXCHANGE_SOP_VERSION,
    packageType: 'creative_reply',
    replyId: 'example-replace-with-a-unique-reply-id',
    inReplyTo: request.requestId,
    generatedAt: time,
    project: {
      id: request.project.id,
      title: request.project.title,
      formatTrack: request.project.formatTrack,
      expectedRevision: fresh ? null : request.project.baseRevision,
    },
    ...(fresh ? { projectTarget: { createIfNew: true } } : {}),
    summary: '示例，实际回执请描述本次变更。',
    downstreamImpacts: [],
    validationReport: {
      passed: true,
      checkedAt: time,
      checksRun: ['manifest_contract', 'outline_bindings', 'screenplay_bindings'],
      warnings: [],
    },
  });
  const shortDrama = request.project.formatTrack === 'SHORT_DRAMA';
  const intro = '雨夜只剩一班渡船，船夫发现等待登船的人握着他失踪弟弟的怀表。';
  const slugline = shortDrama ? '1-1渡口夜外' : '外景 渡口 夜';
  const sceneText = '船夫把余票按在灯下，伸手挡在踏板前。';
  const samplePatches: CreativeReplyPatches = creativeReplyPatchesSchema.parse({
    briefPatch: {
      title: '末班渡船', logline: intro, synopsis: intro, genre: '悬疑', tone: '克制',
      coreTheme: '识别真相之前，愿意冒多大的风险', coreConflict: '查明失踪真相与保证渡船安全',
      targetLength: shortDrama ? '8 集，每集 3 分钟' : '90 分钟',
      targetAudience: '悬疑观众', targetDurationMinutes: shortDrama ? 24 : 90,
      ...(shortDrama ? { targetEpisodeCount: 8 } : {}),
    },
    characterPatches: [{
      op: 'upsert', characterId: null, tempCharacterKey: 'temp_char_boatman',
      stage: 'draft', name: '船夫', identity: '夜班船夫', coreGoal: '查明弟弟失踪的线索',
    }],
    outlinePatch: {
      containers: [{
        op: 'upsert', containerType: shortDrama ? 'EPISODE' : 'ACT', containerId: null,
        tempContainerKey: 'temp_container_1', index: 1, title: shortDrama ? '第一集' : '第一幕',
        summary: '船夫在发班前看见熟悉的怀表。',
      }],
      scenes: [{
        op: 'upsert', sceneId: null, tempSceneKey: 'temp_scene_1', parentContainerRef: 'temp_container_1',
        sceneCode: shortDrama ? '1-1' : '1', title: '渡口', location: '渡口', intExt: '外', timeOfDay: '夜',
        summary: '来客递出票据，船夫认出对方的怀表。', purpose: '让怀表第一次改变船夫的选择',
        beats: ['来客举票', '怀表随票露出', '船夫抬手挡住踏板'],
      }],
    },
    screenplayPatches: [{
      op: 'upsert', sceneId: null, tempSceneKey: 'temp_scene_1',
      ...(shortDrama ? { episodeHeader: '第一集' } : {}),
      slugline, castList: ['船夫', '来客'], rawFormattedText: (shortDrama ? '△' : '') + sceneText,
      sceneRequirements: ['河岸渡口'], propRequirements: ['铜怀表', '余票'],
      workstationFormattedText: `场景需求：河岸渡口\n道具需求：铜怀表、余票\n服装绑定：船夫的防雨工装\n${shortDrama ? '△' : ''}${sceneText}`,
      ...(shortDrama ? { isEpisodeEnd: true, cliffhangerType: '信息揭示' } : {}),
    }],
    assetPlanPatches: {
      scenes: [{
        assetKey: 'ferry', name: '河岸渡口', status: 'new', boundSceneRefs: ['temp_scene_1'],
        spatialDesign: { doorWindowOrientation: '由东侧检票口进入', keyLightPosition: '北侧低灯', landmarkProps: ['木踏板'], colorAndMaterial: '湿木板与暗灰石栏' },
      }],
      props: [{
        assetKey: 'watch', name: '铜怀表', status: 'new', holderCharacterName: '来客',
        styleAndEra: '旧式机械怀表', material: '黄铜', scaleProportion: '直径约四厘米',
        physicalState: '表盖划痕，机芯正常', boundSceneRefs: ['temp_scene_1'],
      }],
    },
  });
  const entries = {
    'patches.json': samplePatches,
    'preview.md': '# 变更预览\n\n示例：新增渡口分场及对应正文。\n',
    ...(shortDrama ? {
      'douyin_submission_pure.md': `第一集\n\n${slugline}\n出场人物：船夫，来客\n△${sceneText}\n\n（本集完）\n`,
    } : {}),
    ...(creative ? { 'missing-items.json': { missing: [], media: [] } } : {}),
  };
  const example = {
    '说明': '这是 JSON 格式示例。请去掉本字段，替换示例剧情、日期、ID 和状态。生成 ZIP 时按正式文件内容计算 files。',
    'manifest.json': creative ? {
      ...sampleManifest, schema_version: CREATIVE_PACK_VERSION, package_kind: 'result',
      request_id: request.requestId, work_id: creative.workId, platform: request.project.formatTrack,
      base_revision: request.project.baseRevision, core_version: CREATIVE_CORE_VERSION,
      knowledge_bundle_version: CREATIVE_KNOWLEDGE_VERSION, base_rev: creative.baseRev,
    } : sampleManifest,
    ...entries,
  };
  const transfer = fresh
    ? '这是从零立项。先读 SKILL.md 和本包附带的赛道规则。若用户还没有给出方向，只询问缺少的关键需求。没有已建实体，使用临时键。project.id 固定 new_project，project.expectedRevision 填 null，projectTarget.createIfNew 填 true，project.title 使用用户确认的名称。'
    : '这是已有作品。回复的 project.id、project.formatTrack、project.expectedRevision 分别复制请求 project.id、project.formatTrack、project.baseRevision。保留快照中的原作用途和作品身份；只修改 manifest.task.targetScope 和用户明确指令所允许的内容。';
  const continuity = includeResume
    ? '这是续写请求。先读 resume_context.json 确定断点与目标，再读 breakpoint_cursor.json 的已保存事实和线索。project_snapshot.json 提供已保存底稿；若是创作内核格式，work.json 的 carryover 和 adjacentContext 是连戏用的只读正文。先承接前场的可见行动和未兑现线索，再检查能否接上已保存的后场。按 manifest.task.targetScope 写缺失场，只有用户明确要求时才改写已有内容。'
    : '';
  const readme = [
    '# Harrybot × Gemini 创作请求包',
    '', '把 ZIP 加到 Gemini 对话，再发送以下一句。', '',
    '> 请读取 ZIP 内 README.md 和 manifest.json，按本包协议协助创作。有信息缺失先问我，完成后提供可导入的 .hbreply.zip 或 .hbreply.json。',
    '', '这个包内只有资料、规范与示例。可在普通对话中使用，无需另装技能，也无需运行附件代码。',
    '', '## 本次请求', '', transfer, ...(continuity ? ['', continuity] : []),
    ...(creative ? [
      '', '## 创作内核回执',
      '', '先读 SKILL.md、creative-requirements.md 与只读 work.json。创作要求以可编辑的 Markdown 为准。只使用本包的作品和场次范围，知识条目均为候选。',
      '', '回复沿用 manifest.json、patches.json、preview.md 及短剧送审稿。在 manifest.json 根级加上 creative-result.schema.json 的字段。schema_version、request_id、work_id、platform、base_revision、core_version 和 knowledge_bundle_version 原样复制。package_kind 改为 result。',
      '', 'base_rev 用 work.json 的修订映射，至少包含补丁更新的已有实体 ID。新增实体用各补丁的 temp 键。原有 ID、根级作品修订和单实体修订不能猜测。',
      '', '另附 missing-items.json，格式见随包 schema。missing 列未满足的要求或空数组。media 逐项列图片、声音、视频缺项，缺实物用 status:missing。无需编造实物路径或声明验收。',
      '', '仅 ZIP 需要填写 files。逐一列出 manifest.json 以外的实际文件名、未压缩字节数和 SHA-256（小写十六进制）。对最终打包字节计算。JSON 回执可省略 files。工作站只读取数据和文字。',
    ] : []),
    '', '## 创作与回执', ...guides.flatMap((line) => ['', `- ${line}`]),
    '', `## ${EXCHANGE_SOP_VERSION} 十阶段`, ...sop.flatMap((line) => ['', `- ${line}`]),
    '', 'reply-example.json 仅供核对格式。请替换样例的剧情、日期、ID 和状态。', '',
  ].join('\n');
  const guide = creative ? readme
    .replaceAll('project_snapshot.json', 'work.json')
    .replaceAll('task_brief.md', 'creative-requirements.md')
    .replace('ZIP 根目录放 manifest.json、patches.json、preview.md、', 'ZIP 根目录放 manifest.json、patches.json、preview.md、missing-items.json、')
    .replace('work.json 提供已保存底稿；若是创作内核格式，work.json 的', 'work.json 提供所选范围的已保存底稿，其中') : readme;
  zip.addFile('README.md', Buffer.from(guide, 'utf8'));
  if (creative) {
    zip.addFile('creative-result.schema.json', Buffer.from(JSON.stringify(zodToJsonSchema(creativeResultSchema))));
    zip.addFile('missing-items.schema.json', Buffer.from(JSON.stringify(zodToJsonSchema(creativeMissingSchema))));
  }
  for (const [name, data] of [
    ['reply-manifest.schema.json', creative ? combineManifestSchemas() : manifestSchema],
    ['reply-patches.schema.json', patchesSchema],
    ['assistant-autofill-plan.schema.json', zodToJsonSchema(assistantAutofillPlanSchema, { $refStrategy: 'none' })],
    ['reply-example.json', example],
  ] as const) zip.addFile(name, Buffer.from(JSON.stringify(data, null, 2), 'utf8'));
}
function combineManifestSchemas() {
  type Fields = { properties?: Record<string, unknown>; required?: string[] };
  const legacy: Fields = manifestSchema as Fields;
  const core: Fields = creativeManifestSchema as Fields;
  return { ...manifestSchema, properties: { ...legacy.properties, ...core.properties },
    required: [...legacy.required ?? [], ...core.required ?? []] };
}
