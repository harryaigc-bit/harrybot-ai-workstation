import type { WorkCategoryDto } from '@hairuibo/ipc-contracts';
import { writingTrackGuidance } from '../../shared/writing-track-guidance';

export type { AssistantProvider as AiWritingProvider } from '../../shared/codex';

export interface AiWritingSections {
  readonly intro: boolean;
  readonly worldBible: boolean;
  readonly characters: boolean;
  readonly characterLooksAndBehaviors: boolean;
  readonly timelinesAndArcs: boolean;
  readonly outline: boolean;
  readonly screenplay: boolean;
  readonly locationsAndScenes: boolean;
  readonly propsAndCostumes: boolean;
  readonly cinematographyAndAudio: boolean;
  readonly notesAndPortfolioSync: boolean;
}

export const DEFAULT_AI_WRITING_SECTIONS: AiWritingSections = {
  intro: true,
  worldBible: true,
  characters: true,
  characterLooksAndBehaviors: true,
  timelinesAndArcs: true,
  outline: true,
  screenplay: true,
  locationsAndScenes: true,
  propsAndCostumes: true,
  cinematographyAndAudio: true,
  notesAndPortfolioSync: true,
};

export const CORE_ONLY_AI_WRITING_SECTIONS: AiWritingSections = {
  intro: true,
  worldBible: true,
  characters: true,
  characterLooksAndBehaviors: false,
  timelinesAndArcs: false,
  outline: true,
  screenplay: true,
  locationsAndScenes: false,
  propsAndCostumes: false,
  cinematographyAndAudio: false,
  notesAndPortfolioSync: false,
};

export const EMPTY_AI_WRITING_SECTIONS: AiWritingSections = {
  intro: false,
  worldBible: false,
  characters: false,
  characterLooksAndBehaviors: false,
  timelinesAndArcs: false,
  outline: false,
  screenplay: false,
  locationsAndScenes: false,
  propsAndCostumes: false,
  cinematographyAndAudio: false,
  notesAndPortfolioSync: false,
};

export interface AiWritingSectionItem {
  readonly key: keyof AiWritingSections;
  readonly label: string;
  readonly hint: string;
}

export interface AiWritingSectionGroup {
  readonly id: 'foundation' | 'cast' | 'script' | 'assets';
  readonly title: string;
  readonly items: readonly AiWritingSectionItem[];
}

export const AI_WRITING_SECTION_GROUPS: readonly AiWritingSectionGroup[] = [
  {
    id: 'foundation',
    title: '作品基础与世界观',
    items: [
      {
        key: 'intro',
        label: '作品简介与定位',
        hint: 'logline、梗概、题材基调、主题冲突、受众与时长/集数',
      },
      {
        key: 'worldBible',
        label: '世界观圣经',
        hint: '7 大规范板块 + 世界规则 + 势力阵营与关联',
      },
    ],
  },
  {
    id: 'cast',
    title: '角色与人物资产',
    items: [
      {
        key: 'characters',
        label: '角色完整档案与关系网',
        hint: '7 模块 33 项人设、人物关系网、写作台定位与目标',
      },
      {
        key: 'characterLooksAndBehaviors',
        label: '多套换装形象与特征行为',
        hint: '写实换装状态、剧后 sceneLooks 映射、习惯动作与微表情',
      },
      {
        key: 'timelinesAndArcs',
        label: '时间线与角色弧光',
        hint: '故事事件线、角色状态变化弧光、角色成长时间线',
      },
    ],
  },
  {
    id: 'script',
    title: '大纲与可拍剧本',
    items: [
      {
        key: 'outline',
        label: '分幕大纲、场次与节拍',
        hint: '幕/集、序列、场次目的、剧情节拍、出场角色与地点绑定',
      },
      {
        key: 'screenplay',
        label: '完整格式化剧本正文',
        hint: '可拍级 MAIN 正文，按场次分批写入并绑定 sceneId',
      },
    ],
  },
  {
    id: 'assets',
    title: '作品资产库（纯文字）',
    items: [
      {
        key: 'locationsAndScenes',
        label: '地点库与场景资产',
        hint: '空间地点 Location、数据库场景卡 SCENE、可选地图条目',
      },
      {
        key: 'propsAndCostumes',
        label: '道具库与服装库',
        hint: '数据库作品集道具 PROP 与服装 COSTUME 结构化描述',
      },
      {
        key: 'cinematographyAndAudio',
        label: '视听与表演资产库',
        hint: '声音 SOUND、光影 LIGHTING、镜头 SHOT、特色动作/表情',
      },
      {
        key: 'notesAndPortfolioSync',
        label: '创作笔记与作品集同步',
        hint: '伏笔/连续性/待补图清单笔记 + 作品集分场与角色对齐',
      },
    ],
  },
];

