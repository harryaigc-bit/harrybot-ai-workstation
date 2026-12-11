import type {
  ScriptBlockDto,
  ScriptBlockTypeDto,
  StoryProfileDto,
  WorkDto,
  WorldEntryDto,
} from '@hairuibo/ipc-contracts';
import type { Story } from '@hairuibo/shared-types';
import type { CodexMessage } from '../../../shared/codex';
import { humanizeTechnicalText, summarizeAutoComposedPrompt } from '../../codex/assistant-message-format';
import type { Outline } from '../outline/outline-model';
export type CreativePackMode = 'screenplay' | 'full_pack';
export interface CreativePackExportOptions {
  readonly mode: CreativePackMode;
  readonly includeIntro: boolean;
  readonly includeWorld: boolean;
  readonly includeCharacters: boolean;
  readonly includeOutline: boolean;
  readonly includeScript: boolean;
  readonly includeConversation: boolean;
  readonly customTask: string;
  readonly maxScriptChars?: number;
}
export interface CreativePackSnapshot {
  readonly work: WorkDto;
  readonly story: Story;
  readonly profile: StoryProfileDto;
  readonly worldEntries: readonly WorldEntryDto[];
  readonly characters: readonly {
    readonly name: string;
    readonly roleLabel: string | null;
    readonly positioning: string | null;
    readonly goal: string | null;
  }[];
  readonly outline: Outline;
  readonly scriptBlocks: readonly ScriptBlockDto[];
  readonly conversationMessages?: readonly CodexMessage[];
}
export interface OutlineSceneRef {
  readonly id: string;
  readonly sceneNumber: number;
  readonly unitTitle: string;
  readonly title: string;
  readonly location: string | null;
  readonly timeOfDay: string | null;
}
export interface CreativePackWorkInput {
  readonly logline?: string;
  readonly synopsis?: string;
  readonly genre?: string;
  readonly tone?: string;
  readonly theme?: string;
  readonly coreConflict?: string;
  readonly targetAudience?: string;
  readonly targetDurationMinutes?: number;
  readonly targetEpisodeCount?: number;
}
export interface CreativePackWorldInput {
  readonly kind: 'SETTING' | 'RULE' | 'FACTION';
  readonly title: string;
  readonly subtype?: string;
  readonly body: string;
}
export interface CreativePackCharacterInput {
  readonly name: string;
  readonly aliases?: string;
  readonly roleLabel?: string;
  readonly positioning?: string;
  readonly goal?: string;
}
export interface CreativePackOutlineSceneInput {
  readonly title: string;
  readonly location?: string;
  readonly timeOfDay?: string;
  readonly summary?: string;
  readonly purpose?: string;
  readonly beats?: readonly { readonly beatType?: string; readonly content: string }[];
}
export interface CreativePackOutlineActInput {
  readonly title: string;
  readonly summary?: string;
  readonly scenes: readonly CreativePackOutlineSceneInput[];
}
export interface CreativePackData {
  readonly format: 'hairuibo-creative-pack';
  readonly version: number;
  readonly work?: CreativePackWorkInput;
  readonly world?: readonly CreativePackWorldInput[];
  readonly characters?: readonly CreativePackCharacterInput[];
  readonly outline?: readonly CreativePackOutlineActInput[];
  readonly screenplay?: readonly {
    readonly type: ScriptBlockTypeDto;
    readonly text: string;
    readonly sceneId?: string | null;
  }[];
  readonly screenplayText?: string;
}
export interface ParsedScreenplayBlock {
  readonly type: ScriptBlockTypeDto;
  readonly text: string;
  readonly sceneId: string | null;
  readonly matchedSceneLabel: string | null;
}
export type ParsedCreativeImport =
  | {
      readonly kind: 'screenplay';
      readonly sourceFormat: 'screenplay-text' | 'hairuibo-json';
      readonly blocks: readonly ParsedScreenplayBlock[];
      readonly sceneCount: number;
      readonly matchedSceneCount: number;
      readonly warnings: readonly string[];
    }
  | {
      readonly kind: 'full_pack';
      readonly pack: CreativePackData;
      readonly screenplayBlocks: readonly ParsedScreenplayBlock[];
      readonly sceneCount: number;
      readonly matchedSceneCount: number;
      readonly warnings: readonly string[];
    };
