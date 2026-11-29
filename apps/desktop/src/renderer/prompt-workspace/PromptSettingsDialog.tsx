/**
 * 设置: the confirmed per-generation settings. 本次生成的 Token 策略 and 作品专注模式 are real (the token
 * mode of the configuration; the work whose facts the request reads). 智能分段 is a real generation control:
 * the Director skill splits long content by narrative rhythm (see prompt-engine/smart-segmentation.ts).
 * 画幅比例 shows the platform default;
 * the 15-second rule is the fixed rule of the design.
 */
import { AppSelect } from '../shell/AppSelect';
import { Dialog } from '../shell/Dialog';
import { useEffect, useState } from 'react';
import { resolvePromptOutputLanguages, type PromptOutputLanguage } from '@hairuibo/prompt-domain';
import { defaultMaxSegmentSecondsForModel, PLATFORMS } from './prompt-model';
import { usePrompt } from './PromptProvider';
import {
  EXISTING_SEGMENT_POLICIES,
  EXISTING_SEGMENT_POLICY_LABELS,
  PROMPT_SEGMENTATION_MODES,
  PROMPT_SEGMENTATION_MODE_LABELS,
  TOKEN_MODES,
  TOKEN_MODE_LABELS,
  readPromptSegmentationPrefs,
  subscribePromptSegmentationPrefs,
  writePromptSegmentationPrefs,
  type ExistingSegmentPolicy,
  type PromptSegmentationMode,
  type PromptSegmentationPrefs,
} from '../settings/settings-preferences';

