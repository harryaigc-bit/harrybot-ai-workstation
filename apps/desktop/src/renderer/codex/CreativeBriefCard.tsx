import { useId, useState } from 'react';
import { writingTrackGuidance } from '../../shared/writing-track-guidance';
import { Icon } from '../shell/Icon';
import {
  AI_WRITING_GENRE_PRESETS,
  AI_WRITING_TONE_OPTIONS,
  scalePresetsForCategory,
} from '../writing-desk/ai-writing-prompt';

export type BriefCategory = 'AUTO' | 'MOVIE' | 'SHORT_DRAMA';

export type BriefDeliverableKey =
  | 'foundation'
  | 'script'
  | 'characters'
  | 'looksAndBehaviors'
  | 'worldAssets'
  | 'visualImages'
  | 'prompts';

export type BriefDeliverables = Readonly<Record<BriefDeliverableKey, boolean>>;

export interface CreativeBriefDraft {
  readonly workTitle: string;
  readonly category: BriefCategory;
  readonly genres: readonly string[];
  readonly tone: string;
  readonly scaleId: string;
  readonly deliverables: BriefDeliverables;
  readonly story: string;
  readonly world: string;
  readonly style: string;
  readonly reuse: string;
  readonly limits: string;
}

const MAX_PROMPT_LENGTH = 11_840;

const CATEGORY_OPTIONS: readonly { readonly id: BriefCategory; readonly label: string }[] = [
  { id: 'AUTO', label: '由助手判断' },
  { id: 'MOVIE', label: '电影台' },
  { id: 'SHORT_DRAMA', label: '抖音短剧台' },
];

const DELIVERABLE_ITEMS: readonly {
  readonly key: BriefDeliverableKey;
  readonly label: string;
  readonly hint: string;
}[] = [
  { key: 'foundation', label: '作品简介与世界观', hint: '梗概、定位、规则与势力' },
  { key: 'script', label: '大纲与分场剧本', hint: '分幕/分集结构与可拍正文' },
  { key: 'characters', label: '角色档案与关系网', hint: '人设卡片与人物关系图' },
  { key: 'looksAndBehaviors', label: '造型换装与特征行为', hint: '分场换装、习惯动作与微表情' },
  { key: 'worldAssets', label: '场景与道具资产卡', hint: '地点、场景、服装与道具库条目' },
  { key: 'visualImages', label: '视觉出图与声纹', hint: '角色四视图、声纹与场景/道具图' },
  { key: 'prompts', label: '分场分段与提示词', hint: '切分制作段并准备生视频提示词' },
];

const DEFAULT_DELIVERABLES: BriefDeliverables = {
  foundation: true,
  script: true,
  characters: true,
  looksAndBehaviors: true,
  worldAssets: true,
  visualImages: true,
  prompts: false,
};

const TEXT_ONLY_DELIVERABLES: BriefDeliverables = {
  foundation: true,
  script: true,
  characters: true,
  looksAndBehaviors: true,
  worldAssets: true,
  visualImages: false,
  prompts: false,
};

const CORE_DELIVERABLES: BriefDeliverables = {
  foundation: true,
  script: true,
  characters: true,
  looksAndBehaviors: false,
  worldAssets: false,
  visualImages: false,
  prompts: false,
};

const EXTRA_FIELDS = [
  {
    key: 'world',
    label: '人物、场景、道具',
    guide: '写下已经想好的角色、地点或关键物件，助手会在剧本中梳理它们的关系。',
    example: '例如，姐弟俩、旧邮局、一封没寄出的信。',
  },
  {
    key: 'style',
    label: '风格与篇幅',
    guide: '补充受众、画面质感、单集/总时长或节奏要求，将与上方快捷预设合并生效。',
    example: '例如，适合女性向观众，强钩子慢悬疑，每集结尾留反转。',
  },
  {
    key: 'reuse',
    label: '通用角色库复用',
    guide: '填角色库里的名字，或请助手先列出候选供你挑选。',
    example: '例如，复用角色「林舟」，保留现有人设和造型。',
  },
  {
    key: 'limits',
    label: '其他要求',
    guide: '写下必留情节、参考素材，或你希望避开的内容。',
    example: '例如，保留原结尾，夜景参考我上传的街巷照片。',
  },
] as const;

type ExtraFieldKey = (typeof EXTRA_FIELDS)[number]['key'];

export function inferBriefCategory(initialBrief: string): BriefCategory {
  if (/短剧|竖屏|抖音/u.test(initialBrief)) return 'SHORT_DRAMA';
  if (/电影|长片|微电影|院线/u.test(initialBrief)) return 'MOVIE';
  return 'AUTO';
}

