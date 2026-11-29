/**
 * 输出区: the final prompt of the latest generation of the chosen platform (editable; an edit becomes
 * a new, protected version) with a small square 复制提示词 pinned at its top-right corner, the version area of the
 * tab row (the version number in a circle, and 清除) and the two structured tabs. Nothing sits between the tabs and
 * the prompt box except errors and the note about an older brief. Movie dimensions and emotion arcs
 * come from the selected version's saved Director IR; short drama only shows the final prompt. 保存 puts the chosen version into a segment of
 * the 作品集; 导出 has no service yet and stays disabled.
 */
import { useEffect, useRef, useState } from 'react';
import type {
  WorkspacePromptHistory,
  WorkspaceDirectorResult,
} from '@hairuibo/prompt-domain';
import { useFeedback } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';
import { emotionCurves } from './emotion-arc';
import { DirectorDimensionsGrid } from './DirectorDimensionsGrid';
import { EmotionCurveChart } from './EmotionCurveChart';
import { directorDimensions } from './director-dimensions';
import { legend } from './mention';
import { materialsOf } from './materials';
import { PortfolioPromptSaveDialog } from '../portfolio/portfolio-prompt-save';
import type { OutputTab } from './PromptProvider';
import { usePrompt } from './PromptProvider';
import type { PromptPlatform } from './prompt-model';
import { BriefLibraryHits } from './BriefLibraryHits';
import type { PromptCallLogState } from './promptUiState';
import { combinePrompt, splitCombined } from './prompt-combined';
import { versionPlanFingerprint } from './plan-versions';
import { promptResultVersions } from './prompt-result-versions';
import { TOKEN_MODE_LABELS } from '../settings/settings-preferences';
import { sanitizeCompiledPromptText } from '@hairuibo/shared-types';

const TABS: readonly { readonly id: OutputTab; readonly label: string }[] = [
  { id: 'final', label: '最终提示词' },
  { id: 'dims', label: '八维公式' },
  { id: 'arc', label: '情绪弧线' },
];

type Version = WorkspacePromptHistory['core']['versions'][number];

/** The versions that belong to a platform (a version made before platforms existed belongs to 电影台). */
export function versionsOf(
  history: WorkspacePromptHistory | undefined,
  platform: PromptPlatform,
): readonly Version[] {
  if (!history) return [];
  return history.core.versions.filter((version) => {
    if (history.hiddenVersionIds?.includes(version.id)) return false;
    const profile = history.origins[version.id]?.configuration.creativeProfile;
    return profile === platform || (profile === undefined && platform === 'MOVIE');
  });
}

const LOG_STATUS: Readonly<Record<PromptCallLogState['status'], string>> = {
  idle: '尚未生成',
  running: '进行中',
  done: '已完成',
  failed: '失败',
  cancelled: '已取消',
};
const clock = (iso: string): string => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString('zh-CN', { hour12: false });
};

/** 调用日志: what the generation is doing right now, line by line, and whether it has finished. */
function CallLog({ log }: { readonly log: PromptCallLogState }): React.ReactElement {
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const element = list.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [log.lines.length]);
  return (
    <div className="calllog" data-od-id="call-log" data-status={log.status}>
      <div className="calllog-h">
        <b>调用日志</b>
        <span className={`calllog-st ${log.status}`} role="status">
          {log.status === 'running' && <i className="spin" aria-hidden="true" />}
          {LOG_STATUS[log.status]}
        </span>
      </div>
      <ol className="calllog-list" ref={list} aria-label="调用日志">
        {log.lines.length === 0 ? (
          <li className="calllog-empty">
            还没有调用。点击“生成提示词”后，这里会实时显示每一步：正在做什么、是否已完成或失败。
          </li>
        ) : (
          log.lines.map((line, index) => (
            <li key={`${line.at}:${index}`} className={`calllog-line ${line.level}`}>
              <time>{clock(line.at)}</time>
              <span>{line.text}</span>
            </li>
          ))
        )}
      </ol>
    </div>
  );
}