export function collectOutlineSceneRefs(outline: Outline): OutlineSceneRef[] {
  const refs: OutlineSceneRef[] = [];
  let counter = 0;
  for (const unit of outline.units) {
    for (const item of unit.scenes) {
      counter += 1;
      refs.push({
        id: item.scene.id,
        sceneNumber: counter,
        unitTitle: unit.act.title ?? '',
        title: item.scene.title ?? '',
        location: item.scene.location,
        timeOfDay: item.scene.timeOfDay,
      });
    }
  }
  return refs;
}
const formatBlockLine = (block: ScriptBlockDto): string => {
  if (block.type === 'SCENE_HEADING') return `\n### ${block.text.trim()}`;
  if (block.type === 'CHARACTER') return block.text.trim();
  if (block.type === 'PARENTHETICAL') {
    const t = block.text.trim();
    return t.startsWith('(') || t.startsWith('（') ? t : `（${t}）`;
  }
  if (block.type === 'TRANSITION') return `切至：${block.text.trim().replace(/^切至[：:]\s*/u, '')}`;
  return block.text.trim();
};
export function buildCreativePackMarkdown(
  snapshot: CreativePackSnapshot,
  options: CreativePackExportOptions,
): string {
  const { work, story, profile, worldEntries, characters, outline, scriptBlocks, conversationMessages } =
    snapshot;
  const categoryLabel =
    work.category === 'SHORT_DRAMA' ? '抖音短剧台' : work.category === 'MOVIE' ? '电影台' : '未定类别';
  const sections: string[] = [
    `# 哈睿波特 AI 工作站 · 网页版 Gemini 创作协作包`,
    '',
    `- **作品名称**：《${work.title}》`,
    `- **创作平台**：${categoryLabel}`,
  ];
  if (options.includeIntro) {
    sections.push('', '## 一、作品简介与定位');
    if (story.genre) sections.push(`- **类型/题材**：${story.genre}`);
    if (story.tone) sections.push(`- **基调**：${story.tone}`);
    if (profile.theme) sections.push(`- **主题**：${profile.theme}`);
    if (profile.coreConflict) sections.push(`- **核心冲突**：${profile.coreConflict}`);
    if (profile.targetAudience) sections.push(`- **目标受众**：${profile.targetAudience}`);
    if (profile.targetDurationMinutes || profile.targetEpisodeCount) {
      sections.push(
        `- **篇幅规划**：${profile.targetEpisodeCount ?? '-'} 部/集 · 约 ${profile.targetDurationMinutes ?? '-'} 分钟`,
      );
    }
    if (story.logline) sections.push(`- **一句话梗概**：${story.logline}`);
    if (story.synopsis) sections.push('', story.synopsis.trim());
  }
  if (options.includeWorld && worldEntries.length > 0) {
    sections.push('', '## 二、世界观设定与规则阵营');
    const kindLabels: Record<string, string> = {
      SETTING: '背景设定',
      RULE: '世界法则',
      FACTION: '阵营组织',
      TERM: '专有名词',
      TIMELINE: '时间线事件',
    };
    for (const entry of worldEntries) {
      const label = kindLabels[entry.kind] ?? entry.kind;
      sections.push(`### [${label}] ${entry.title}${entry.subtype ? `（${entry.subtype}）` : ''}`);
      if (entry.body) sections.push(entry.body.trim());
    }
  }
  if (options.includeCharacters && characters.length > 0) {
    sections.push('', '## 三、主要角色档案');
    for (const char of characters) {
      const details = [
        char.roleLabel ? `标签：${char.roleLabel}` : '',
        char.positioning ? `定位：${char.positioning}` : '',
        char.goal ? `目标：${char.goal}` : '',
      ]
        .filter(Boolean)
        .join(' ｜ ');
      sections.push(`- **${char.name}**${details ? `：${details}` : ''}`);
    }
  }
  if (options.includeOutline && outline.units.length > 0) {
    sections.push('', '## 四、分幕分场大纲');
    let sceneNo = 0;
    for (const [unitIdx, unit] of outline.units.entries()) {
      sections.push(
        `### 第${unitIdx + 1}幕/单元：${unit.act.title || `未命名单元 ${unitIdx + 1}`}`,
      );
      if (unit.act.summary) sections.push(`> ${unit.act.summary.trim()}`);
      for (const item of unit.scenes) {
        sceneNo += 1;
        const meta = [item.scene.location, item.scene.timeOfDay].filter(Boolean).join(' · ');
        const cast = item.cast.map((c) => c.name).join('、');
        sections.push(
          `- **第${sceneNo}场**《${item.scene.title || '未命名场次'}》${meta ? `（${meta}）` : ''}${cast ? `｜出场：${cast}` : ''}`,
        );
        if (item.scene.summary) sections.push(`  摘要：${item.scene.summary.trim()}`);
      }
    }
  }
  if (options.includeScript && scriptBlocks.length > 0) {
    const maxChars = options.maxScriptChars ?? 16_000;
    const rawText = scriptBlocks
      .slice()
      .sort((a, b) => a.index - b.index)
      .map(formatBlockLine)
      .filter(Boolean)
      .join('\n');
    const excerpt =
      rawText.length > maxChars
        ? `（篇幅较长，已截取最近 ${maxChars} 字供衔接续写）\n\n` + rawText.slice(-maxChars)
        : rawText;
    sections.push('', '## 五、已有剧本正文', excerpt);
  }
  if (options.includeConversation && conversationMessages && conversationMessages.length > 0) {
    const msgs = conversationMessages
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .slice(-10);
    if (msgs.length > 0) {
      sections.push('', '## 六、最近对话需求与纠偏记录');
      for (const msg of msgs) {
        if (msg.role === 'user') {
          const composed = summarizeAutoComposedPrompt(msg.text);
          sections.push(`- **用户**：${(composed ? composed.summary : msg.text).trim()}`);
        } else {
          const cleaned = humanizeTechnicalText(msg.text).clean;
          sections.push(`- **助手结论**：${cleaned.slice(0, 600)}${cleaned.length > 600 ? '…' : ''}`);
        }
      }
    }
  }
  sections.push(
    '',
    '---',
    '## 本次创作任务',
    options.customTask.trim() || '请基于以上设定继续创作，保持人物性格、世界观规则和已有时间线严格一致。',
    '',
    '## 【重要】回传格式要求（请严格遵守，便于一键导入工作站）',
  );
  if (options.mode === 'screenplay') {
    sections.push(
      '请把最终写好的可拍剧本正文完整放在一个 ```screenplay 代码块内，每行一条要素，严格使用如下中文剧本格式：',
      '```screenplay',
      '第1场 内 地点名称 - 夜',
      '动作描写直接另起一行撰写，写清空间调度、表情、光线与声效。',
      '角色名（表演提示）：台词内容写在这里。',
      '角色名：下一句无括号提示的对白。',
      '切至：',
      '```',
      '- 场次编号（如 `第1场`）尽量与上方大纲一致；',
      '- 对白统一使用 `角色名：台词` 或 `角色名（神态/动作）：台词`，不要用 `- ` 项目符号列表写对白；',
      '- 不要省略中间动作描写，保证直接可拍。',
    );
  } else {
    sections.push(
      '请将全部结构化创作成果放入单个 ```json 代码块中（不要拆成多个 JSON 块，字段可按需要裁剪）：',
      '```json',
      JSON.stringify(
        {
          format: 'hairuibo-creative-pack',
          version: 1,
          work: {
            logline: '一句话梗概（可选）',
            synopsis: '完整简介（可选）',
            genre: '题材',
            tone: '基调',
            theme: '主题',
            coreConflict: '核心冲突',
          },
          world: [
            { kind: 'SETTING', title: '地域/设定名', subtype: '分类', body: '详细说明' },
            { kind: 'RULE', title: '法则名', body: '规则条款' },
            { kind: 'FACTION', title: '势力名', body: '目标与结构' },
          ],
          characters: [
            { name: '角色名', roleLabel: '身份标签', positioning: '故事定位', goal: '核心目标' },
          ],
          outline: [
            {
              title: '第一幕：幕标题',
              summary: '本幕概要',
              scenes: [
                {
                  title: '场次标题',
                  location: '地点',
                  timeOfDay: '日/夜',
                  summary: '剧情摘要',
                  purpose: '场景目的',
                  beats: [{ beatType: 'ACTION', content: '关键节拍' }],
                },
              ],
            },
          ],
          screenplayText: '第1场 内 地点 - 夜\n动作描写。\n角色名：台词内容。',
        },
        null,
        2,
      ),
      '```',
    );
  }
  return sections.join('\n');
}
const CN_DIGITS: Readonly<Record<string, number>> = {
  零: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};