export function buildCreativeBriefPrompt(draft: CreativeBriefDraft): string {
  const blocks: string[] = [];

  if (draft.workTitle.trim()) {
    blocks.push(`【作品名称】\n${draft.workTitle.trim()}`);
  }

  if (draft.category === 'MOVIE' || draft.category === 'SHORT_DRAMA') {
    const label = draft.category === 'MOVIE' ? '电影台（MOVIE）' : '抖音短剧台（SHORT_DRAMA）';
    const trackGuide = writingTrackGuidance(draft.category);
    blocks.push(
      trackGuide ? `【创作平台】${label}\n${trackGuide}` : `【创作平台】${label}`,
    );
  }

  if (draft.genres.length > 0 || draft.tone.trim()) {
    const parts: string[] = [];
    if (draft.genres.length > 0) parts.push(`题材：${draft.genres.join('、')}`);
    if (draft.tone.trim()) parts.push(`基调：${draft.tone.trim()}`);
    blocks.push(`【题材与基调】\n${parts.join(' ｜ ')}`);
  }

  if (draft.category !== 'AUTO' && draft.scaleId) {
    const scale = scalePresetsForCategory(draft.category).find(
      (item) => item.id === draft.scaleId,
    );
    if (scale) {
      blocks.push(`【目标篇幅】\n${scale.label}（${scale.summary}）`);
    }
  }

  const chosenItems = DELIVERABLE_ITEMS.filter((item) => draft.deliverables[item.key]);
  if (chosenItems.length > 0) {
    const omittedImages = !draft.deliverables.visualImages;
    const summaryLines = chosenItems.map((item) => `- ${item.label}（${item.hint}）`);
    if (omittedImages) {
      summaryLines.push('- 注意：本轮仅完成文字与结构化档案落盘，暂不生成图片。');
    }
    blocks.push(`【需交付内容】\n${summaryLines.join('\n')}`);
  }

  const textEntries: readonly [string, string][] = [
    ['想创作什么', draft.story],
    ['人物、场景、道具', draft.world],
    ['风格与篇幅', draft.style],
    ['通用角色库复用', draft.reuse],
    ['其他要求', draft.limits],
  ];
  for (const [label, raw] of textEntries) {
    const clean = raw.trim();
    if (clean) blocks.push(`【${label}】\n${clean}`);
  }

  const preambleParts = ['以我填写的内容为优先要求。先拆解并保存作品简介、大纲、剧本、人物设定和世界观'];
  if (draft.deliverables.visualImages) {
    preambleParts.push('，再完善角色、场景图及道具图');
  } else {
    preambleParts.push('（本轮仅完成文字与结构化档案落盘，暂不生成图片）');
  }
  if (draft.deliverables.prompts) {
    preambleParts.push('。剧本完成后继续推进分段与提示词，到新场制作提示词前先确认分段方式。');
  } else {
    preambleParts.push('。到新场需要制作提示词时，请先确认分段方式。');
  }

  return `${preambleParts.join('')}\n\n${blocks.join('\n\n')}`;
}

function sameDeliverables(a: BriefDeliverables, b: BriefDeliverables): boolean {
  return DELIVERABLE_ITEMS.every(({ key }) => a[key] === b[key]);
}

/**
 * In-panel / in-drawer 创作需求 sub-view (replaces the modal Dialog so it never interleaves with the
 * assistant container's z-index layer).
 */