/** Collapsible bottom disclosure bar holding 调用日志 (left) and 数据库命中 (right). */
function GenerationDetails({
  log,
  tokenModeLabel,
  open,
  onToggle,
}: {
  readonly log: PromptCallLogState;
  readonly tokenModeLabel: string;
  readonly open: boolean;
  readonly onToggle: () => void;
}): React.ReactElement {
  const [hitCount, setHitCount] = useState(0);

  return (
    <div className={`pw-details${open ? ' is-open' : ''}`} data-od-id="generation-details">
      <button
        type="button"
        className="pw-details-bar"
        data-od-id="btn-toggle-details"
        aria-expanded={open}
        onClick={onToggle}
      >
        <span className={`pw-details-chev${open ? ' is-open' : ''}`} aria-hidden="true">
          <Icon name="chevR" size={14} />
        </span>
        <span className="pw-details-title">生成详情</span>
        <span className="pw-details-summary">
          <span className={`pw-details-dot is-${log.status}`} aria-hidden="true" />
          <span>
            调用日志 · {LOG_STATUS[log.status]}
            {log.lines.length > 0 ? `（${log.lines.length} 条）` : ''}
          </span>
          <span className="pw-details-sep" aria-hidden="true">
            ｜
          </span>
          <span className={hitCount > 0 ? 'pw-details-hits has-hits' : 'pw-details-hits'}>
            数据库命中 {hitCount} 条
          </span>
        </span>
        <span className="pw-details-token" data-od-id="output-token-mode">
          Token 策略 · {tokenModeLabel}
        </span>
      </button>
      <div className="log-row" data-od-id="log-row" hidden={!open}>
        <CallLog log={log} />
        <BriefLibraryHits onCountChange={setHitCount} />
      </div>
    </div>
  );
}

/** The version shown for a Core Shot: the newest one that is not out of date, else the newest. */
function versionOfShot(versions: readonly Version[], shotId: string): Version | undefined {
  const own = versions.filter((item) => item.shotId === shotId);
  const live = own.filter((item) => !item.stale);
  return (live.length ? live : own).reduce<Version | undefined>(
    (best, item) => (best === undefined || item.version >= best.version ? item : best),
    undefined,
  );
}

const clip = (text: string): string => (text.length > 40 ? `${text.slice(0, 40)}…` : text);

function EmptyBox({
  title,
  sub,
}: {
  readonly title: string;
  readonly sub?: string;
}): React.ReactElement {
  return (
    <div className="out-empty">
      <div>
        <b style={{ color: 'var(--fg-2)' }}>{title}</b>
        {sub && <p style={{ marginTop: 4 }}>{sub}</p>}
      </div>
    </div>
  );
}