export const AI_WRITING_GENRE_PRESETS: readonly string[] = [
  '悬疑推理',
  '都市情感',
  '科幻近未来',
  '古风权谋',
  '现实主义',
  '奇幻冒险',
];

export const AI_WRITING_TONE_OPTIONS: readonly string[] = [
  '写实克制',
  '强反转快节奏',
  '冷峻黑色电影',
  '热血成长',
  '温情治愈',
  '暗黑惊悚',
];

export interface AiWritingScalePreset {
  readonly id: string;
  readonly label: string;
  readonly summary: string;
  readonly targetDurationMinutes: number;
  readonly targetEpisodeCount?: number;
}

export const MOVIE_SCALE_PRESETS: readonly AiWritingScalePreset[] = [
  {
    id: 'short_15',
    label: '微电影 / 短片（约 15 分钟）',
    summary: '约 15 分钟 · 建议 3 幕 6–8 场',
    targetDurationMinutes: 15,
  },
  {
    id: 'mid_45',
    label: '中篇电影（约 45 分钟）',
    summary: '约 45 分钟 · 建议 3 幕 12–16 场',
    targetDurationMinutes: 45,
  },
  {
    id: 'feature_90',
    label: '院线长片（约 90 分钟）',
    summary: '约 90 分钟 · 建议 3–4 幕 20–28 场',
    targetDurationMinutes: 90,
  },
  {
    id: 'epic_120',
    label: '史诗长片（约 120 分钟）',
    summary: '约 120 分钟 · 建议 4–5 幕 30–40 场',
    targetDurationMinutes: 120,
  },
];

export const SHORT_DRAMA_SCALE_PRESETS: readonly AiWritingScalePreset[] = [
  {
    id: 'ep_6',
    label: '迷你短剧（6 集）',
    summary: '共 6 集 · 每集约 2–3 分钟（总计约 15 分钟）',
    targetDurationMinutes: 15,
    targetEpisodeCount: 6,
  },
  {
    id: 'ep_12',
    label: '精品短剧（12 集）',
    summary: '共 12 集 · 每集约 2–3 分钟（总计约 30 分钟）',
    targetDurationMinutes: 30,
    targetEpisodeCount: 12,
  },
  {
    id: 'ep_24',
    label: '常规短剧（24 集）',
    summary: '共 24 集 · 每集约 2 分钟（总计约 48 分钟）',
    targetDurationMinutes: 48,
    targetEpisodeCount: 24,
  },
  {
    id: 'ep_60',
    label: '长篇竖屏短剧（60 集）',
    summary: '共 60 集 · 每集约 1.5–2 分钟（总计约 90 分钟）',
    targetDurationMinutes: 90,
    targetEpisodeCount: 60,
  },
];

export function scalePresetsForCategory(category: WorkCategoryDto): readonly AiWritingScalePreset[] {
  return category === 'MOVIE' ? MOVIE_SCALE_PRESETS : SHORT_DRAMA_SCALE_PRESETS;
}

export interface AiWritingPromptInput {
  readonly projectId: string;
  readonly storyId: string;
  readonly title: string;
  readonly category: WorkCategoryDto;
  readonly premise: string;
  readonly genre: string;
  readonly tone: string;
  readonly scale: AiWritingScalePreset;
  readonly extraNotes?: string;
  readonly sections: AiWritingSections;
  readonly localOllama?: boolean;
}

/**
 * Builds the structured autonomous prompt sent to Codex / Antigravity after a new work is created.
 * Covers all selected non-image work content and assets in topological order while strictly forbidding
 * image generation (images are created separately later by the user).
 */