function parseChineseNumeral(raw: string): number | null {
  if (/^\d+$/u.test(raw)) return Number(raw);
  const direct = CN_DIGITS[raw];
  if (direct !== undefined) return direct;
  const UNITS: Record<string, number> = { 十: 10, 百: 100, 千: 1000, 万: 10000 };
  if (/^[零一二三四五六七八九十百千万]+$/u.test(raw)) {
    let total = 0;
    let current = 0;
    let section = 0;
    for (const ch of raw) {
      if (ch in CN_DIGITS) {
        current = CN_DIGITS[ch]!;
      } else if (ch === '万') {
        section = (section + current) * 10000;
        total += section;
        section = 0;
        current = 0;
      } else if (ch in UNITS) {
        const mult = UNITS[ch]!;
        section += (current === 0 && ch === '十' && section === 0 ? 1 : current) * mult;
        current = 0;
      }
    }
    const result = total + section + current;
    return result > 0 ? result : null;
  }
  return null;
}
const CLEAN_LINE = (raw: string): string => {
  let line = raw.trim();
  line = line.replace(/^#{1,4}\s+/u, '').trim();
  if (/^\*\*[^*]+\*\*$/u.test(line)) {
    line = line.slice(2, -2).trim();
  }
  return line;
};
const SCENE_HEADING_RE =
  /^(?:第[零一二三四五六七八九十百千万\d]+[场集节幕](?:[\s：:·\-—]|$)|(?:场景|分场)\s*[零一二三四五六七八九十百千万\d]+|(?:INT\.|EXT\.|INT\.\/EXT\.|I\/E\.)\s+|(?:内景|外景|内外景|内|外)(?:[\s·•/：:\-—]))/iu;
export function isChineseScreenplayHeading(line: string): boolean {
  return SCENE_HEADING_RE.test(line);
}
const TRANSITION_RE =
  /^(?:切至|淡入|淡出|化入|化出|叠化|黑屏|闪回|闪前|FADE\s+IN|FADE\s+OUT|CUT\s+TO|DISSOLVE\s+TO)(?:[：:：\s].*)?$/iu;
const METADATA_SPEAKER_RE =
  /^(?:地点|时间|场景|人物|出场|出场人物|人物表|道具|服装|造型|背景|概要|梗概|摘要|目的|场景目的|剧情|节拍|备注|音效|画面|字幕|镜号|景别|时长|预计时长|预计视频时长|本场时长|本场预计时长|目标时长|视频时长|说明|提示|注)$/u;
const PSEUDO_SPEAKER_PREFIX_RE =
  /^(?:镜头|画面|切至|特写|全景|近景|中景|远景|大远景|中近景|航拍|跟拍|推镜头|拉镜头|摇镜头|画外|字幕|音效|音乐|配乐|背景|闪回|闪前|与此同时|此时|片刻后|紧接着|随后|注意|提示|动作|场景|时间|地点)/u;
const NON_SPEAKER_SHORT_PHRASE_RE =
  /(?:^(?:众人(?:沉默|静默)?|片刻|良久|此时|随后|次日|翌日|当晚|清晨|黄昏|午夜|室外|室内|走廊|大厅|房间|街道|雨夜|沉默|无人|静默|画面|镜头|字幕|音效|音乐|黑屏|淡入|淡出|闪回|剧终|完结|未完待续)$|[之后前后内外中上下来去]$)/u;
const INLINE_DIALOGUE_WITH_PAREN_RE =
  /^([^\s：:（()）【】〖〗[\]{}]{1,14}?)\s*[（(]([^）)\n]{1,40})[）)]\s*[：:]\s*(.+)$/u;