export function OutputPanel(): React.ReactElement {
  const { store, state, platform, tab: rememberedTab, setTab } = usePrompt();
  const { toast } = useFeedback();
  const view = state.view;
  const versions = versionsOf(view?.state.history, platform);
  const results = promptResultVersions(versions, view?.state.history.origins);
  const [resultId, setResultId] = useState<string | null>(null);
  const result = results.find((item) => item.id === resultId) ?? results.at(-1);
  const resultVersions = result?.versions ?? [];
  const latestResultVersion = resultVersions.at(-1);
  const resultLanguages = resultVersions[0]
    ? view?.state.history.origins[resultVersions[0].id]?.configuration.outputLanguages
    : undefined;
  const sourceIR = latestResultVersion?.sourceDirectorIR;
  const resultIR =
    sourceIR && typeof sourceIR === 'object' && 'legacy' in sourceIR
      ? (sourceIR as WorkspaceDirectorResult['planning']['directorIR'])
      : undefined;
  useEffect(() => {
    if (state.callLog.status === 'running') setResultId(null);
  }, [state.callLog.status]);
  // the segments the Director skill planned; each Core Shot of each segment has its own compiled version
  const planSegments =
    resultIR?.legacy.segments ??
    (result === results.at(-1)
      ? (view?.state.director?.planning.directorIR.legacy.segments ?? [])
      : []);
  const shotCount = planSegments.reduce((sum, segment) => sum + segment.shots.length, 0);
  // more than one shot: the box shows the whole plan, not just the first shot
  const multi = shotCount > 1;
  // only versions compiled from THIS plan: a new plan reuses the positional shot ids of the previous one
  const planFingerprint =
    versionPlanFingerprint(latestResultVersion ?? {}) ??
    view?.state.director?.planning.provenance.contentFingerprint;
  const planVersions = resultVersions;
  const subjectNameByIndex = new Map<number, string>();
  resultIR?.legacy?.subjects?.forEach((subj, idx) => {
    const name = subj.identity?.name?.trim();
    if (name) subjectNameByIndex.set(idx + 1, name);
  });
  const firstOrigin = resultVersions[0]
    ? view?.state.history.origins[resultVersions[0].id]
    : undefined;
  const matchingPlannedSegments =
    firstOrigin?.resultId && firstOrigin.resultId === view?.state.director?.resultId
      ? view?.state.director?.plannedSegments
      : firstOrigin?.plannedSegments;
  const combined = multi
    ? combinePrompt(
        planSegments.map((segment, index) => {
          const allowedCharacterNames = matchingPlannedSegments?.[index]?.characters;
          return {
            index,
            startSeconds: segment.startSeconds,
            durationSeconds: segment.durationSeconds,
            reason: segment.boundaryReason ?? segment.narrativePurpose,
            shots: segment.shots.map((shot) => {
              const version = versionOfShot(planVersions, shot.id);
              const rawPrompt = version?.prompt ?? '';
              return {
                shotId: shot.id,
                versionId: version?.id ?? null,
                prompt: rawPrompt
                  ? sanitizeCompiledPromptText(rawPrompt, {
                      ...(allowedCharacterNames !== undefined ? { allowedCharacterNames } : {}),
                      subjectNameByIndex,
                    })
                  : '',
              };
            }),
          };
        }),
        resultLanguages?.final ?? 'zh',
      )
    : null;
  const activeShot = planSegments[state.activeSegment]?.shots[0]?.id;
  const selected = multi
    ? ((activeShot !== undefined ? versionOfShot(planVersions, activeShot) : undefined) ??
      resultVersions[resultVersions.length - 1])
    : resultVersions[resultVersions.length - 1];
  const singleAllowedNames = !multi ? matchingPlannedSegments?.[0]?.characters : undefined;
  const shown = combined
    ? combined.text
    : sanitizeCompiledPromptText(selected?.prompt ?? '', {
        ...(singleAllowedNames !== undefined ? { allowedCharacterNames: singleAllowedNames } : {}),
        subjectNameByIndex,
      });
  const [text, setText] = useState(shown);
  const [saving, setSaving] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const prevLogStatusRef = useRef(state.callLog.status);
  const moreRef = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (prevLogStatusRef.current !== state.callLog.status) {
      prevLogStatusRef.current = state.callLog.status;
      if (
        state.callLog.status === 'running' ||
        state.callLog.status === 'done' ||
        state.callLog.status === 'failed'
      ) {
        setDetailsOpen(true);
      }
    }
  }, [state.callLog.status]);

  useEffect(() => {
    if (!moreOpen) return undefined;
    const onPointerDown = (event: PointerEvent): void => {
      if (moreRef.current && !moreRef.current.contains(event.target as Node)) {
        setMoreOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setMoreOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [moreOpen]);
  const lastDivisionByStoryRef = useRef<{ storyId?: string; divisionId?: string }>({});
  const observedStoryId = state.draft?.selection.storyId;
  const observedDivisionId =
    (view?.state.input.kind === 'SCRIPT' ? view.state.input.portfolioUnit?.id : undefined) ??
    (state.draft?.input.kind === 'SCRIPT' ? state.draft.input.portfolioUnit?.id : undefined) ??
    state.draft?.selection.sceneId;
  if (observedDivisionId) {
    lastDivisionByStoryRef.current = {
      ...(observedStoryId !== undefined ? { storyId: observedStoryId } : {}),
      divisionId: observedDivisionId,
    };
  }
  useEffect(() => setText(shown), [shown]);
  // a plan whose shots are not all compiled yet (made before, or partly compiled) is completed once
  const missing =
    multi &&
    result === results.at(-1) &&
    planFingerprint === view?.state.director?.planning.provenance.contentFingerprint
      ? store.missingShotIds().length
      : 0;
  useEffect(() => {
    if (missing > 0 && !state.busy && state.project?.readOnly !== true)
      void store.completeShots().catch(() => undefined);
  }, [missing, state.busy, state.project?.readOnly, store, view?.revision]);

  const readOnly = state.project?.readOnly === true;
  const draft = state.draft;
  const shownIds = combined
    ? combined.parts.flatMap((part) => (part.versionId === null ? [] : [part.versionId]))
    : selected
      ? [selected.id]
      : [];
  const activeIds = new Set(
    view?.state.history.core.descriptors.flatMap((descriptor) =>
      descriptor.activeVersionId === null ? [] : [descriptor.activeVersionId],
    ),
  );
  const adopted = shownIds.length > 0 && shownIds.every((id) => activeIds.has(id));
  const anyStale = combined
    ? combined.parts.some((part) => planVersions.find((item) => item.id === part.versionId)?.stale)
    : selected?.stale === true;
  // the version number of the prompt that is shown: the newest of the versions it is made of
  const shownVersions = combined
    ? planVersions.filter((item) => shownIds.includes(item.id))
    : selected
      ? [selected]
      : [];
  const versionNumber = result?.number ?? 0;
  const versionState = [
    adopted ? '已采用' : '',
    anyStale ? '已过期' : '',
    shownVersions.some((item) => item.legacyVersion.creation.userEdited) ? '人工编辑' : '',
  ].filter((item) => item !== '');
  const versionLabel = `提示词版本 V${versionNumber}${versionState.length ? ` · ${versionState.join(' · ')}` : ''}`;
  const gaps = view?.state.context?.gaps ?? [];
  const briefNow = draft
    ? draft.input.kind === 'SCRIPT'
      ? (draft.input.direction ?? '')
      : draft.input.text
    : '';
  const briefThen = view
    ? view.state.input.kind === 'SCRIPT'
      ? (view.state.input.direction ?? '')
      : view.state.input.text
    : '';
  const imageNames =
    draft && draft.input.kind !== 'SCRIPT'
      ? materialsOf(draft, 'image').map(
          (material) =>
            state.sources?.assets.find((asset) => asset.id === material.id)?.label ??
            '（素材不可用）',
        )
      : [];
  const materialAlignmentPreview = (() => {
    if (!draft) return undefined;
    const isScript = draft.input.kind === 'SCRIPT';
    const briefSource =
      draft.input.kind === 'SCRIPT' ? (draft.input.direction ?? '') : draft.input.text;
    const mentionSource = [briefSource, text].filter(Boolean).join('\n');
    const charLabels: string[] = [];
    const seenChars = new Set<string>();
    for (const selectedChar of draft.selection.characters) {
      const label = state.sources?.characters.find((c) => c.id === selectedChar.characterId)?.label;
      if (label && !seenChars.has(label)) {
        seenChars.add(label);
        charLabels.push(label);
      }
    }
    if (!isScript && mentionSource) {
      for (const ch of state.sources?.characters ?? []) {
        if (!seenChars.has(ch.label) && ch.label && mentionSource.includes(ch.label)) {
          seenChars.add(ch.label);
          charLabels.push(ch.label);
        }
      }
    }
    const sceneAndLocLabels: string[] = [];
    const seenScenes = new Set<string>();
    const pushScene = (label: string | undefined): void => {
      if (label && !seenScenes.has(label)) {
        seenScenes.add(label);
        sceneAndLocLabels.push(label);
      }
    };
    if (draft.selection.sceneId) {
      pushScene(state.sources?.scenes.find((s) => s.id === draft.selection.sceneId)?.label);
    }
    if (draft.selection.locationId) {
      pushScene(state.sources?.locations.find((l) => l.id === draft.selection.locationId)?.label);
    }
    const propAndCostumeLabels: string[] = [];
    const seenProps = new Set<string>();
    for (const entry of state.sources?.workEntries ?? []) {
      if (!entry.label || !mentionSource.includes(entry.label)) continue;
      if (entry.libraryKey === 'SCENE') {
        pushScene(entry.label);
      } else if (!seenProps.has(entry.label)) {
        seenProps.add(entry.label);
        propAndCostumeLabels.push(entry.label);
      }
    }
    const assetLabels: string[] = [];
    const seenAssets = new Set<string>();
    const pushAsset = (label: string | undefined): void => {
      if (label && label !== '（素材不可用）' && !seenAssets.has(label)) {
        seenAssets.add(label);
        assetLabels.push(label);
      }
    };
    for (const name of imageNames) pushAsset(name);
    for (const assetId of draft.selection.assets ?? []) {
      pushAsset(state.sources?.assets.find((a) => a.id === assetId)?.label);
    }
    for (const item of draft.assetSelections ?? []) {
      if (item.owner === 'asset') {
        pushAsset(state.sources?.assets.find((a) => a.id === item.id)?.label);
      }
    }
    if (
      charLabels.length === 0 &&
      sceneAndLocLabels.length === 0 &&
      propAndCostumeLabels.length === 0 &&
      assetLabels.length === 0
    ) {
      return undefined;
    }
    return {
      characters: charLabels,
      scenesAndLocations: sceneAndLocLabels,
      propsAndCostumes: propAndCostumeLabels,
      assets: assetLabels,
    };
  })();
  const curves = emotionCurves(resultIR);
  const dimensions = directorDimensions(resultIR, {
    language: resultLanguages?.dimensions ?? 'zh',
    includeShotFallback: resultLanguages === undefined,
  });
  const tabs = platform === 'MOVIE' ? TABS : TABS.slice(0, 1);
  const tab = tabs.some((item) => item.id === rememberedTab) ? rememberedTab : 'final';
  const tokenModeLabel = draft?.configuration.tokenMode
    ? (TOKEN_MODE_LABELS[draft.configuration.tokenMode] ?? draft.configuration.tokenMode)
    : TOKEN_MODE_LABELS.balanced;

  const copy = (): void => {
    if (!selected) {
      toast('请先生成提示词');
      return;
    }
    try {
      navigator.clipboard
        .writeText(text)
        .then(() => toast('已复制提示词'))
        .catch(() => toast('复制没有成功，请手动选择文字复制。'));
    } catch {
      toast('当前环境不能直接复制，请手动选择文字复制。');
    }
  };

  // 清除 is offered when there is something to delete or to renumber
  const canClear =
    versions.some((item) => !shownIds.includes(item.id)) || versionNumber > 1 || text !== shown;
  const clear = (): void => {
    void (async () => {
      let keepIds = shownIds;
      if (text !== shown) {
        if (combined) {
          const split = splitCombined(text, combined.parts);
          if (!split.ok) {
            toast(split.reason);
            return;
          }
          const replacements = new Map<string, string>();
          for (const edit of split.edits) {
            await store.editVersions([edit]);
            if (store.getState().error !== null) return;
            replacements.set(edit.versionId, store.getState().selectedVersionId);
          }
          keepIds = shownIds.map((id) => replacements.get(id) ?? id);
        } else if (selected) {
          store.selectVersion(selected.id);
          await store.edit(text);
          if (store.getState().error !== null) return;
          keepIds = [store.getState().selectedVersionId];
        }
      }
      const removed = await store.clearVersions(keepIds);
      setResultId(null);
      if (store.getState().error === null)
        toast(
          removed > 0
            ? `已清除 ${removed} 个其他版本，当前版本重新编号为 1`
            : '当前版本已重新编号为 1',
        );
    })();
  };

  const manual = (): void => {
    if (!selected) {
      toast('请先生成提示词');
      return;
    }
    setTab('final');
    window.requestAnimationFrame(() => area.current?.focus());
  };

  const save = async (): Promise<void> => {
    if (!selected) {
      toast('请先生成提示词');
      return;
    }
    if (combined) {
      const split = splitCombined(text, combined.parts);
      if (!split.ok) {
        toast(split.reason);
        return;
      }
      if (split.edits.length > 0) await store.editVersions(split.edits);
      setResultId(null);
      if (store.getState().error) return;
      if (store.getState().dirty) {
        await store.save();
        if (store.getState().error) return;
      }
      setSaving('__existing__');
      return;
    }
    store.selectVersion(selected.id);
    if (text.trim() !== '' && text !== selected.prompt) {
      await store.edit(text);
      setResultId(null);
    }
    if (store.getState().dirty && !store.getState().error) {
      await store.save();
      if (store.getState().error) return;
    }
    const id = store.getState().selectedVersionId;
    if (id) setSaving(id);
  };

  const statusBanners = (
    <>
      {state.error && (
        <div className="pw-status-banner is-error" data-od-id="prompt-error-banner" role="alert">
          <Icon name="info" size={14} />
          <span className="pw-status-banner-text">{state.error}</span>
          <div className="pw-status-banner-actions">
            {state.error.includes('自动保存') && state.dirty && !state.busy && (
              <button
                type="button"
                className="pw-status-banner-btn"
                data-od-id="btn-retry-autosave"
                onClick={() => void store.autosave()}
              >
                重试
              </button>
            )}
            <button
              type="button"
              className="pw-status-banner-close"
              data-od-id="btn-dismiss-error"
              aria-label="关闭提示"
              title="关闭提示"
              onClick={() => store.dismissError()}
            >
              <Icon name="close" size={12} />
            </button>
          </div>
        </div>
      )}
      {state.notice && (
        <div className="pw-status-banner is-info" data-od-id="prompt-notice-banner" role="status">
          <Icon name="info" size={14} />
          <span className="pw-status-banner-text">{state.notice}</span>
        </div>
      )}
    </>
  );

  return (
    <section className="panel out" data-od-id="output-area">
      <div className="panel-h">
        {tabs.length === 1 ? (
          <h2>最终提示词</h2>
        ) : (
          <div className="out-tabs" role="tablist" aria-label="输出页签">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                className="tab"
                role="tab"
                data-v={item.id}
                aria-selected={tab === item.id}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
        <div className="pw-out-toolbar">
          {selected && versionNumber > 0 && (
            <span className="ver-area" data-od-id="prompt-version-area">
              <span className="ver-list" aria-label="提示词版本列表">
                {results.map((item) => {
                  const itemIR = item.versions[0]?.sourceDirectorIR as
                    | WorkspaceDirectorResult['planning']['directorIR']
                    | undefined;
                  const irSegs =
                    itemIR &&
                    typeof itemIR === 'object' &&
                    'legacy' in itemIR &&
                    Array.isArray(itemIR.legacy?.segments)
                      ? itemIR.legacy.segments
                      : [];
                  const irTotal =
                    Math.round(
                      irSegs.reduce((sum, seg) => sum + (seg.durationSeconds ?? 0), 0) * 10,
                    ) / 10;
                  const irMeta = irSegs.length > 0 ? ` · ${irSegs.length}段 · ${irTotal}s` : '';
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className="ver-badge"
                      data-od-id="prompt-version-badge"
                      aria-pressed={item.id === result?.id}
                      aria-label={item.id === result?.id ? versionLabel : `提示词版本 V${item.number}`}
                      title={
                        item.id === result?.id
                          ? `${versionLabel}${irMeta}`
                          : `查看提示词版本 V${item.number}${irMeta}`
                      }
                      disabled={state.busy}
                      onClick={() => {
                        setResultId(item.id);
                        store.selectVersion(item.versions.at(-1)!.id);
                      }}
                    >
                      {item.number}
                    </button>
                  );
                })}
              </span>
            </span>
          )}
          <div className="pw-out-actions">
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="btn-manual"
              disabled={readOnly || state.busy || !selected}
              onClick={manual}
            >
              <Icon name="edit" size={14} />
              手动组装
            </button>
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="btn-save"
              disabled={readOnly || state.busy}
              title={readOnly ? '当前项目以只读方式打开，不能保存。' : undefined}
              onClick={() => {
                save().catch((error: unknown) => toast(describeIpcError(error)));
              }}
            >
              <Icon name="check" size={14} />
              保存
            </button>
            <div className="pw-more-wrap" ref={moreRef}>
              <button
                type="button"
                className={`btn btn-ghost sm pw-more-btn${moreOpen ? ' on' : ''}`}
                data-od-id="btn-output-more"
                aria-label="更多操作"
                aria-haspopup="menu"
                aria-expanded={moreOpen}
                title="更多操作"
                onClick={() => setMoreOpen((open) => !open)}
              >
                <Icon name="more" size={16} />
              </button>
              <div
                className="pw-more-menu"
                role="menu"
                data-od-id="output-more-menu"
                hidden={!moreOpen}
              >
                {selected && versionNumber > 0 && (
                  <button
                    type="button"
                    role="menuitem"
                    className="pw-more-item"
                    data-od-id="btn-clear-versions"
                    disabled={readOnly || state.busy || !canClear}
                    title={
                      canClear
                        ? '只保留当前显示的版本，删除其他版本；保留的版本重新编号为 1。'
                        : '没有其他版本可清除。'
                    }
                    onClick={() => {
                      setMoreOpen(false);
                      clear();
                    }}
                  >
                    <Icon name="trash" size={14} />
                    清除
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  className="pw-more-item"
                  data-od-id="btn-export"
                  disabled
                  title="提示词导出文件的服务尚未开放，暂不可用。"
                >
                  <Icon name="download" size={14} />
                  导出
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div id="opane">
        {!selected ? (
          <>
            <div className="out-empty">
              <div className="out-empty-card">
                <div className="out-empty-emblem" aria-hidden="true">
                  <Icon name="prompt" size={24} />
                </div>
                <div className="out-empty-title">准备就绪</div>
                <p className="out-empty-sub">填写创作需求后，点击“生成提示词”。</p>
              </div>
            </div>
            {statusBanners}
            <GenerationDetails
              log={state.callLog}
              tokenModeLabel={tokenModeLabel}
              open={detailsOpen}
              onToggle={() => setDetailsOpen((current) => !current)}
            />
          </>
        ) : (
          <>
            {resultVersions.length > 0 && resultLanguages === undefined && (
              <p className="gen-note muted" data-od-id="historical-output-language-note">
                此历史版本未记录输出语言。语言设置仅用于下次生成，已有内容保持原样。
              </p>
            )}
            {briefThen.trim() !== '' && briefThen.trim() !== briefNow.trim() && (
              <p className="gen-note muted">
                当前显示的是上一次有效生成的结果 · 对应创作需求：{clip(briefThen)}
              </p>
            )}
            {tab === 'final' && (
              <>
                <div className="final-wrap" data-od-id="prompt-box">
                  <textarea
                    ref={area}
                    className="textarea final"
                    id="fin"
                    aria-label="最终 Prompt，可手动编辑"
                    readOnly={readOnly}
                    value={text}
                    onChange={(event) => setText(event.target.value)}
                  />
                  <button
                    type="button"
                    className="copy-square"
                    data-od-id="btn-copy-prompt"
                    aria-label="复制提示词"
                    title="复制提示词"
                    onClick={copy}
                  >
                    <Icon name="copy" size={15} />
                  </button>
                </div>
                {statusBanners}
                <GenerationDetails
                  log={state.callLog}
                  tokenModeLabel={tokenModeLabel}
                  open={detailsOpen}
                  onToggle={() => setDetailsOpen((current) => !current)}
                />
                {(combined || legend(text, imageNames).length > 0) && (
                  <div className="muted pw-out-hint" style={{ fontSize: 12.5, flex: 'none' }}>
                    {combined
                      ? `完整提示词：共 ${planSegments.length} 个片段、${shotCount} 个镜头，按顺序排列；修改时请保留“===== ${resultLanguages?.final === 'en' ? 'Segment' : '片段'}”和“--- ${resultLanguages?.final === 'en' ? 'Shot' : '镜头'}”分隔行`
                      : null}
                    {legend(text, imageNames).length > 0 && (
                      <span className="refnote">
                        引用对应 · {legend(text, imageNames).join(' · ')}
                      </span>
                    )}
                  </div>
                )}
                {gaps.length > 0 && (
                  <details className="gaps" data-od-id="prompt-gaps">
                    <summary className="muted">来源提示（{gaps.length} 条）</summary>
                    {gaps.map((gap) => (
                      <p
                        className="muted"
                        style={{ fontSize: 12.5 }}
                        key={`${gap.field}:${gap.reason}`}
                      >
                        {gap.reason}
                      </p>
                    ))}
                  </details>
                )}
              </>
            )}
            {tab === 'dims' &&
              (dimensions.length > 0 ? (
                <div className="scrollpane" aria-label="八维规划">
                  <DirectorDimensionsGrid
                    dimensions={dimensions}
                    language={resultLanguages?.dimensions ?? 'zh'}
                    hideEmptyCards={false}
                  />
                </div>
              ) : (
                <EmptyBox
                  title="当前版本没有保存八维规划内容"
                  sub="导演增强及以上档位的新生成结果会保存八维规划。"
                />
              ))}
            {tab === 'arc' &&
              (curves.length > 0 ? (
                <div className="scrollpane" aria-label="情绪弧线">
                  {curves.map((curve) => (
                    <EmotionCurveChart
                      key={curve.subject}
                      subject={curve.subject}
                      points={curve.points}
                      language={resultLanguages?.emotion ?? 'zh'}
                    />
                  ))}
                </div>
              ) : (
                <EmptyBox title="当前生成结果暂无情绪弧线" />
              ))}
            {tab !== 'final' && (
              <>
                {statusBanners}
                <GenerationDetails
                  log={state.callLog}
                  tokenModeLabel={tokenModeLabel}
                  open={detailsOpen}
                  onToggle={() => setDetailsOpen((current) => !current)}
                />
              </>
            )}
          </>
        )}
      </div>
      {saving !== null && state.project && (
        <PortfolioPromptSaveDialog
          projectId={state.project.projectId}
          versionId={saving}
          focusWorkId={state.draft?.selection.storyId}
          initialDivisionId={
            observedDivisionId ??
            (lastDivisionByStoryRef.current.storyId === state.draft?.selection.storyId
              ? lastDivisionByStoryRef.current.divisionId
              : undefined)
          }
          generatedResult={(() => {
            const firstVer = resultVersions[0];
            const origin = firstVer ? view?.state.history.origins[firstVer.id] : undefined;
            const activeResultId =
              origin?.resultId ??
              (result === results.at(-1) ? view?.state.director?.resultId : undefined);
            const shotVersionIds = resultVersions
              .filter((version) => Boolean(version.shotId))
              .map((version) => version.id);
            if (!activeResultId || shotVersionIds.length === 0) return undefined;
            const isDirectorCurrent = activeResultId === view?.state.director?.resultId;
            const targetFill = isDirectorCurrent
              ? view?.state.director?.portfolioFill?.targets
              : origin?.portfolioFill?.targets;
            const plannedSegs = isDirectorCurrent
              ? view?.state.director?.plannedSegments
              : origin?.plannedSegments;
            const targetSegmentIds = targetFill
              ?.map((item) => item.segmentId)
              .filter((id) => Boolean(id));
            const segmentDurations = (
              targetFill?.map((item) => item.durationSeconds) ??
              plannedSegs?.map((item) => item.durationSeconds) ??
              planSegments.map((clip) => clip.durationSeconds)
            ).filter((d) => Number.isFinite(d) && d > 0);
            const totalDuration =
              segmentDurations.length > 0
                ? Math.round(segmentDurations.reduce((sum, d) => sum + d, 0) * 10) / 10
                : Math.round(
                    planSegments.reduce((sum, clip) => sum + clip.durationSeconds, 0) * 10,
                  ) / 10;
            return {
              resultId: activeResultId,
              versionIds: shotVersionIds,
              durationSeconds: totalDuration,
              ...(targetSegmentIds && targetSegmentIds.length > 0 ? { targetSegmentIds } : {}),
              ...(segmentDurations.length > 0
                ? { targetSegmentCount: segmentDurations.length, segmentDurations }
                : {}),
            };
          })()}
          {...(materialAlignmentPreview ? { materialAlignmentPreview } : {})}
          onClose={() => setSaving(null)}
        />
      )}
    </section>
  );
}