export function PromptSettingsDialog({
  onClose,
}: {
  readonly onClose: () => void;
}): React.ReactElement {
  const { store, state, platform, switchPlatform, taskQueue } = usePrompt();
  const draft = state.draft;
  const config = draft?.configuration;
  const stories = state.sources?.stories ?? [];
  const platformStories = stories.filter(
    (story) => story.category == null || story.category === platform,
  );
  const storyId = draft?.selection.storyId ?? '';
  const currentStory = stories.find((story) => story.id === storyId);
  const storyMismatchesPlatform = Boolean(
    currentStory?.category && currentStory.category !== platform,
  );
  const effectiveStoryId = storyMismatchesPlatform ? '' : storyId;
  const focusOn = effectiveStoryId !== '';
  const platformWorkLabel = platform === 'MOVIE' ? '电影' : '短剧';
  const disabled = state.busy || taskQueue.state.running || state.project?.readOnly === true;
  const smart = draft?.controls.smartSegmentation === true;
  const autoImportPortfolio = draft?.controls.autoImportPortfolio !== false;
  const languages = resolvePromptOutputLanguages(config?.outputLanguages);
  const [unifiedLanguage, setUnifiedLanguage] = useState<PromptOutputLanguage>(languages.final);
  const [segPrefs, setSegPrefs] = useState<PromptSegmentationPrefs>(readPromptSegmentationPrefs);
  const modelCap = defaultMaxSegmentSecondsForModel(
    config?.targetModel ?? 'minimax_h3',
    state.models,
    config?.generationMode,
  );
  useEffect(() => subscribePromptSegmentationPrefs(setSegPrefs), []);
  const updateSegPrefs = (patch: Partial<PromptSegmentationPrefs>): void => {
    writePromptSegmentationPrefs(patch);
    setSegPrefs(readPromptSegmentationPrefs());
  };
  const languageOptions = [
    { value: 'zh', label: '中文' },
    { value: 'en', label: 'English' },
  ] as const;

  return (
    <Dialog
      title="设置"
      lead="仅包含已确认的设置项。"
      dataOdId="prompt-settings"
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-primary" onClick={onClose}>
          完成
        </button>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
        <section
          className="fsec"
          data-od-id="output-language-settings"
          aria-labelledby="output-language-title"
        >
          <h4 id="output-language-title">输出语言</h4>
          <p className="fsec-scope">
            仅对下一次生成生效：API 直接返回所选语言，不翻译或修改已有版本。
          </p>
          {(platform === 'MOVIE'
            ? ([
                ['final', '最终提示词'],
                ['dimensions', '八维公式'],
                ['emotion', '情绪弧线'],
              ] as const)
            : ([['final', '最终提示词']] as const)
          ).map(([key, label]) => (
            <div className="fsec-row" key={key}>
              <label htmlFor={`output-language-${key}`}>{label}</label>
              <AppSelect
                id={`output-language-${key}`}
                ariaLabel={`${label}输出语言`}
                style={{ width: 130 }}
                disabled={disabled || !draft}
                value={languages[key]}
                options={languageOptions}
                onChange={(nextValue) => {
                  const value = nextValue as PromptOutputLanguage;
                  store.configure({
                    outputLanguages:
                      platform === 'SHORT_DRAMA'
                        ? { final: value, dimensions: value, emotion: value }
                        : { ...languages, [key]: value },
                  });
                }}
              />
            </div>
          ))}
          {platform === 'MOVIE' && (
            <div className="fsec-row">
              <label htmlFor="output-language-unified">统一语言</label>
              <div className="row-flex" style={{ gap: 8 }}>
                <AppSelect
                  id="output-language-unified"
                  ariaLabel="统一输出语言"
                  style={{ width: 130 }}
                  disabled={disabled || !draft}
                  value={unifiedLanguage}
                  options={languageOptions}
                  onChange={(nextValue) =>
                    setUnifiedLanguage(nextValue as PromptOutputLanguage)
                  }
                />
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  disabled={disabled || !draft}
                  onClick={() =>
                    store.configure({
                      outputLanguages: {
                        final: unifiedLanguage,
                        dimensions: unifiedLanguage,
                        emotion: unifiedLanguage,
                      },
                    })
                  }
                >
                  一键同步
                </button>
              </div>
            </div>
          )}
        </section>
        <div className="rowline">
          <b>默认画幅比例</b>
          <span className="tag solid" data-od-id="prompt-default-aspect">
            {PLATFORMS[platform].ratio}
          </span>
        </div>
        <div className="rowline">
          <div>
            <b>智能分段</b>
            <div className="muted" style={{ fontSize: 12.5 }}>
              开启后由 AI 全自动规划段数与时长、创建时间线并生成提示词；关闭则须先完成本场分段再生成
            </div>
            {smart ? (
              <div
                className="muted"
                style={{ fontSize: 12.5 }}
                data-od-id="smart-segmentation-note"
              >
                {config?.professionalLevel === 'precision'
                  ? '当前是精准档位：分段由程序按容量固定，不按叙事节奏；其余档位由导演内核提议分段。'
                  : '由调用的 API 模型按内容决定总时长和分段：每个片段放在剧情节拍（Story Beat）的自然结束点，每段不超过 15 秒；简介里写明的时长（如“1 分钟”）会被采用，导演内核再按这个分段生成。'}
              </div>
            ) : (
              <div
                className="muted"
                style={{ fontSize: 12.5 }}
                data-od-id="smart-segmentation-off-note"
              >
                当前已关闭「智能分段」：剧本模式需先在作品集或提示词页完成本场分段，才能生成提示词。
              </div>
            )}
          </div>
          <label className="switch">
            <input
              type="checkbox"
              disabled={disabled || !draft}
              checked={smart}
              aria-label="智能分段"
              onChange={(event) => store.setControls({ smartSegmentation: event.target.checked })}
            />
            <i />
          </label>
        </div>
        <section
          className="fsec"
          data-od-id="script-segmentation-settings"
          aria-labelledby="script-seg-title"
        >
          <h4 id="script-seg-title">剧本自动分段与覆盖策略（与总设置同步）</h4>
          <p className="fsec-scope">
            选择剧本场次点击“生成提示词”后，直接按以下模式返回分段并自动创建作品集制作段。
          </p>
          <div className="fsec-row">
            <label htmlFor="prompt-seg-mode">自动分段模式</label>
            <AppSelect
              id="prompt-seg-mode"
              ariaLabel="自动分段模式"
              dataOdId="prompt-seg-mode"
              style={{ width: 196 }}
              maxMenuWidth={280}
              disabled={disabled}
              value={segPrefs.segmentationMode}
              options={PROMPT_SEGMENTATION_MODES.map((item) => ({
                value: item,
                label: PROMPT_SEGMENTATION_MODE_LABELS[item],
              }))}
              onChange={(value) => {
                const next = PROMPT_SEGMENTATION_MODES.find((item) => item === value) as
                  | PromptSegmentationMode
                  | undefined;
                if (next) updateSegPrefs({ segmentationMode: next });
              }}
            />
          </div>
          <div className="fsec-row">
            <label htmlFor="prompt-seg-cap-mode">单段时长上限</label>
            <div className="row-flex" style={{ gap: 8 }}>
              <AppSelect
                id="prompt-seg-cap-mode"
                ariaLabel="单段上限模式"
                style={{ width: 144 }}
                maxMenuWidth={220}
                disabled={disabled}
                value={segPrefs.maxSegmentSecondsMode}
                options={[
                  { value: 'model', label: `跟随模型（${modelCap}秒）` },
                  { value: 'custom', label: '自定义（5–30秒）' },
                ]}
                onChange={(value) =>
                  updateSegPrefs({
                    maxSegmentSecondsMode: value === 'custom' ? 'custom' : 'model',
                  })
                }
              />
              {segPrefs.maxSegmentSecondsMode === 'custom' && (
                <input
                  type="number"
                  className="input"
                  min={5}
                  max={30}
                  step={1}
                  style={{ width: 68 }}
                  aria-label="单段上限秒数"
                  disabled={disabled}
                  value={segPrefs.customMaxSegmentSeconds}
                  onChange={(event) => {
                    const num = Number(event.target.value);
                    if (Number.isFinite(num)) updateSegPrefs({ customMaxSegmentSeconds: num });
                  }}
                />
              )}
            </div>
          </div>
          <div className="fsec-row">
            <label htmlFor="prompt-seg-existing-policy">作品集已有分段时</label>
            <AppSelect
              id="prompt-seg-existing-policy"
              ariaLabel="已有分段处理策略"
              style={{ width: 204 }}
              maxMenuWidth={280}
              disabled={disabled}
              value={segPrefs.existingSegmentPolicy}
              options={EXISTING_SEGMENT_POLICIES.map((item) => ({
                value: item,
                label: EXISTING_SEGMENT_POLICY_LABELS[item],
              }))}
              onChange={(value) => {
                const next = EXISTING_SEGMENT_POLICIES.find((item) => item === value) as
                  | ExistingSegmentPolicy
                  | undefined;
                if (next) updateSegPrefs({ existingSegmentPolicy: next });
              }}
            />
          </div>
        </section>
        <div className="rowline">
          <div>
            <b>Prompt / Render 子分段 ≤ 15 秒</b>
            <div className="muted" style={{ fontSize: 12.5 }}>
              15 秒只约束后续 Skill / 导演内核生成的 Prompt / Render
              子分段（实际视频生成单元，由视频模型能力决定）；作品集时间线上的段是剧情区间，不受 15
              秒限制
            </div>
          </div>
          <span className="tag solid">固定规则</span>
        </div>
        <div className="rowline">
          <div>
            <b>本次生成的 Token 策略</b>
            <div className="muted" style={{ fontSize: 12.5 }}>
              仅影响这一次生成；默认值在总设置中修改
            </div>
          </div>
          <AppSelect
            ariaLabel="Token 策略"
            style={{ width: 130 }}
            disabled={disabled}
            value={config?.tokenMode ?? 'balanced'}
            options={TOKEN_MODES.map((mode) => ({
              value: mode,
              label: TOKEN_MODE_LABELS[mode],
            }))}
            onChange={(value) =>
              store.configure({
                tokenMode: value as NonNullable<typeof config>['tokenMode'],
              })
            }
          />
        </div>
        <section className="fsec" data-od-id="focus-mode-section" aria-labelledby="fm-t">
          <h4 id="fm-t">作品专注模式</h4>
          <div className="fsec-row">
            <label htmlFor="focus-platform">创作平台</label>
            <AppSelect
              id="focus-platform"
              ariaLabel="创作平台"
              dataOdId="focus-platform"
              style={{ width: 170 }}
              disabled={disabled || !draft}
              value={platform}
              options={[
                { value: 'MOVIE', label: PLATFORMS.MOVIE.label },
                { value: 'SHORT_DRAMA', label: PLATFORMS.SHORT_DRAMA.label },
              ]}
              onChange={(value) =>
                switchPlatform(value === 'SHORT_DRAMA' ? 'SHORT_DRAMA' : 'MOVIE')
              }
            />
          </div>
          <div className="fsec-row">
            <label htmlFor="focus-on">专注模式</label>
            <label className="switch">
              <input
                type="checkbox"
                id="focus-on"
                aria-label="专注模式"
                disabled={disabled || platformStories.length === 0}
                title={
                  platformStories.length === 0
                    ? `当前${PLATFORMS[platform].label}下还没有${platformWorkLabel}作品。`
                    : undefined
                }
                checked={focusOn}
                onChange={(event) =>
                  void store.chooseStory(event.target.checked ? (platformStories[0]?.id ?? '') : '')
                }
              />
              <i />
            </label>
          </div>
          <div className="fsec-row">
            <label htmlFor="focus-work">绑定作品</label>
            <AppSelect
              id="focus-work"
              ariaLabel="绑定作品"
              style={{ width: 170 }}
              maxMenuWidth={280}
              disabled={disabled || !focusOn}
              value={effectiveStoryId}
              options={[
                ...(!focusOn ? [{ value: '', label: '未开启' }] : []),
                ...platformStories.map((story) => ({
                  value: story.id,
                  label: story.label,
                })),
              ]}
              onChange={(value) => void store.chooseStory(value)}
            />
          </div>
          <div className="fsec-row">
            <label htmlFor="focus-auto-import">生成后实时一键导入作品集</label>
            <label className="switch">
              <input
                type="checkbox"
                id="focus-auto-import"
                data-od-id="focus-auto-import-portfolio"
                aria-label="生成后实时一键导入作品集"
                disabled={disabled || !focusOn}
                checked={focusOn && autoImportPortfolio}
                onChange={(event) =>
                  store.setControls({ autoImportPortfolio: event.target.checked })
                }
              />
              <i />
            </label>
          </div>
          <p className="fsec-scope" aria-live="polite">
            {focusOn
              ? autoImportPortfolio
                ? '生成时只读取这部作品的角色、场景和剧本；每批提示词返回后立即实时编译并导入作品集（来多少导入多少）。'
                : '生成时只读取这部作品的角色、场景和剧本；生成后暂不自动导入作品集，需手动保存。'
              : platformStories.length === 0
                ? `当前${PLATFORMS[platform].label}下暂无${platformWorkLabel}作品；可切换上方创作平台或在写作台新建。`
                : '未开启：生成时可以引用项目里所有作品的内容。'}
          </p>
        </section>
      </div>
    </Dialog>
  );
}