export function buildAiWritingPrompt(input: AiWritingPromptInput): string {
  const categoryLabel = input.category === 'MOVIE' ? '电影' : '短剧';
  const lines: string[] = [
    `请为刚创建的新作品《${input.title}》（${categoryLabel}）从 0 开始规划并补齐所选全部作品内容与文字资产，直接通过软件工具落盘保存，不要只在对话框输出文本。`,
    '',
    '【目标对象】',
    `- projectId: ${input.projectId}`,
    `- storyId: ${input.storyId}`,
    `- 作品名称: 《${input.title}》`,
    `- 作品类型: ${categoryLabel}（${input.category}，已锁定）`,
    '',
    '【用户确认的创作方向】',
    `- 核心故事创意 / 剧情走向: ${input.premise.trim()}`,
    `- 题材风格: ${input.genre.trim() || '由你结合创意确定'}`,
    `- 叙事基调: ${input.tone.trim() || '由你结合题材确定'}`,
    `- 目标规模: ${input.scale.label}（${input.scale.summary}）`,
  ];

  if (input.extraNotes && input.extraNotes.trim()) {
    lines.push(`- 补充要求 / 禁忌 / 特别设定: ${input.extraNotes.trim()}`);
  }

  const trackGuidance = writingTrackGuidance(input.category);
  if (trackGuidance) lines.push('', trackGuidance);

  lines.push(
    '',
    '【全局铁律：仅建文字与结构化资产，严禁生成任何图片】',
    '- 严禁调用 generate_three_view 或任何生图/生视频工具，严禁生成海报、角色四视图、场景图或道具图，也不要触发文件导入窗口。',
    '- 所有视觉/视听资产只写入完整结构化文本与 promptDescription，全部图片留待用户后续按需单独生成。',
    '',
    '【请按以下依赖顺序执行并逐阶段落盘】',
  );

  const stages: string[] = [
    `先调用 agent_context 与 read_writing(projectId="${input.projectId}", storyId="${input.storyId}") 获取 work.collectionId、storyRevision、world.guide、characterWardrobeGuide、characterBehaviorGuide，并用 list_creative_actions 查询下文涉及动作的参数签名（不猜 UUID）。`,
  ];

  if (input.sections.intro) {
    const profileHints = [
      'profile.theme',
      'profile.coreConflict',
      'profile.targetAudience',
      `profile.targetDurationMinutes=${input.scale.targetDurationMinutes}`,
      ...(input.scale.targetEpisodeCount !== undefined
        ? [`profile.targetEpisodeCount=${input.scale.targetEpisodeCount}`]
        : []),
    ].join('、');
    stages.push(
      `补齐作品简介与定位：调用 write_work（携带最新 expectedRevision）填写 fields（logline、synopsis、genre、tone）与 ${profileHints}。`,
    );
  }

  if (input.sections.worldBible) {
    stages.push(
      '建立世界观圣经：按 world.guide 规范通过 execute_creative_action(createWritingWorldEntry) 写齐 7 大 SETTING 板块（world-bible:time-place/society/order/mechanisms/pressure/tone/continuity，body 使用 bodyTemplate JSON，status="CANONICAL"），并建核心 RULE（rule:*）与 FACTION 阵营条目；角色/地点创建后用 addWritingWorldLink 关联。',
    );
  }

  if (input.sections.characters) {
    const behaviorSeed = input.sections.characterLooksAndBehaviors
      ? '同时在各角色 defaultStateId 的 metadata.characterBehaviors 中写入 HABIT_ACTION、MICRO_EXPRESSION 与必要 SIGNATURE_SEQUENCE（含 lookBinding）。'
      : '';
    stages.push(
      `建立角色完整档案与关系网：在 work.collectionId 中用 createCharacter 创建主配角，调用 updateCharacterState 补全默认状态（defaultStateId）7 模块 33 项人设（基础资料、外貌、基准服装、性格优缺点/恐惧/欲望/动机、语言/语速/口头禅/音色、动作习惯、背景故事）；用 createCharacterRelation 建关系网；用 addStoryCastMember/updateStoryCastMember 写入写作台 positioning 与 goal。${behaviorSeed}`,
    );
  }

  if (input.sections.locationsAndScenes) {
    stages.push(
      '建立地点库与场景文字资产：用 createLocation 创建全部核心空间地点（type、indoorOutdoor、description、architectureSummary、dimensions、visualTraits、baseEnvironment），并在数据库 › 作品集用 createWorkEntry(workId=storyId, libraryKey="SCENE") 写入场景卡（sceneDescription、lightingNote、promptDescription）；可选 createWorldMap+linkWorldMapToWork 建纯文字地图档案（不生图）及 addWritingWorldLink 关联世界观。',
    );
  }

  if (input.sections.propsAndCostumes) {
    stages.push(
      '建立道具库与服装库（纯文字）：在数据库 › 作品集调用 createWorkEntry(workId=storyId)，为关键线索/随身/环境道具建 PROP 条目（usageNotes、promptDescription、材质与出场说明），为标志性服装建 COSTUME 条目（parts、promptDescription）；严禁生图。',
    );
  }

  if (input.sections.cinematographyAndAudio) {
    stages.push(
      '建立视听与表演资产库（纯文字）：调用 createWorkEntry(workId=storyId) 补齐本作专用 SOUND（主题音效/环境声，usageNotes、promptDescription）、LIGHTING（核心布光方案与色温）、SHOT（标志性景别运镜）及特色 ACTION/EXPRESSION（triggers、promptDescription）；严禁生图或导入音视频文件。',
    );
  }

  if (input.sections.outline) {
    const locBind = input.sections.locationsAndScenes
      ? '并调用 bindSceneLocation 绑定对应 locationId'
      : '';
    stages.push(
      `构建分幕大纲、场次与节拍：依次调用 createAct → createSequence → createScene/updateScene 建全剧幕/集与场次（标准场次标题、location、timeOfDay、summary），用 setScenePurpose 写每场戏剧目的，用 createBeat/setBeatTitle 拆解场内节拍；用 addCharacterToScene 绑定出场人物${locBind ? `，${locBind}` : ''}。`,
    );
  }

  if (input.sections.timelinesAndArcs) {
    stages.push(
      '梳理故事事件时间线与角色成长履历：用 createWritingEvent 建立按时间排序的核心剧情事件，并通过 addWritingEventLink 关联对应 sceneId 与 characterId；为重要角色调用 createTimelineEvent 补齐背景/剧情转折节点。',
    );
  }

  if (input.sections.screenplay) {
    stages.push(input.localOllama
      ? '编写剧本正文：先从项目大纲确认幕、集和场次。调用 write_screenplay 时传 storyId 与 requirement，requirement 用自然语言指定一场的集场号、剧情重点和连续性要求。应用负责生成正文、自动绑定和保存。仅根据 saved 与 boundBlocks 确认可追溯的保存结果。'
      : '编写完整格式化剧本正文（MAIN）：按场次分批调用 write_screenplay（单次 ≤ 200 段，带对应 sceneId，续写前重读 documentId 与最新 expectedRevision），写入 SCENE_HEADING/ACTION/CHARACTER/DIALOGUE/PARENTHETICAL/TRANSITION，充分体现人物性格、口癖、微表情及道具/服装连续性。',
    );
  }

  if (input.sections.characterLooksAndBehaviors) {
    if (input.sections.screenplay) {
      stages.push(
        '【剧后闭环】补齐多套写实换装形象与行为映射：先重读 read_writing(projectId, storyId) 取得真实 scriptScenes（scriptId、headingBlockId），遵循 characterWardrobeGuide 用 createCharacterState 建出跨天/天候/场合/渐进旧污/湿身伤病等阶段造型（严禁生成四视图/图片），并用 updateCharacterState 精确写入 metadata.sceneLooks=[{scriptId,headingBlockId}]（保留 characterBehaviors、appearanceNotes 等已有键）；将不可逆体态变化以 FROM_TIMELINE 写入 defaultStateId。',
      );
    } else {
      stages.push(
        '补齐多套写实换装规划与行为绑定：遵循 characterWardrobeGuide 用 createCharacterState 为角色建好关键阶段造型（写全 profileFields 与 metadata.appearanceNotes，严禁生图），在 defaultStateId 维护 metadata.characterBehaviors，待剧本正文完成后再精确映射 sceneLooks。',
      );
    }
  }

  if (input.sections.timelinesAndArcs) {
    stages.push(
      '补全角色弧光节点：调用 createWritingArcPoint 将主角及关键配角的情绪/关系/立场转折与 eventId、sceneId、characterStateId 关联落地。',
    );
  }

  if (input.sections.notesAndPortfolioSync) {
    stages.push(
      '写入创作笔记并同步作品集结构：用 createWritingNote 记录全剧伏笔回收、连续性校验表与「待后续单独生成图片清单」；调用 portfolio.LOAD（必要时用 portfolio.MUTATE 仅对齐分场/角色结构，严禁创建生图/生视频任务）。',
    );
  }

  stages.push(
    '最终校验与交卷：再调用一次 read_writing 核对全部已保存模块数量，在汇报中按模块列出实际落盘结果，并附一份简洁的「待后续单独生成的图片清单」（海报、角色各造型四视图、核心场景图、关键道具图）方便后续手动生成。',
  );

  stages.forEach((item, index) => {
    lines.push(`${index + 1}. ${item}`);
  });

  lines.push(
    '',
    '开始前先用 1 段简短阶段清单回应并立刻调用工具；每完成一个阶段并确认保存成功简要汇报一次进度，不要在中途停止或向用户索要续写指令。',
  );

  return lines.join('\n');
}