const INLINE_DIALOGUE_RE = /^([^\s：:（()）【】〖〗[\]{}]{1,14}?)\s*[：:]\s*(.+)$/u;
const PAREN_LINE_RE = /^[（(]([^）)\n]+)[）)]$/u;
const NOTE_LINE_RE =
  /^(?:【备注】|注[：:]|\[\[.*\]\]$|(?:预计(?:视频)?时长|本场(?:预计)?时长|目标时长|视频时长)\s*[：:])/u;
function matchOutlineScene(
  headingText: string,
  outlineScenes: readonly OutlineSceneRef[],
): OutlineSceneRef | null {
  if (outlineScenes.length === 0) return null;
  const numMatch = /^(?:第|场景|分场)\s*([零一二三四五六七八九十百千万\d]+)\s*[场集]?/u.exec(headingText);
  if (numMatch?.[1]) {
    const num = parseChineseNumeral(numMatch[1]);
    if (num !== null) {
      const byNum = outlineScenes.find((s) => s.sceneNumber === num);
      if (byNum) return byNum;
    }
  }
  const normalized = headingText.toLowerCase();
  const byTitle = outlineScenes.find(
    (s) => s.title.trim().length > 0 && normalized.includes(s.title.trim().toLowerCase()),
  );
  if (byTitle) return byTitle;
  const byLocation = outlineScenes.find(
    (s) => s.location && s.location.trim().length >= 2 && normalized.includes(s.location.trim().toLowerCase()),
  );
  return byLocation ?? null;
}
function extractFencedCode(raw: string, preferredLangs: readonly string[]): string | null {
  const fenceRe = /```([^\s`\r\n]*)[ \t]*\r?\n([\s\S]*?)```/gu;
  const matches = [...raw.matchAll(fenceRe)];
  if (matches.length === 0) return null;
  for (const lang of preferredLangs) {
    const hit = matches.find((m) => (m[1] ?? '').trim().toLowerCase() === lang);
    if (hit?.[2]?.trim()) return hit[2].trim();
  }
  return matches.find((m) => !preferredLangs.includes('json') || (m[1] ?? '').trim() !== 'markdown')?.[2]?.trim() ?? null;
}
export function parseChineseScreenplay(
  raw: string,
  outlineScenes: readonly OutlineSceneRef[] = [],
  knownCharacterNames: readonly string[] = [],
): Extract<ParsedCreativeImport, { kind: 'screenplay' }> {
  const normalizeSpeakerKey = (name: string): string =>
    name.normalize('NFKC').replace(/^\*\*|\*\*$/gu, '').trim().toLowerCase();
  const knownSpeakerSet = new Set(
    knownCharacterNames.map(normalizeSpeakerKey).filter((s) => s.length > 0),
  );
  const isKnownSpeaker = (speaker: string): boolean =>
    knownSpeakerSet.has(normalizeSpeakerKey(speaker));
  const looksLikeActionClause = (speaker: string): boolean =>
    !isKnownSpeaker(speaker) &&
    (speaker.length > 8 ||
      (speaker.length > 4 && /[在将把被向朝从往看走跑拿推拉说笑哭喊叫停坐站转进出来去]/u.test(speaker)));

  const fenced = extractFencedCode(raw, ['screenplay', 'fountain', 'text', 'txt']);
  const source = fenced ?? raw;
  const rawLines = source.replace(/\r\n?/g, '\n').split('\n');
  const warnings: string[] = [];
  let startIndex = 0;
  if (!fenced) {
    const firstHeadingIdx = rawLines.findIndex(
      (line, idx) => idx < 25 && SCENE_HEADING_RE.test(CLEAN_LINE(line)),
    );
    if (firstHeadingIdx > 0) startIndex = firstHeadingIdx;
  }
  const blocks: ParsedScreenplayBlock[] = [];
  let currentSceneId: string | null = null;
  let currentSceneLabel: string | null = null;
  let sceneCount = 0;
  const matchedSceneIds = new Set<string>();
  let expectDialogue = false;
  for (let i = startIndex; i < rawLines.length; i += 1) {
    const line = CLEAN_LINE(rawLines[i] ?? '');
    if (!line || line === '```' || /^[-=*]{3,}$/u.test(line)) {
      expectDialogue = false;
      continue;
    }
    if (SCENE_HEADING_RE.test(line)) {
      expectDialogue = false;
      const matched = matchOutlineScene(line, outlineScenes);
      currentSceneId = matched?.id ?? null;
      currentSceneLabel = matched ? `第${matched.sceneNumber}场 ${matched.title}`.trim() : null;
      if (matched) matchedSceneIds.add(matched.id);
      sceneCount += 1;
      blocks.push({
        type: 'SCENE_HEADING',
        text: line,
        sceneId: currentSceneId,
        matchedSceneLabel: currentSceneLabel,
      });
      continue;
    }
    if (TRANSITION_RE.test(line)) {
      expectDialogue = false;
      blocks.push({
        type: 'TRANSITION',
        text: line,
        sceneId: currentSceneId,
        matchedSceneLabel: currentSceneLabel,
      });
      continue;
    }
    if (NOTE_LINE_RE.test(line)) {
      expectDialogue = false;
      blocks.push({
        type: 'NOTE',
        text: line.replace(/^(?:【备注】|注[：:])\s*/u, ''),
        sceneId: currentSceneId,
        matchedSceneLabel: currentSceneLabel,
      });
      continue;
    }
    if (/^[【〖](?:VO|OS|字幕)/iu.test(line)) {
      expectDialogue = false;
      blocks.push({
        type: 'ACTION',
        text: line,
        sceneId: currentSceneId,
        matchedSceneLabel: currentSceneLabel,
      });
      continue;
    }
    const withParen = INLINE_DIALOGUE_WITH_PAREN_RE.exec(line);
    if (withParen) {
      const speaker = (withParen[1] ?? '').replace(/^\*\*|\*\*$/gu, '').trim();
      const paren = (withParen[2] ?? '').trim();
      const dialogue = (withParen[3] ?? '').trim();
      if (speaker && dialogue && !METADATA_SPEAKER_RE.test(speaker) && !PSEUDO_SPEAKER_PREFIX_RE.test(speaker) && !looksLikeActionClause(speaker)) {
        blocks.push(
          { type: 'CHARACTER', text: speaker, sceneId: currentSceneId, matchedSceneLabel: currentSceneLabel },
          {
            type: 'PARENTHETICAL',
            text: `（${paren}）`,
            sceneId: currentSceneId,
            matchedSceneLabel: currentSceneLabel,
          },
          { type: 'DIALOGUE', text: dialogue, sceneId: currentSceneId, matchedSceneLabel: currentSceneLabel },
        );
        expectDialogue = false;
        continue;
      }
    }
    const inline = INLINE_DIALOGUE_RE.exec(line);
    if (inline) {
      const speaker = (inline[1] ?? '').replace(/^\*\*|\*\*$/gu, '').trim();
      const dialogue = (inline[2] ?? '').trim();
      if (
        speaker &&
        dialogue &&
        !METADATA_SPEAKER_RE.test(speaker) &&
        !PSEUDO_SPEAKER_PREFIX_RE.test(speaker) &&
        !looksLikeActionClause(speaker) &&
        !/[，。！？；、]/u.test(speaker) &&
        !/^https?$/i.test(speaker)
      ) {
        blocks.push(
          { type: 'CHARACTER', text: speaker, sceneId: currentSceneId, matchedSceneLabel: currentSceneLabel },
          { type: 'DIALOGUE', text: dialogue, sceneId: currentSceneId, matchedSceneLabel: currentSceneLabel },
        );
        expectDialogue = false;
        continue;
      }
    }
    if (PAREN_LINE_RE.test(line) && expectDialogue) {
      blocks.push({
        type: 'PARENTHETICAL',
        text: line,
        sceneId: currentSceneId,
        matchedSceneLabel: currentSceneLabel,
      });
      continue;
    }
    if (!expectDialogue && line.length <= 12 && !/[，。！？；：、,.!?:()（）[\]【】]/u.test(line)) {
      const nextRaw = CLEAN_LINE(rawLines[i + 1] ?? '');
      const validTwoLineSpeaker =
        Boolean(nextRaw) &&
        !SCENE_HEADING_RE.test(nextRaw) &&
        !TRANSITION_RE.test(nextRaw) &&
        !NOTE_LINE_RE.test(nextRaw) &&
        !METADATA_SPEAKER_RE.test(line) &&
        !PSEUDO_SPEAKER_PREFIX_RE.test(line) &&
        !NON_SPEAKER_SHORT_PHRASE_RE.test(line) &&
        (PAREN_LINE_RE.test(nextRaw) || blocks.at(-1)?.type !== 'CHARACTER') &&
        (PAREN_LINE_RE.test(nextRaw) ||
          /^[A-Z0-9 _-]+$/u.test(line) ||
          isKnownSpeaker(line) ||
          (/^[\p{Script=Han}]{2,4}$/u.test(line) &&
            !INLINE_DIALOGUE_RE.test(nextRaw) &&
            !INLINE_DIALOGUE_WITH_PAREN_RE.test(nextRaw)));
      if (validTwoLineSpeaker) {
        blocks.push({
          type: 'CHARACTER',
          text: line,
          sceneId: currentSceneId,
          matchedSceneLabel: currentSceneLabel,
        });
        expectDialogue = true;
        continue;
      }
    }
    if (expectDialogue) {
      blocks.push({
        type: 'DIALOGUE',
        text: line,
        sceneId: currentSceneId,
        matchedSceneLabel: currentSceneLabel,
      });
      expectDialogue = false;
      continue;
    }
    blocks.push({
      type: 'ACTION',
      text: line,
      sceneId: currentSceneId,
      matchedSceneLabel: currentSceneLabel,
    });
  }
  if (blocks.length === 0) {
    warnings.push('未能从内容中识别出有效的剧本段落。');
  } else if (sceneCount === 0) {
    warnings.push('未检测到明确的场次标题（如「第1场 内 地点 - 夜」），内容已按动作/对白解析。');
  } else if (outlineScenes.length > 0 && matchedSceneIds.size === 0) {
    warnings.push('未自动匹配到大纲场次，可在导入后手动切换或补充场次标题。');
  }
  return {
    kind: 'screenplay',
    sourceFormat: 'screenplay-text',
    blocks,
    sceneCount,
    matchedSceneCount: matchedSceneIds.size,
    warnings,
  };
}
function tryParseJsonObject(raw: string): Record<string, unknown> | null {
  const fencedJson = extractFencedCode(raw, ['json', 'hrb-creative-pack']);
  const candidate = (fencedJson ?? raw).trim();
  if (!candidate.startsWith('{')) return null;
  try {
    const parsed: unknown = JSON.parse(candidate);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    /* Try extracting outer braces if surrounded by prose. */
  }
  const firstBrace = raw.indexOf('{');
  const lastBrace = raw.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    try {
      const parsed: unknown = JSON.parse(raw.slice(firstBrace, lastBrace + 1));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }
  return null;
}
export function parseCreativeImport(
  raw: string,
  outlineScenes: readonly OutlineSceneRef[] = [],
  knownCharacterNames: readonly string[] = [],
): ParsedCreativeImport {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      kind: 'screenplay',
      sourceFormat: 'screenplay-text',
      blocks: [],
      sceneCount: 0,
      matchedSceneCount: 0,
      warnings: ['请先粘贴或选择要导入的内容。'],
    };
  }
  const obj = tryParseJsonObject(trimmed);
  if (obj) {
    if (obj['format'] === 'hairuibo-screenplay-json' && Array.isArray(obj['blocks'])) {
      const validIds = new Set(outlineScenes.map((s) => s.id));
      let activeSceneId: string | null = null;
      let activeLabel: string | null = null;
      let sceneCount = 0;
      const matchedIds = new Set<string>();
      const blocks: ParsedScreenplayBlock[] = [];
      for (const item of obj['blocks']) {
        if (!item || typeof item !== 'object') continue;
        const row = item as Record<string, unknown>;
        const text = typeof row['text'] === 'string' ? row['text'] : '';
        const type = (typeof row['type'] === 'string' ? row['type'] : 'ACTION') as ScriptBlockTypeDto;
        if (type === 'SCENE_HEADING') {
          sceneCount += 1;
          const explicit =
            typeof row['sceneId'] === 'string' && validIds.has(row['sceneId'])
              ? outlineScenes.find((s) => s.id === row['sceneId']) ?? null
              : null;
          const matched = explicit ?? matchOutlineScene(text, outlineScenes);
          activeSceneId = matched?.id ?? null;
          activeLabel = matched ? `第${matched.sceneNumber}场 ${matched.title}`.trim() : null;
          if (matched) matchedIds.add(matched.id);
        }
        blocks.push({
          type,
          text,
          sceneId: activeSceneId,
          matchedSceneLabel: activeLabel,
        });
      }
      return {
        kind: 'screenplay',
        sourceFormat: 'hairuibo-json',
        blocks,
        sceneCount,
        matchedSceneCount: matchedIds.size,
        warnings: blocks.length === 0 ? ['JSON 中未包含有效剧本段落。'] : [],
      };
    }
    if (
      obj['format'] === 'hairuibo-creative-pack' ||
      'work' in obj ||
      'world' in obj ||
      'characters' in obj ||
      'outline' in obj ||
      'screenplay' in obj ||
      'screenplayText' in obj
    ) {
      const pack = obj as unknown as CreativePackData;
      let screenplayBlocks: ParsedScreenplayBlock[] = [];
      let sceneCount = 0;
      let matchedSceneCount = 0;
      const warnings: string[] = [];
      if (typeof pack.screenplayText === 'string' && pack.screenplayText.trim()) {
        const mergedKnownNames = [
          ...knownCharacterNames,
          ...(Array.isArray(pack.characters)
            ? (pack.characters as readonly unknown[])
                .flatMap((entry) => {
                  if (typeof entry !== 'object' || entry === null) return [];
                  const { name, aliases } = entry as Partial<CreativePackCharacterInput>;
                  return [
                    typeof name === 'string' ? name.trim() : '',
                    ...(typeof aliases === 'string'
                      ? aliases.split(/[,，、;；|｜/／\n]+/u).map((alias) => alias.trim())
                      : []),
                  ];
                })
                .filter(Boolean)
            : []),
        ];
        const parsedScript = parseChineseScreenplay(
          pack.screenplayText,
          outlineScenes,
          mergedKnownNames,
        );
        screenplayBlocks = [...parsedScript.blocks];
        sceneCount = parsedScript.sceneCount;
        matchedSceneCount = parsedScript.matchedSceneCount;
      } else if (Array.isArray(pack.screenplay)) {
        const validIds = new Set(outlineScenes.map((s) => s.id));
        let activeSceneId: string | null = null;
        let activeLabel: string | null = null;
        const matchedIds = new Set<string>();
        screenplayBlocks = pack.screenplay
          .filter((b) => b && typeof b.text === 'string')
          .map((b) => {
            if (b.type === 'SCENE_HEADING') {
              sceneCount += 1;
              const matched =
                (b.sceneId && validIds.has(b.sceneId)
                  ? outlineScenes.find((s) => s.id === b.sceneId)
                  : null) ?? matchOutlineScene(b.text, outlineScenes);
              activeSceneId = matched?.id ?? null;
              activeLabel = matched ? `第${matched.sceneNumber}场 ${matched.title}`.trim() : null;
              if (matched) matchedIds.add(matched.id);
            }
            return {
              type: b.type ?? 'ACTION',
              text: b.text,
              sceneId: activeSceneId,
              matchedSceneLabel: activeLabel,
            };
          });
        matchedSceneCount = matchedIds.size;
      }
      return {
        kind: 'full_pack',
        pack,
        screenplayBlocks,
        sceneCount,
        matchedSceneCount,
        warnings,
      };
    }
  }
  return parseChineseScreenplay(trimmed, outlineScenes, knownCharacterNames);
}
export function toHairuiboScreenplayJson(
  blocks: readonly {
    readonly type: string;
    readonly text: string;
    readonly sceneId?: string | null;
    readonly attrsJson?: string | null;
    readonly marksJson?: string | null;
    readonly metadataJson?: string | null;
  }[],
): string {
  return JSON.stringify({
    format: 'hairuibo-screenplay-json',
    version: 1,
    blocks: blocks.map((block, index) => ({
      index,
      type: block.type,
      text: block.text,
      sceneId: block.sceneId ?? null,
      ...(block.attrsJson ? { attrsJson: block.attrsJson } : {}),
      ...(block.marksJson ? { marksJson: block.marksJson } : {}),
      ...(block.metadataJson ? { metadataJson: block.metadataJson } : {}),
    })),
  });
}
export function describeOutlineSummary(
  story: Story,
  profile: StoryProfileDto,
  worldEntries: readonly WorldEntryDto[],
  characters: readonly { readonly name?: string }[],
  outline: Outline,
  scriptBlocks: readonly ScriptBlockDto[],
): string {
  const parts: string[] = [];
  if (story.synopsis?.trim() || profile.theme?.trim()) parts.push('简介');
  if (worldEntries.length > 0) parts.push(`世界观 ${worldEntries.length} 条`);
  if (characters.length > 0) parts.push(`角色 ${characters.length} 名`);
  const sceneTotal = outline.units.reduce((sum, u) => sum + u.scenes.length, 0);
  if (sceneTotal > 0) parts.push(`${outline.units.length} 幕 ${sceneTotal} 场`);
  if (scriptBlocks.length > 0) parts.push(`正文 ${scriptBlocks.length} 段`);
  return parts.join(' · ') || '空作品';
}
