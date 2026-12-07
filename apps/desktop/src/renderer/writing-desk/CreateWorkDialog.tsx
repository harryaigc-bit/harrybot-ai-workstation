import { useEffect, useState } from 'react';
import type { WorkCategoryDto, WorkDto } from '@hairuibo/ipc-contracts';
import type { CodexView } from '../../shared/codex';
import { AppSelect } from '../shell/AppSelect';
import { Dialog } from '../shell/Dialog';
import { useFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import { emitIntroChanged } from '../work-intro/events';
import './writing-desk.css';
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

export type CreateWorkMode = 'manual' | 'ai';

export interface ActiveWorkPackContext {
  readonly name: string;
  readonly nextOrdinal: number;
  readonly category?: WorkCategoryDto;
}

export interface CreateWorkDialogProps {
  readonly projectId: string;
  readonly createWork: (title: string, category?: WorkCategoryDto) => Promise<WorkDto>;
  readonly onSelectWork?: (storyId: string) => void;
  readonly activePack?: ActiveWorkPackContext;
  readonly initialMode?: CreateWorkMode;
  readonly defaultCategory?: WorkCategoryDto;
  readonly titlePlaceholder?: string;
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

const MAX_MINUTES = 100_000;
const MAX_EPISODES = 10_000;
const PACK_COUNT_QUICK_PICKS = [2, 3, 4] as const;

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

function parseOptionalInt(raw: string, max: number, label: string, unit: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > max) {
    throw new Error(`${label}请填写 1 到 ${max} 之间的整数（${unit}）。`);
  }
  return parsed;
}

export function CreateWorkDialog({
  projectId,
  createWork,
  onSelectWork,
  activePack,
  initialMode = 'manual',
  defaultCategory,
  titlePlaceholder,
  onClose,
}: CreateWorkDialogProps): React.ReactElement {
  const { toast } = useFeedback();
  const [mode, setMode] = useState<CreateWorkMode>(initialMode);

  // Shared work metadata (preserved across mode switches)
  const initialCategory = defaultCategory ?? activePack?.category ?? null;
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<WorkCategoryDto | null>(initialCategory);
  const [missingCategory, setMissingCategory] = useState(false);
  const [genre, setGenre] = useState('');
  const [tone, setTone] = useState('');
  const [createAsPack, setCreateAsPack] = useState(false);
  const [packCountInput, setPackCountInput] = useState('');
  const [partSubtitle, setPartSubtitle] = useState('');
  const [partOrdinalInput, setPartOrdinalInput] = useState(() =>
    String(Math.max(1, activePack?.nextOrdinal ?? 1)),
  );

  // Manual creation optional placeholder metadata
  const [synopsis, setSynopsis] = useState('');
  const [audience, setAudience] = useState('');
  const [theme, setTheme] = useState('');
  const [conflict, setConflict] = useState('');
  const [episodes, setEpisodes] = useState('');
  const [minutes, setMinutes] = useState('');

  // AI creation fields
  const [premise, setPremise] = useState('');
  const [scaleId, setScaleId] = useState(() => {
    const initialPresets = scalePresetsForCategory(initialCategory ?? 'SHORT_DRAMA');
    return initialPresets[1]?.id ?? initialPresets[0]!.id;
  });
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
  const [ollamaSnap, setOllamaSnap] = useState<ProviderSnapshot>(() => ({
    ...DEFAULT_SNAPSHOT,
    installed: Boolean(window.hairuiboOllama),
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
      codexApi ? codexApi.read().catch(() => null) : Promise.resolve(null),
      geminiApi ? geminiApi.read().catch(() => null) : Promise.resolve(null),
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

  const handleModeChange = (nextMode: CreateWorkMode): void => {
    if (nextMode === mode || submitting) return;
    setMode(nextMode);
    setError(null);
    setMissingCategory(false);
  };

  const handleCategoryChange = (nextCategory: WorkCategoryDto): void => {
    setCategory(nextCategory);
    setMissingCategory(false);
    setError(null);
    const nextPresets = scalePresetsForCategory(nextCategory);
    setScaleId(nextPresets[1]?.id ?? nextPresets[0]!.id);
  };

  const scaleOptions = category ? scalePresetsForCategory(category) : [];
  const selectedScale =
    scaleOptions.find((item) => item.id === scaleId) ?? scaleOptions[0] ?? null;

  const selectedSnap =
    provider === 'ollama' ? ollamaSnap : provider === 'gemini' ? geminiSnap : codexSnap;
  const selectedBusy = selectedSnap.status === 'running' || selectedSnap.status === 'stopping';
  const anyInstalled = codexSnap.installed || geminiSnap.installed || ollamaSnap.installed;
  const checkedCount = Object.values(sections).filter(Boolean).length;
  const totalCount = AI_WRITING_SECTION_GROUPS.reduce((sum, group) => sum + group.items.length, 0);
  const allSelected = checkedCount === totalCount;
  const isCoreOnly = Object.entries(CORE_ONLY_AI_WRITING_SECTIONS).every(
    ([key, value]) => sections[key as keyof AiWritingSections] === value,
  );
  const hasAnySection = checkedCount > 0;

  const resolveFinalTitle = ():
    | { readonly ok: true; readonly finalTitle: string; readonly ordinal?: number }
    | { readonly ok: false; readonly message: string } => {
    if (activePack) {
      const parsed = Number(partOrdinalInput.trim());
      if (!Number.isInteger(parsed) || parsed < 1) {
        return { ok: false, message: '分部序号请填写大于等于 1 的整数。' };
      }
      const sub = title.trim();
      return {
        ok: true,
        finalTitle: sub ? `${activePack.name}：第 ${parsed} 部 · ${sub}` : `${activePack.name}：第 ${parsed} 部`,
        ordinal: parsed,
      };
    }
    if (createAsPack) {
      const cleanPack = title.trim();
      if (!cleanPack) {
        return { ok: false, message: '请填写合集名称。' };
      }
      const sub = partSubtitle.trim();
      return {
        ok: true,
        finalTitle: sub ? `${cleanPack}：第 1 部 · ${sub}` : `${cleanPack}：第 1 部`,
        ordinal: 1,
      };
    }
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      return { ok: false, message: mode === 'ai' ? '请填写新作品名称。' : '请填写作品名称。' };
    }
    return { ok: true, finalTitle: cleanTitle };
  };

  const resolveOptionalPackCount = ():
    | { readonly ok: true; readonly count: number }
    | { readonly ok: false; readonly message: string } => {
    if (activePack || !createAsPack) return { ok: true, count: 1 };
    const trimmed = packCountInput.trim();
    if (!trimmed) return { ok: true, count: 1 };
    const parsed = Number(trimmed);
    if (!Number.isInteger(parsed) || parsed < 1) {
      return { ok: false, message: '部数请填写大于等于 1 的整数，或留空默认创建第 1 部。' };
    }
    return { ok: true, count: parsed };
  };

  const parsedPackCount = Number(packCountInput.trim());
  const previewPackCount =
    !activePack &&
    createAsPack &&
    packCountInput.trim() !== '' &&
    Number.isInteger(parsedPackCount) &&
    parsedPackCount >= 1
      ? parsedPackCount
      : 1;

  const parsedPreviewOrdinal = Number(partOrdinalInput.trim());
  const previewOrdinal =
    Number.isInteger(parsedPreviewOrdinal) && parsedPreviewOrdinal >= 1
      ? parsedPreviewOrdinal
      : activePack?.nextOrdinal ?? 1;
  const previewFinalTitle = activePack
    ? `${activePack.name}：第 ${previewOrdinal} 部${title.trim() ? ` · ${title.trim()}` : ''}`
    : createAsPack
      ? `${title.trim() || '合集名称'}：第 1 部${partSubtitle.trim() ? ` · ${partSubtitle.trim()}` : ''}`
      : title.trim();

  const handleManualSubmit = async (): Promise<void> => {
    const resolvedTitle = resolveFinalTitle();
    if (!resolvedTitle.ok) {
      setError(resolvedTitle.message);
      return;
    }
    const resolvedCount = resolveOptionalPackCount();
    if (!resolvedCount.ok) {
      setError(resolvedCount.message);
      return;
    }
    if (!category) {
      setMissingCategory(true);
      setError('请先选择作品类型（短剧或电影）。');
      return;
    }

    let parsedEpisodes: number | null = null;
    let parsedMinutes: number | null = null;
    try {
      parsedEpisodes =
        category === 'SHORT_DRAMA'
          ? parseOptionalInt(episodes, MAX_EPISODES, '目标集数', '集')
          : null;
      parsedMinutes = parseOptionalInt(minutes, MAX_MINUTES, '预计总时长', '分钟');
    } catch (validationError: unknown) {
      setError(validationError instanceof Error ? validationError.message : '输入格式有误。');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const created = await createWork(resolvedTitle.finalTitle, category);
      const api = window.hairuiboAPI;

      const cleanGenre = genre.trim();
      const cleanTone = tone.trim();
      const cleanSynopsis = synopsis.trim();
      const storyPatch: {
        genre?: string;
        tone?: string;
        synopsis?: string;
      } = {
        ...(cleanGenre ? { genre: cleanGenre } : {}),
        ...(cleanTone ? { tone: cleanTone } : {}),
        ...(cleanSynopsis ? { synopsis: cleanSynopsis } : {}),
      };

      const cleanTheme = theme.trim();
      const cleanConflict = conflict.trim();
      const cleanAudience = audience.trim();
      const profilePatch: {
        theme?: string;
        coreConflict?: string;
        targetAudience?: string;
        targetEpisodeCount?: number;
        targetDurationMinutes?: number;
      } = {
        ...(cleanTheme ? { theme: cleanTheme } : {}),
        ...(cleanConflict ? { coreConflict: cleanConflict } : {}),
        ...(cleanAudience ? { targetAudience: cleanAudience } : {}),
        ...(parsedEpisodes !== null ? { targetEpisodeCount: parsedEpisodes } : {}),
        ...(parsedMinutes !== null ? { targetDurationMinutes: parsedMinutes } : {}),
      };

      const hasStoryPatch = Object.keys(storyPatch).length > 0;
      const hasProfilePatch = Object.keys(profilePatch).length > 0;

      if (hasStoryPatch && api?.updateStory) {
        await api.updateStory({ projectId, storyId: created.storyId, ...storyPatch });
      }
      if (hasProfilePatch && api?.setStoryProfile) {
        await api.setStoryProfile({ projectId, storyId: created.storyId, ...profilePatch });
      }
      if (!activePack && createAsPack && resolvedCount.count > 1) {
        const cleanPack = title.trim();
        for (let i = 2; i <= resolvedCount.count; i += 1) {
          const partWork = await createWork(`${cleanPack}：第 ${i} 部`, category);
          if (hasStoryPatch && api?.updateStory) {
            await api.updateStory({ projectId, storyId: partWork.storyId, ...storyPatch }).catch(() => undefined);
          }
        }
      }
      if (hasStoryPatch || hasProfilePatch) {
        emitIntroChanged({
          kind: 'fields',
          projectId,
          storyId: created.storyId,
          source: 'create-dialog',
        });
      }
      onSelectWork?.(created.storyId);

      if (activePack) {
        toast(`已向合集「${activePack.name}」添加第 ${resolvedTitle.ordinal} 部`);
      } else if (createAsPack) {
        toast(
          resolvedCount.count > 1
            ? `已创建合集「${title.trim()}」（共 ${resolvedCount.count} 部）`
            : `已创建合集「${title.trim()}」第 1 部`,
        );
      } else {
        toast(`已创建${category === 'MOVIE' ? '电影' : '短剧'}《${created.title}》`);
      }
      onClose();
    } catch (failure: unknown) {
      setError(describeIpcError(failure));
    } finally {
      setSubmitting(false);
    }
  };

  const handleAiSubmit = async (autoSend: boolean): Promise<void> => {
    const resolvedTitle = resolveFinalTitle();
    const cleanPremise = premise.trim();
    if (!resolvedTitle.ok) {
      setError(resolvedTitle.message);
      return;
    }
    const resolvedCount = resolveOptionalPackCount();
    if (!resolvedCount.ok) {
      setError(resolvedCount.message);
      return;
    }
    if (!category || !selectedScale) {
      setMissingCategory(true);
      setError('请先选择作品类型（短剧或电影）。');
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
        const view =
          active?.status === 'ready' && active.projectId === projectId
            ? active
            : await api?.connect(projectId);
        if (view?.status !== 'ready') {
          setError(view?.error ?? '请启动 Ollama，并导入支持工具调用的本机模型。');
          return;
        }
        setOllamaSnap({ installed: true, status: 'ready', account: view.model });
      }
      const created = await createWork(resolvedTitle.finalTitle, category);
      if (!activePack && createAsPack && resolvedCount.count > 1) {
        const cleanPack = title.trim();
        for (let i = 2; i <= resolvedCount.count; i += 1) {
          await createWork(`${cleanPack}：第 ${i} 部`, category);
        }
      }
      const seriesNote = activePack
        ? `本作品属于合集《${activePack.name}》的第 ${resolvedTitle.ordinal} 部，请保持系列世界观与风格延续。`
        : createAsPack
          ? resolvedCount.count > 1
            ? `本作品为新建合集《${title.trim()}》（共 ${resolvedCount.count} 部，已建好第 1–${resolvedCount.count} 部条目）的第 1 部，请先完成第 1 部内容并为后续分部留出系列延展空间。`
            : `本作品为新建合集《${title.trim()}》的第 1 部（开篇之作），请为后续续作留出系列延展空间。`
          : '';
      const combinedNotes = [seriesNote, extraNotes.trim()].filter(Boolean).join('\n');
      const text = buildAiWritingPrompt({
        projectId,
        storyId: created.storyId,
        title: created.title,
        category,
        premise: cleanPremise,
        genre: genre.trim() || '按故事方向自洽展开',
        tone: tone || AI_WRITING_TONE_OPTIONS[0] || '写实克制',
        scale: selectedScale,
        extraNotes: combinedNotes,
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
      onSelectWork?.(created.storyId);
      const aiLabel =
        provider === 'ollama'
          ? 'Ollama 本机助手'
          : provider === 'gemini'
            ? '反重力 CLI'
            : 'Codex 助手';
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

  const categoryField = (
    <div className="field">
      <span className="lbl work-create-lbl-row">
        <span>作品类型</span>
        <span className="work-create-req">必选</span>
        <span
          className="work-create-help"
          data-od-id="work-create-cat-help"
          tabIndex={0}
          role="img"
          aria-label="创建时必须选定短剧或电影，创建后即锁定。"
        >
          ?
          <span className="work-create-help-tip" role="tooltip">
            创建时必须选定短剧或电影，创建后即锁定。
          </span>
        </span>
      </span>
      <div
        className={`seg ai-writing-cat-seg${missingCategory ? ' is-invalid' : ''}`}
        role="group"
        aria-label="作品类型（必选：短剧或电影）"
      >
        <button
          type="button"
          className={category === 'SHORT_DRAMA' ? 'on' : undefined}
          aria-pressed={category === 'SHORT_DRAMA'}
          data-od-id="create-cat-short-drama"
          disabled={submitting}
          onClick={() => handleCategoryChange('SHORT_DRAMA')}
        >
          短剧
        </button>
        <button
          type="button"
          className={category === 'MOVIE' ? 'on' : undefined}
          aria-pressed={category === 'MOVIE'}
          data-od-id="create-cat-movie"
          disabled={submitting}
          onClick={() => handleCategoryChange('MOVIE')}
        >
          电影
        </button>
      </div>
    </div>
  );

  const scopeHeader = activePack ? (
    <div className="work-pack-context-bar" data-od-id="active-pack-context">
      <span>所属合集：{activePack.name}</span>
      <label className="work-pack-ordinal-wrap" htmlFor="work-create-part-ordinal">
        <span>第</span>
        <input
          id="work-create-part-ordinal"
          data-od-id="work-create-part-ordinal"
          type="number"
          min={1}
          step={1}
          className="input work-pack-ordinal-input"
          disabled={submitting}
          value={partOrdinalInput}
          onChange={(event) => {
            setPartOrdinalInput(event.target.value);
            setError(null);
          }}
        />
        <span>部</span>
      </label>
    </div>
  ) : (
    <div className="ai-writing-row-2 work-create-scope-grid">
      <div className="field">
        <span className="lbl">创建形态</span>
        <div className="seg work-create-scope-seg" role="group" aria-label="创建形态">
          <button
            type="button"
            data-od-id="create-scope-single"
            aria-pressed={!createAsPack}
            disabled={submitting}
            onClick={() => {
              setCreateAsPack(false);
              setError(null);
            }}
          >
            单部作品
          </button>
          <button
            type="button"
            data-od-id="create-scope-pack"
            aria-pressed={createAsPack}
            disabled={submitting}
            onClick={() => {
              setCreateAsPack(true);
              setError(null);
            }}
          >
            创建合集
          </button>
        </div>
      </div>

      <div className="field">
        <div className="work-pack-count-head">
          <label htmlFor="work-create-pack-count">部数（选填）</label>
          <div className="ai-writing-chips" aria-label="常用部数快选">
            {PACK_COUNT_QUICK_PICKS.map((count) => (
              <button
                key={count}
                type="button"
                className={`ai-writing-chip${createAsPack && packCountInput.trim() === String(count) ? ' is-active' : ''}`}
                disabled={submitting || !createAsPack}
                onClick={() => {
                  setPackCountInput((prev) => (prev.trim() === String(count) ? '' : String(count)));
                  setError(null);
                }}
              >
                {count} 部
              </button>
            ))}
          </div>
        </div>
        <input
          id="work-create-pack-count"
          data-od-id="work-create-pack-count"
          type="number"
          min={1}
          step={1}
          className="input"
          placeholder={createAsPack ? '留空默认 1 部，不限上限' : '选择「创建合集」后可填'}
          disabled={submitting || !createAsPack}
          value={createAsPack ? packCountInput : ''}
          onChange={(event) => {
            setPackCountInput(event.target.value);
            setError(null);
          }}
        />
      </div>
    </div>
  );

  const renderTitleField = (inputId: string) => (
    <div className="field">
      <label htmlFor={inputId}>
        {activePack ? '分部副标题（选填）' : createAsPack ? '合集名称' : '作品名称'}
        {!activePack && <span className="work-create-req">必填</span>}
      </label>
      <input
        id={inputId}
        className="input"
        maxLength={200}
        placeholder={
          activePack
            ? `例如：潮起（留空则命名为「${activePack.name}：第 ${previewOrdinal} 部」）`
            : createAsPack
              ? '例如：雾港夜航'
              : (titlePlaceholder ?? '例如：寒潮夜未央')
        }
        disabled={submitting}
        value={title}
        onChange={(event) => {
          setTitle(event.target.value);
          setError(null);
        }}
      />
      {activePack && (
        <div className="work-pack-preview">最终命名：{previewFinalTitle}</div>
      )}
    </div>
  );

  const firstPartSubtitleField = !activePack && createAsPack && (
    <div className="field">
      <label htmlFor="work-create-part-subtitle">第 1 部副标题（选填）</label>
      <input
        id="work-create-part-subtitle"
        data-od-id="work-create-part-subtitle"
        className="input"
        maxLength={120}
        placeholder="例如：潮起（留空则命名为「合集名：第 1 部」）"
        disabled={submitting}
        value={partSubtitle}
        onChange={(event) => setPartSubtitle(event.target.value)}
      />
      <div className="work-pack-preview">
        {previewPackCount > 1
          ? `将创建共 ${previewPackCount} 部：${previewFinalTitle} ～ ${title.trim() || '合集名称'}：第 ${previewPackCount} 部`
          : `首部命名：${previewFinalTitle}（进入合集后可点 + 继续添加后续分部）`}
      </div>
    </div>
  );

  return (
    <Dialog
      title={activePack ? `向「${activePack.name}」添加作品` : '新建作品'}
      wide
      busy={submitting}
      boxClass="work-create-dialog ai-writing-dialog"
      dataOdId="work-create-dialog"
      onClose={onClose}
      footer={
        mode === 'manual' ? (
          <>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={submitting}
              onClick={onClose}
            >
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              data-od-id="manual-create-submit"
              disabled={submitting}
              onClick={() => void handleManualSubmit()}
            >
              {submitting
                ? '创建中…'
                : activePack
                  ? '添加到合集'
                  : createAsPack
                    ? previewPackCount > 1
                      ? `创建合集（共 ${previewPackCount} 部）`
                      : '创建合集（第 1 部）'
                    : '创建作品'}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={submitting}
              onClick={onClose}
            >
              取消
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              data-od-id="ai-writing-prefill"
              disabled={submitting || !anyInstalled}
              onClick={() => void handleAiSubmit(false)}
            >
              创建并先填入输入框
            </button>
            <button
              type="button"
              className="btn btn-primary"
              data-od-id="ai-writing-submit"
              disabled={submitting || !selectedSnap.installed}
              onClick={() => void handleAiSubmit(true)}
            >
              {submitting
                ? '创建中…'
                : selectedBusy
                  ? '创建并填入等待队列'
                  : activePack
                    ? '添加到合集并交给 AI 生成'
                    : createAsPack
                      ? previewPackCount > 1
                        ? `创建合集（共 ${previewPackCount} 部）并由 AI 生成第 1 部`
                        : '创建合集第 1 部并交给 AI 生成'
                      : '一键创建并交给 AI 生成'}
            </button>
          </>
        )
      }
    >
      <div className="seg work-create-mode-seg" role="tablist" aria-label="创作方式">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'manual'}
          className={mode === 'manual' ? 'on' : undefined}
          data-od-id="create-mode-manual"
          disabled={submitting}
          onClick={() => handleModeChange('manual')}
        >
          自主创作
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'ai'}
          className={mode === 'ai' ? 'on' : undefined}
          data-od-id="create-mode-ai"
          disabled={submitting}
          onClick={() => handleModeChange('ai')}
        >
          AI 创作
        </button>
      </div>

      <div className="work-create-panel-scroll" role="tabpanel">
        {mode === 'manual' ? (
          <div className="ai-writing-form" data-od-id="manual-create-form">
            {scopeHeader}
            <div className="ai-writing-row-2">
              {renderTitleField('work-create-title')}
              {categoryField}
            </div>
            {firstPartSubtitleField}

            <div className="field">
              <label htmlFor="work-create-synopsis">故事梗概（选填）</label>
              <textarea
                id="work-create-synopsis"
                className="textarea ai-writing-premise"
                rows={3}
                maxLength={3000}
                placeholder="概述主角处境、核心事件与故事主线，创建后可在「作品简介」中随时修改…"
                disabled={submitting}
                value={synopsis}
                onChange={(event) => {
                  setSynopsis(event.target.value);
                  setError(null);
                }}
              />
            </div>

            <div className="ai-writing-row-2">
              <div className="field">
                <label htmlFor="work-create-genre">题材风格（选填）</label>
                <input
                  id="work-create-genre"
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
                      onClick={() => setGenre((prev) => (prev === item ? '' : item))}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>

              <div className="ai-writing-col-stack">
                <div className="field">
                  <label htmlFor="work-create-tone">叙事基调（选填）</label>
                  <AppSelect
                    id="work-create-tone"
                    ariaLabel="叙事基调"
                    value={tone}
                    disabled={submitting}
                    options={[
                      { value: '', label: '暂不指定' },
                      ...AI_WRITING_TONE_OPTIONS.map((item) => ({ value: item, label: item })),
                    ]}
                    onChange={setTone}
                  />
                </div>
                <div className="field">
                  <label htmlFor="work-create-audience">目标观众（选填）</label>
                  <input
                    id="work-create-audience"
                    className="input"
                    maxLength={200}
                    placeholder="例如：18-35 岁悬疑受众 / 院线观众"
                    disabled={submitting}
                    value={audience}
                    onChange={(event) => setAudience(event.target.value)}
                  />
                </div>
              </div>
            </div>

            <div className="ai-writing-row-2">
              <div className="field">
                <label htmlFor="work-create-theme">主题表达（选填）</label>
                <input
                  id="work-create-theme"
                  className="input"
                  maxLength={300}
                  placeholder="例如：记忆与救赎、原生家庭和解…"
                  disabled={submitting}
                  value={theme}
                  onChange={(event) => setTheme(event.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="work-create-conflict">核心冲突（选填）</label>
                <input
                  id="work-create-conflict"
                  className="input"
                  maxLength={300}
                  placeholder="例如：主角在真相与亲情之间做出抉择…"
                  disabled={submitting}
                  value={conflict}
                  onChange={(event) => setConflict(event.target.value)}
                />
              </div>
            </div>

            <div className="ai-writing-row-2">
              {category === 'MOVIE' ? (
                <div className="field">
                  <span className="lbl">作品结构</span>
                  <div className="work-create-format-pill" data-od-id="manual-movie-structure">
                    电影 · 单部成片结构（无需设置集数）
                  </div>
                </div>
              ) : (
                <div className="field">
                  <label htmlFor="work-create-episodes">目标集数（选填）</label>
                  <input
                    id="work-create-episodes"
                    type="number"
                    min={1}
                    max={MAX_EPISODES}
                    step={1}
                    className="input"
                    placeholder="例如：12"
                    disabled={submitting}
                    value={episodes}
                    onChange={(event) => {
                      setEpisodes(event.target.value);
                      setError(null);
                    }}
                  />
                </div>
              )}
              <div className="field">
                <label htmlFor="work-create-minutes">预计总时长（分钟，选填）</label>
                <input
                  id="work-create-minutes"
                  type="number"
                  min={1}
                  max={MAX_MINUTES}
                  step={1}
                  className="input"
                  placeholder={category === 'MOVIE' ? '例如：90' : '例如：30'}
                  disabled={submitting}
                  value={minutes}
                  onChange={(event) => {
                    setMinutes(event.target.value);
                    setError(null);
                  }}
                />
              </div>
            </div>

            {error && (
              <div className="ai-writing-error" role="alert">
                {error}
              </div>
            )}
          </div>
        ) : (
          <div className="ai-writing-form" data-od-id="ai-writing-form">
            {scopeHeader}
            <div className="ai-writing-row-2">
              {renderTitleField('ai-writing-title')}
              {categoryField}
            </div>
            {firstPartSubtitleField}

            <div className="field">
              <label htmlFor="ai-writing-premise">
                故事方向与核心创意
                <span className="work-create-req">必填</span>
              </label>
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
                    value={tone || AI_WRITING_TONE_OPTIONS[0] || '写实克制'}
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
                    value={selectedScale?.id ?? '__unselected__'}
                    disabled={submitting || !category}
                    maxMenuWidth={320}
                    options={
                      category
                        ? scaleOptions.map((item) => ({
                            value: item.id,
                            label: item.label,
                            hint: item.summary,
                          }))
                        : [{ value: '__unselected__', label: '请先选择作品类型（短剧或电影）' }]
                    }
                    onChange={(next) => {
                      if (next !== '__unselected__') setScaleId(next);
                    }}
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
                      setSections(
                        allSelected ? EMPTY_AI_WRITING_SECTIONS : DEFAULT_AI_WRITING_SECTIONS,
                      );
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
                  const cardBusy =
                    card.snap.status === 'running' || card.snap.status === 'stopping';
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
        )}
      </div>
    </Dialog>
  );
}
