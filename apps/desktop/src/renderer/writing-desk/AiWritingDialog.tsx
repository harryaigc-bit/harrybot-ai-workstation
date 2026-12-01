import { useEffect, useState } from 'react';
import type { WorkCategoryDto, WorkDto } from '@hairuibo/ipc-contracts';
import type { CodexView } from '../../shared/codex';
import { AppSelect } from '../shell/AppSelect';
import { Dialog } from '../shell/Dialog';
import { useFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import {
  AI_WRITING_GENRE_PRESETS,
  AI_WRITING_SECTION_GROUPS,
  AI_WRITING_TONE_OPTIONS,
  CORE_ONLY_AI_WRITING_SECTIONS,
  DEFAULT_AI_WRITING_SECTIONS,
  EMPTY_AI_WRITING_SECTIONS,
  buildAiWritingPrompt,
  scalePresetsForCategory,
  type AiWritingProvider,
  type AiWritingSections,
} from './ai-writing-prompt';

export interface AiWritingDialogProps {
  readonly projectId: string;
  readonly createWork: (title: string, category?: WorkCategoryDto) => Promise<WorkDto>;
  readonly onClose: () => void;
}

interface ProviderSnapshot {
  readonly installed: boolean;
  readonly status: CodexView['status'];
  readonly account: string | null;
}

const DEFAULT_SNAPSHOT: ProviderSnapshot = {
  installed: false,
  status: 'disconnected',
  account: null,
};

function statusLabel(snapshot: ProviderSnapshot): string {
  if (!snapshot.installed) return '未配置';
  if (snapshot.status === 'running' || snapshot.status === 'stopping') return '执行中（当前有任务）';
  if (snapshot.status === 'ready') return snapshot.account ? `已连接 · ${snapshot.account}` : '已连接就绪';
  if (snapshot.status === 'connecting') return '连接中…';
  return '待连接（发送时自动连接）';
}

function readPreferredProvider(): AiWritingProvider | null {
  try {
    const saved = localStorage.getItem('hairuibo.assistant.provider');
    return saved === 'gemini' || saved === 'codex' || saved === 'ollama' ? saved : null;
  } catch {
    return null;
  }
}

function pickInitialProvider(codex: ProviderSnapshot, gemini: ProviderSnapshot): AiWritingProvider {
  const saved = readPreferredProvider();
  if (saved === 'ollama' && window.hairuiboOllama) return 'ollama';
  const codexIdle = codex.installed && codex.status !== 'running' && codex.status !== 'stopping';
  const geminiIdle =
    gemini.installed && gemini.status !== 'running' && gemini.status !== 'stopping';

  if (saved === 'codex' && codexIdle) return 'codex';
  if (saved === 'gemini' && geminiIdle) return 'gemini';
  if (codexIdle) return 'codex';
  if (geminiIdle) return 'gemini';
  if (saved === 'gemini' && gemini.installed) return 'gemini';
  if (codex.installed) return 'codex';
  if (gemini.installed) return 'gemini';
  return window.hairuiboOllama ? 'ollama' : 'codex';
}

export function AiWritingDialog({
  projectId,
  createWork,
  onClose,
}: AiWritingDialogProps): React.ReactElement {
  const { toast } = useFeedback();
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<WorkCategoryDto>('SHORT_DRAMA');
  const [premise, setPremise] = useState('');
  const [genre, setGenre] = useState('悬疑推理');
  const [tone, setTone] = useState(AI_WRITING_TONE_OPTIONS[0] ?? '写实克制');
  const [scaleId, setScaleId] = useState('ep_12');
  const [extraNotes, setExtraNotes] = useState('');
  const [sections, setSections] = useState<AiWritingSections>(DEFAULT_AI_WRITING_SECTIONS);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [codexSnap, setCodexSnap] = useState<ProviderSnapshot>(() => ({
    ...DEFAULT_SNAPSHOT,
    installed: Boolean(window.hairuiboCodex),
  }));
  const [geminiSnap, setGeminiSnap] = useState<ProviderSnapshot>(() => ({
    ...DEFAULT_SNAPSHOT,
    installed: Boolean(window.hairuiboGemini),
  }));
  const [provider, setProvider] = useState<AiWritingProvider>(() =>
    pickInitialProvider(
      { ...DEFAULT_SNAPSHOT, installed: Boolean(window.hairuiboCodex) },
      { ...DEFAULT_SNAPSHOT, installed: Boolean(window.hairuiboGemini) },
    ),
  );
  const [userPickedProvider, setUserPickedProvider] = useState(false);

  useEffect(() => {
    let alive = true;
    const codexApi = window.hairuiboCodex;
    const geminiApi = window.hairuiboGemini;
    void Promise.all([
      codexApi
        ? codexApi.read().catch(() => null)
        : Promise.resolve(null),
      geminiApi
        ? geminiApi.read().catch(() => null)
        : Promise.resolve(null),
    ]).then(([cView, gView]) => {
      if (!alive) return;
      const nextCodex: ProviderSnapshot = {
        installed: Boolean(codexApi),
        status: cView?.status ?? 'disconnected',
        account: cView?.account ?? null,
      };
      const nextGemini: ProviderSnapshot = {
        installed: Boolean(geminiApi),
        status: gView?.status ?? 'disconnected',
        account: gView?.account ?? null,
      };
      setCodexSnap(nextCodex);
      setGeminiSnap(nextGemini);
      if (!userPickedProvider) {
        setProvider(pickInitialProvider(nextCodex, nextGemini));
      }
    });
    return () => {
      alive = false;
    };
  }, [userPickedProvider]);

  const [ollamaSnap, setOllamaSnap] = useState<ProviderSnapshot>({
    ...DEFAULT_SNAPSHOT, installed: Boolean(window.hairuiboOllama),
  });

  const scaleOptions = scalePresetsForCategory(category);
  const selectedScale = scaleOptions.find((item) => item.id === scaleId) ?? scaleOptions[0]!;

  const handleCategoryChange = (nextCategory: WorkCategoryDto): void => {
    if (nextCategory === category) return;
    setCategory(nextCategory);
    const nextPresets = scalePresetsForCategory(nextCategory);
    setScaleId(nextCategory === 'MOVIE' ? (nextPresets[1]?.id ?? nextPresets[0]!.id) : (nextPresets[1]?.id ?? nextPresets[0]!.id));
  };

  const selectedSnap = provider === 'ollama' ? ollamaSnap
    : provider === 'gemini' ? geminiSnap : codexSnap;
  const selectedBusy = selectedSnap.status === 'running' || selectedSnap.status === 'stopping';
  const anyInstalled = codexSnap.installed || geminiSnap.installed || ollamaSnap.installed;
  const checkedCount = Object.values(sections).filter(Boolean).length;
  const totalCount = AI_WRITING_SECTION_GROUPS.reduce((sum, group) => sum + group.items.length, 0);
  const allSelected = checkedCount === totalCount;
  const isCoreOnly = Object.entries(CORE_ONLY_AI_WRITING_SECTIONS).every(
    ([key, value]) => sections[key as keyof AiWritingSections] === value,
  );
  const hasAnySection = checkedCount > 0;

  const handleSubmit = async (autoSend: boolean): Promise<void> => {
    const cleanTitle = title.trim();
    const cleanPremise = premise.trim();
    if (!cleanTitle) {
      setError('请填写新作品名称。');
      return;
    }
    if (!cleanPremise) {
      setError('请先填写创作方向或核心故事创意，再交给 AI 生成。');
      return;
    }
    if (!hasAnySection) {
      setError('请至少勾选一项需要 AI 补齐的内容。');
      return;
    }
    if (!selectedSnap.installed) {
      setError('当前选择的 AI 助手尚未配置。');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      if (provider === 'ollama') {
        const api = window.hairuiboOllama;
        const active = await api?.read();
        const view = active?.status === 'ready' && active.projectId === projectId
          ? active
          : await api?.connect(projectId);
        if (view?.status !== 'ready') {
          setError(view?.error ?? '请启动 Ollama，并导入支持工具调用的本机模型。');
          return;
        }
        setOllamaSnap({ installed: true, status: 'ready', account: view.model });
      }
      const created = await createWork(cleanTitle, category);
      const text = buildAiWritingPrompt({
        projectId,
        storyId: created.storyId,
        title: created.title,
        category,
        premise: cleanPremise,
        genre,
        tone,
        scale: selectedScale,
        extraNotes,
        sections,
        localOllama: provider === 'ollama',
      });
      const effectiveAutoSend = autoSend && !selectedBusy;
      window.dispatchEvent(
        new CustomEvent('hairuibo:assistant:compose', {
          detail: {
            projectId,
            text,
            provider,
            autoSend: effectiveAutoSend,
          },
        }),
      );
      const aiLabel = provider === 'ollama' ? 'Ollama 本机助手'
        : provider === 'gemini' ? '反重力 CLI' : 'Codex 助手';
      if (effectiveAutoSend) {
        toast(`已创建《${created.title}》，已交由 ${aiLabel} 开始补齐全部内容`);
      } else if (autoSend && selectedBusy) {
        toast(`已创建《${created.title}》，因 ${aiLabel} 正在执行任务，已将指令填入输入框`);
      } else {
        toast(`已创建《${created.title}》，写作指令已填入 ${aiLabel} 输入框`);
      }
      onClose();
    } catch (failure: unknown) {
      setError(describeIpcError(failure));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      title="AI 一键创作新剧本"
      lead="确定创作方向与交付 AI 后，将从 0 创建新作品并按序补齐剧本与全部纯文字/结构化资产（所有图片均留待后续单独生成）。"
      wide
      busy={submitting}
      boxClass="ai-writing-dialog"
      dataOdId="ai-writing-dialog"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" disabled={submitting} onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            data-od-id="ai-writing-prefill"
            disabled={submitting || !anyInstalled}
            onClick={() => void handleSubmit(false)}
          >
            创建并先填入输入框
          </button>
          <button
            type="button"
            className="btn btn-primary"
            data-od-id="ai-writing-submit"
            disabled={submitting || !selectedSnap.installed}
            onClick={() => void handleSubmit(true)}
          >
            {submitting
              ? '创建中…'
              : selectedBusy
                ? '创建并填入等待队列'
                : '一键创建并交给 AI 生成'}
          </button>
        </>
      }
    >
      <div className="ai-writing-form">
        <div className="ai-writing-row-2">
          <div className="field">
            <label htmlFor="ai-writing-title">作品名称</label>
            <input
              id="ai-writing-title"
              className="input"
              maxLength={200}
              placeholder="例如：寒潮夜未央"
              disabled={submitting}
              value={title}
              onChange={(event) => {
                setTitle(event.target.value);
                setError(null);
              }}
            />
          </div>
          <div className="field">
            <span className="lbl">作品类型（自动绑定作品集与角色库）</span>
            <div className="seg ai-writing-cat-seg" role="group" aria-label="作品类型">
              <button
                type="button"
                className={category === 'MOVIE' ? 'on' : undefined}
                aria-pressed={category === 'MOVIE'}
                data-od-id="ai-cat-movie"
                disabled={submitting}
                onClick={() => handleCategoryChange('MOVIE')}
              >
                电影
              </button>
              <button
                type="button"
                className={category === 'SHORT_DRAMA' ? 'on' : undefined}
                aria-pressed={category === 'SHORT_DRAMA'}
                data-od-id="ai-cat-short-drama"
                disabled={submitting}
                onClick={() => handleCategoryChange('SHORT_DRAMA')}
              >
                短剧
              </button>
            </div>
          </div>
        </div>

        <div className="field">
          <label htmlFor="ai-writing-premise">故事方向与核心创意</label>
          <textarea
            id="ai-writing-premise"
            className="textarea ai-writing-premise"
            rows={3}
            maxLength={3000}
            placeholder="描述主角处境、核心冲突、关键反转与你想表达的主题走向…"
            disabled={submitting}
            value={premise}
            onChange={(event) => {
              setPremise(event.target.value);
              setError(null);
            }}
          />
        </div>

        <div className="ai-writing-row-2">
          <div className="field">
            <label htmlFor="ai-writing-genre">题材风格</label>
            <input
              id="ai-writing-genre"
              className="input"
              placeholder="悬疑推理 / 科幻近未来…"
              disabled={submitting}
              value={genre}
              onChange={(event) => setGenre(event.target.value)}
            />
            <div className="ai-writing-chips" aria-label="常见题材快选">
              {AI_WRITING_GENRE_PRESETS.map((item) => (
                <button
                  key={item}
                  type="button"
                  className={`ai-writing-chip${genre === item ? ' is-active' : ''}`}
                  disabled={submitting}
                  onClick={() => setGenre(item)}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>

          <div className="ai-writing-col-stack">
            <div className="field">
              <label htmlFor="ai-writing-tone">叙事基调</label>
              <AppSelect
                id="ai-writing-tone"
                ariaLabel="叙事基调"
                value={tone}
                disabled={submitting}
                options={AI_WRITING_TONE_OPTIONS.map((item) => ({ value: item, label: item }))}
                onChange={setTone}
              />
            </div>
            <div className="field">
              <label htmlFor="ai-writing-scale">目标规模</label>
              <AppSelect
                id="ai-writing-scale"
                ariaLabel="目标规模"
                value={selectedScale.id}
                disabled={submitting}
                maxMenuWidth={320}
                options={scaleOptions.map((item) => ({
                  value: item.id,
                  label: item.label,
                  hint: item.summary,
                }))}
                onChange={setScaleId}
              />
            </div>
          </div>
        </div>

        <div className="field">
          <div className="ai-writing-scope-head">
            <span className="lbl" data-od-id="ai-scope-count">
              需要 AI 从 0 补齐的作品内容与资产（已选 {checkedCount}/{totalCount}）
            </span>
            <div className="ai-writing-scope-actions">
              <button
                type="button"
                className={`ai-writing-scope-quick${allSelected ? ' is-active' : ''}`}
                aria-pressed={allSelected}
                data-od-id="ai-scope-all"
                disabled={submitting}
                onClick={() => {
                  setSections(allSelected ? EMPTY_AI_WRITING_SECTIONS : DEFAULT_AI_WRITING_SECTIONS);
                  setError(null);
                }}
              >
                {allSelected ? '取消全选' : '全选全部资产'}
              </button>
              <button
                type="button"
                className={`ai-writing-scope-quick${isCoreOnly ? ' is-active' : ''}`}
                aria-pressed={isCoreOnly}
                data-od-id="ai-scope-core"
                disabled={submitting}
                onClick={() => {
                  setSections(CORE_ONLY_AI_WRITING_SECTIONS);
                  setError(null);
                }}
              >
                仅核心剧本
              </button>
            </div>
          </div>
          <div className="ai-writing-scope-groups">
            {AI_WRITING_SECTION_GROUPS.map((group) => (
              <div key={group.id} className="ai-writing-scope-group">
                <div className="ai-writing-scope-group-title">{group.title}</div>
                <div className="ai-writing-scope-grid">
                  {group.items.map((item) => (
                    <label key={item.key} className="ai-writing-scope-item" title={item.hint}>
                      <input
                        type="checkbox"
                        data-od-id={`ai-scope-${item.key}`}
                        checked={sections[item.key]}
                        disabled={submitting}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setSections((prev) => ({
                            ...prev,
                            [item.key]: checked,
                          }));
                          setError(null);
                        }}
                      />
                      <span>{item.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="ai-writing-no-image-note" data-od-id="ai-writing-no-image-note">
            纯文字与结构化资产模式：AI 不会生成任何图片（海报、角色四视图、场景图与道具图均留待后续单独生成），仅写入完整设定、场次映射与 Prompt 描述。
          </div>
        </div>

        <div className="field">
          <label htmlFor="ai-writing-notes">补充要求（可选）</label>
          <textarea
            id="ai-writing-notes"
            className="textarea ai-writing-notes"
            rows={2}
            maxLength={2000}
            placeholder="例如：主角数量、时代背景、语言气质、第一集必须留强悬念钩子…"
            disabled={submitting}
            value={extraNotes}
            onChange={(event) => setExtraNotes(event.target.value)}
          />
        </div>

        <div className="field">
          <span className="lbl">交付执行的配置 AI</span>
          <div className="ai-writing-provider-grid" role="radiogroup" aria-label="选择执行 AI">
            {(
              [
                {
                  id: 'codex' as const,
                  badge: 'C',
                  title: 'Codex 助手',
                  snap: codexSnap,
                  desc: '擅长严谨按工具链路分批写剧本并校验保存结果',
                },
                {
                  id: 'gemini' as const,
                  badge: 'A',
                  title: '反重力 CLI (Antigravity)',
                  snap: geminiSnap,
                  desc: '擅长高并发长剧本构思、人物塑造与多阶段自动落地',
                },
                {
                  id: 'ollama' as const,
                  badge: 'O',
                  title: 'Ollama 本机',
                  snap: ollamaSnap,
                  desc: '使用已安装的本机模型创作并保存到项目',
                },
              ] as const
            ).map((card) => {
              const selected = provider === card.id;
              const cardBusy = card.snap.status === 'running' || card.snap.status === 'stopping';
              return (
                <button
                  key={card.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  data-od-id={`ai-provider-${card.id}`}
                  className={`ai-writing-provider-card${selected ? ' is-selected' : ''}${
                    !card.snap.installed ? ' is-unavailable' : ''
                  }`}
                  disabled={submitting || !card.snap.installed}
                  onClick={() => {
                    setUserPickedProvider(true);
                    setProvider(card.id);
                  }}
                >
                  <div className="ai-writing-provider-top">
                    <span className="ai-writing-provider-mark">{card.badge}</span>
                    <span className="ai-writing-provider-name">{card.title}</span>
                    <span
                      className={`ai-writing-status-pill${
                        cardBusy
                          ? ' is-busy'
                          : card.snap.installed && card.snap.status === 'ready'
                            ? ' is-ready'
                            : ''
                      }`}
                    >
                      {statusLabel(card.snap)}
                    </span>
                  </div>
                  <div className="ai-writing-provider-desc">{card.desc}</div>
                </button>
              );
            })}
          </div>
          {selectedBusy && (
            <div className="ai-writing-busy-note" role="status">
              提示：所选 AI 当前正在执行其他任务；提交后会先创建新作品并把完整指令填入输入框，避免打断当前正在进行的任务。
            </div>
          )}
        </div>

        {error && (
          <div className="ai-writing-error" role="alert">
            {error}
          </div>
        )}
      </div>
    </Dialog>
  );
}