export function CreativeBriefCard({
  initialBrief,
  onClose,
  onStart,
  canSend,
}: {
  readonly initialBrief: string;
  readonly onClose: () => void;
  readonly onStart: (brief: string) => void;
  readonly canSend: boolean;
}) {
  const formId = useId();
  const [workTitle, setWorkTitle] = useState('');
  const [category, setCategory] = useState<BriefCategory>(() => inferBriefCategory(initialBrief));
  const [genres, setGenres] = useState<string[]>([]);
  const [tone, setTone] = useState('');
  const [scaleId, setScaleId] = useState('');
  const [deliverables, setDeliverables] = useState<BriefDeliverables>(DEFAULT_DELIVERABLES);
  const [textFields, setTextFields] = useState<{
    story: string;
    world: string;
    style: string;
    reuse: string;
    limits: string;
  }>({
    story: initialBrief,
    world: '',
    style: '',
    reuse: '',
    limits: '',
  });

  const hasSubstantiveInput =
    workTitle.trim().length > 0 ||
    genres.length > 0 ||
    tone.trim().length > 0 ||
    (category !== 'AUTO' && scaleId !== '') ||
    Object.values(textFields).some((v) => v.trim().length > 0);

  const selectedDeliverableCount = DELIVERABLE_ITEMS.filter(
    (item) => deliverables[item.key],
  ).length;
  const fullPrompt = hasSubstantiveInput
    ? buildCreativeBriefPrompt({
        workTitle,
        category,
        genres,
        tone,
        scaleId,
        deliverables,
        ...textFields,
      })
    : '';
  const overLimit = fullPrompt.length > MAX_PROMPT_LENGTH;
  const canSubmit = hasSubstantiveInput && selectedDeliverableCount > 0 && !overLimit;

  const scaleOptions = category === 'AUTO' ? [] : scalePresetsForCategory(category);
  const storyGuideId = `${formId}-story-guide`;

  const toggleGenre = (item: string): void => {
    setGenres((cur) => (cur.includes(item) ? cur.filter((g) => g !== item) : [...cur, item]));
  };

  const resetForm = (): void => {
    setWorkTitle('');
    setCategory('AUTO');
    setGenres([]);
    setTone('');
    setScaleId('');
    setDeliverables(DEFAULT_DELIVERABLES);
    setTextFields({ story: '', world: '', style: '', reuse: '', limits: '' });
  };

  return (
    <div
      className="hrb-brief-view"
      data-od-id="assistant-creative-brief"
      role="region"
      aria-label="创作需求"
    >
      <div className="hrb-brief-head">
        <button
          type="button"
          className="hrb-brief-back"
          data-od-id="assistant-brief-back"
          onClick={onClose}
        >
          ← 返回对话
        </button>
        <div className="hrb-brief-title-wrap">
          <div className="hrb-brief-title">
            <span className="hrb-brief-icon" aria-hidden="true">
              <Icon name="prompt" size={18} />
            </span>
            <h2>创作需求</h2>
          </div>
          <p>写下故事念头、选好创作台与交付范围，助手会按工作站规范一次拆解落盘。</p>
          <small>支持只填关键信息，其余由助手按所选平台（电影台 / 抖音短剧台）自动补齐。</small>
        </div>
      </div>

      <form
        id={formId}
        className="hrb-creative-brief"
        onSubmit={(event) => {
          event.preventDefault();
          if (!canSubmit) return;
          onStart(fullPrompt);
        }}
      >
        {overLimit && (
          <p className="hrb-brief-warn" role="status">
            需求总字数（含规范约束）已超过 11,840 字，请精简描述后再提交。
          </p>
        )}

        <div className="hrb-brief-block is-open">
          <div className="hrb-brief-title-field">
            <label htmlFor={`${formId}-work-title`}>作品名称（可选）</label>
            <input
              id={`${formId}-work-title`}
              type="text"
              className="hrb-brief-input"
              maxLength={120}
              value={workTitle}
              placeholder="暂定剧名，留空则由助手拟定"
              onChange={(event) => setWorkTitle(event.target.value)}
            />
          </div>

          <label className="hrb-brief-label">
            <span>
              想创作什么
              {textFields.story.trim().length > 0 && <em className="hrb-brief-filled">已填</em>}
            </span>
            <small id={storyGuideId} className="hrb-brief-guide">
              可以说说故事围绕谁、发生了什么，也可以粘贴需要改编的梗概。
            </small>
            <textarea
              rows={3}
              aria-label="想创作什么"
              aria-describedby={storyGuideId}
              value={textFields.story}
              maxLength={9_000}
              placeholder="例如，一名夜班保安发现失踪多年的住户回来了。"
              onChange={(event) =>
                setTextFields((current) => ({ ...current, story: event.target.value }))
              }
            />
          </label>
        </div>

        <section className="hrb-brief-preset-card" aria-label="平台与风格预设">
          <div className="hrb-brief-subblock">
            <span className="hrb-brief-subhead">创作平台</span>
            <div className="hrb-brief-seg" role="group" aria-label="创作平台">
              {CATEGORY_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={category === opt.id}
                  onClick={() => {
                    if (category === opt.id) return;
                    setCategory(opt.id);
                    setScaleId('');
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="hrb-brief-subblock">
            <span className="hrb-brief-subhead">题材（可多选）</span>
            <div className="hrb-brief-chips" role="group" aria-label="题材预设">
              {AI_WRITING_GENRE_PRESETS.map((item) => {
                const active = genres.includes(item);
                return (
                  <button
                    key={item}
                    type="button"
                    className={`hrb-brief-chip${active ? ' is-active' : ''}`}
                    aria-pressed={active}
                    onClick={() => toggleGenre(item)}
                  >
                    {item}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="hrb-brief-subblock">
            <span className="hrb-brief-subhead">叙事基调</span>
            <div className="hrb-brief-chips" role="group" aria-label="叙事基调">
              {AI_WRITING_TONE_OPTIONS.map((item) => {
                const active = tone === item;
                return (
                  <button
                    key={item}
                    type="button"
                    className={`hrb-brief-chip${active ? ' is-active' : ''}`}
                    aria-pressed={active}
                    onClick={() => setTone((cur) => (cur === item ? '' : item))}
                  >
                    {item}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="hrb-brief-subblock">
            <span className="hrb-brief-subhead">目标篇幅</span>
            {scaleOptions.length === 0 ? (
              <p className="hrb-brief-hint">选择「电影台」或「抖音短剧台」后可快选时长 / 集数。</p>
            ) : (
              <div className="hrb-brief-chips" role="group" aria-label="目标篇幅">
                {scaleOptions.map((item) => {
                  const active = scaleId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`hrb-brief-chip${active ? ' is-active' : ''}`}
                      aria-pressed={active}
                      title={item.summary}
                      onClick={() => setScaleId((cur) => (cur === item.id ? '' : item.id))}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        <details className="hrb-brief-fold" data-od-id="assistant-brief-deliverables">
          <summary>
            <span className="hrb-brief-field-guide">
              <span>交付范围（按需勾选本轮产出）</span>
              <small className="hrb-brief-guide">
                可一键切换「全流程含出图」或「仅文字与剧本」，控制助手执行边界。
              </small>
            </span>
            <em className="hrb-brief-filled">
              已选 {selectedDeliverableCount}/{DELIVERABLE_ITEMS.length}
            </em>
          </summary>
          <div className="hrb-brief-quick-modes" role="group" aria-label="交付快捷模板">
            <button
              type="button"
              className={`hrb-brief-chip${sameDeliverables(deliverables, DEFAULT_DELIVERABLES) ? ' is-active' : ''}`}
              onClick={() => setDeliverables(DEFAULT_DELIVERABLES)}
            >
              全流程（含出图）
            </button>
            <button
              type="button"
              className={`hrb-brief-chip${sameDeliverables(deliverables, TEXT_ONLY_DELIVERABLES) ? ' is-active' : ''}`}
              onClick={() => setDeliverables(TEXT_ONLY_DELIVERABLES)}
            >
              仅文字与剧本
            </button>
            <button
              type="button"
              className={`hrb-brief-chip${sameDeliverables(deliverables, CORE_DELIVERABLES) ? ' is-active' : ''}`}
              onClick={() => setDeliverables(CORE_DELIVERABLES)}
            >
              核心策划
            </button>
          </div>
          <div className="hrb-brief-deliverables">
            {DELIVERABLE_ITEMS.map((item) => (
              <label key={item.key} className="hrb-brief-deliverable">
                <input
                  type="checkbox"
                  checked={deliverables[item.key]}
                  onChange={(event) =>
                    setDeliverables((cur) => ({ ...cur, [item.key]: event.target.checked }))
                  }
                />
                <span>
                  <b>{item.label}</b>
                  <small>{item.hint}</small>
                </span>
              </label>
            ))}
          </div>
        </details>

        {EXTRA_FIELDS.map(({ key, label, guide, example }) => {
          const val = textFields[key];
          const filled = val.trim().length > 0;
          const guideId = `${formId}-${key}-guide`;
          return (
            <details key={key} className="hrb-brief-fold" open={filled || undefined}>
              <summary>
                <span className="hrb-brief-field-guide">
                  <span>{label}</span>
                  <small id={guideId} className="hrb-brief-guide">
                    {guide}
                  </small>
                </span>
                {filled && <em className="hrb-brief-filled">已填</em>}
              </summary>
              <textarea
                rows={2}
                aria-label={label}
                aria-describedby={guideId}
                value={val}
                maxLength={1_200}
                placeholder={example}
                onChange={(event) =>
                  setTextFields((current) => ({
                    ...current,
                    [key as ExtraFieldKey]: event.target.value,
                  }))
                }
              />
            </details>
          );
        })}
      </form>

      <div className="hrb-brief-foot">
        <div className="hrb-brief-foot-meta">
          <span>
            {hasSubstantiveInput ? `${fullPrompt.length} / 11,840 字` : '请至少填写故事想法或选择风格预设'}
          </span>
          {hasSubstantiveInput && (
            <button type="button" className="hrb-brief-clear" onClick={resetForm}>
              清空
            </button>
          )}
        </div>
        <button
          type="submit"
          form={formId}
          className="hrb-brief-btn is-primary"
          disabled={!canSubmit}
        >
          {canSend ? '提交创作需求' : '填入对话'}
        </button>
      </div>
    </div>
  );
}
