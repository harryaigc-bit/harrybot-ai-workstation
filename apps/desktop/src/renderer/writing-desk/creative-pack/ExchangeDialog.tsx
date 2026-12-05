import { useEffect, useRef, useState } from 'react';
import {
  REFERENCE_TABLES,
  type ReferenceEntryDetail,
  type ReferenceTable,
  type WorkDto,
} from '@hairuibo/ipc-contracts';
import { EXCHANGE_TASK_TYPES, type ExchangeTask } from '@hairuibo/shared-types';
import type {
  ExchangeApplyResult, ExchangeCandidateSummary, ExchangeConflictStrategy as Strategy, ExchangePreview,
} from '../../../shared/gemini-exchange';
import { downloadTextFile } from '../../codex/conversation-export';
import { flushAssistantWriting } from '../../codex/page-context';
import { Dialog } from '../../shell/Dialog';
import { describeIpcError } from '../../shell/ipc-error';
import { charactersFromResponse } from '../legacy-story-shapes';
import { loadOutline } from '../outline/outline-loader';
import type { Outline } from '../outline/outline-model';
import './exchange-dialog.css';

type Citation = ExchangePreview['citations'][number];

const TASKS: Record<ExchangeTask['taskType'], string> = {
  work_brief: '作品简介',
  outline_and_scenes: '大纲与分场',
  screenplay_scenes: '分场剧本',
  characters_and_wardrobe: '角色与服装',
  world_bible_and_map: '世界观与地图',
  segments_and_prompts: '分段与提示词',
  full_pipeline: '完整创作流程',
};
const MODELS = {
  minimax_h3: 'MiniMax H3',
  seedance_2_0: 'Seedance 2.0',
  seedance_2_5: 'Seedance 2.5',
  kling_3_0: 'Kling 3.0',
  veo_3_1: 'Veo 3.1',
  google_omni_flash_1_2: 'Gemini Omni Flash 1.2',
} satisfies Record<ExchangeTask['targetVideoModel'], string>;
const MODES: readonly { readonly value: ExchangeTask['generationMode']; readonly label: string }[] = [
  { value: 't2v', label: 't2v · 文生视频' },
  { value: 'i2v', label: 'i2v · 图生视频' },
  { value: 'fl2v', label: 'fl2v · 首尾帧生视频' },
  { value: 'r2v', label: 'r2v · 多图参考生视频' },
  { value: 'v2v', label: 'v2v · 视频生视频' },
  { value: 'rv2v', label: 'rv2v · 参考+视频生成' },
];
const STRATEGIES: Readonly<Record<Strategy, string>> = {
  'non-conflicting': '仅导入无冲突项',
  'keep-local': '保留本地内容',
  overwrite: '以回执覆盖勾选的冲突项',
};

function toggle<T>(selected: readonly T[], item: T): T[] {
  return selected.includes(item) ? selected.filter((current) => current !== item) : [...selected, item];
}

function CitationCard({ citation, loadImage }: { citation: Citation; loadImage: boolean }): React.ReactElement {
  const [detail, setDetail] = useState<ReferenceEntryDetail | null>(null);
  useEffect(() => {
    if (!loadImage || !REFERENCE_TABLES.includes(citation.table as ReferenceTable)) return;
    let live = true;
    void window.hairuiboAPI.referenceLibrary?.GET({
      table: citation.table as ReferenceTable,
      id: citation.id,
    }).then((value) => {
      if (live) setDetail(value);
    }).catch(() => undefined);
    return () => { live = false; };
  }, [citation.id, citation.table, loadImage]);
  const image = detail && !detail.restricted
    ? detail.images.find(({ image }) => image?.kind === 'local')?.image
    : null;
  return (
    <li className="exchange-citation">
      {image?.kind === 'local' && <img alt="" loading="lazy" src={image.url} />}
      <span>
        <b>{detail?.title ?? citation.table + ' · ' + citation.id}</b>
        <span>{citation.reason}</span>
      </span>
    </li>
  );
}

export function ExchangeDialog({ projectId, work, mode, readOnly, droppedPath, initialCandidate, onBusyChange, onClose, onLegacy, onSaved }: {
  readonly projectId: string;
  readonly work?: WorkDto;
  readonly mode: 'export' | 'import';
  readonly readOnly: boolean;
  readonly droppedPath?: string;
  readonly initialCandidate?: { readonly storyId: string; readonly id: string; readonly archived?: boolean };
  readonly onBusyChange?: (busy: boolean) => void;
  readonly onClose: () => void;
  readonly onLegacy?: () => void;
  readonly onSaved: (message: string, result: ExchangeApplyResult) => void;
}): React.ReactElement {
  const api = window.hairuiboExchange;
  const exporting = mode === 'export';
  const reviewing = Boolean(initialCandidate);
  const [taskType, setTaskType] = useState<ExchangeTask['taskType']>('screenplay_scenes');
  const [taskPrompt, setTaskPrompt] = useState('');
  const [taskBrief, setTaskBrief] = useState('');
  const [selectMaterials, setSelectMaterials] = useState(false);
  const [targetVideoModel, setTargetVideoModel] = useState<ExchangeTask['targetVideoModel']>('veo_3_1');
  const [generationMode, setGenerationMode] = useState<ExchangeTask['generationMode']>('r2v');
  const [directorDepth, setDirectorDepth] = useState('director');
  const [strictBeatCheck, setStrictBeatCheck] = useState(true);
  const [scope, setScope] = useState<ExchangeTask['targetScope']>({
    actIds: [], episodeNumbers: [], sceneIds: [], characterIds: [],
  });
  const [outline, setOutline] = useState<Outline | null>(null);
  const [characters, setCharacters] = useState<{ id: string; name: string }[]>([]);
  const [scopeError, setScopeError] = useState<string | null>(null);
  const [exported, setExported] = useState<{ fileName: string; requestId: string } | null>(null);
  const [preview, setPreview] = useState<ExchangePreview | null>(null);
  const [undoNotice, setUndoNotice] = useState('');
  const [candidates, setCandidates] = useState<readonly ExchangeCandidateSummary[]>([]);
  const [lastTargetStoryId, setLastTargetStoryId] = useState<string | undefined>(work?.storyId);
  const [selected, setSelected] = useState<string[]>([]);
  const [strategy, setStrategy] = useState<Strategy>('non-conflicting');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(true);
  const [error, setError] = useState<string | null>(null);
  const storyId = work?.storyId;
  const candidateStoryId = initialCandidate?.storyId ?? storyId ?? lastTargetStoryId;
  const collectionId = work?.collectionId;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      onBusyChange?.(false);
    };
  }, [onBusyChange]);

  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  useEffect(() => {
    if (exporting || !candidateStoryId || !api?.listCandidates) return;
    let live = true;
    const refresh = (): void => {
      void api.listCandidates(candidateStoryId).then((rows) => { if (live) setCandidates(rows); })
        .catch((failure) => { if (live) setError(describeIpcError(failure)); });
    };
    refresh();
    const off = window.hairuiboAgent?.onCreativeChanged?.((change) => {
      if (change.projectId === projectId &&
          ['saveCreativeCandidate', 'saveCreativeWork', 'importGeminiReply'].includes(change.action) &&
          (!change.storyId || change.storyId === candidateStoryId)) {
        refresh();
      }
    });
    return () => { live = false; off?.(); };
  }, [api, exporting, projectId, candidateStoryId]);

  useEffect(() => {
    if (!exporting || !storyId) return;
    let live = true;
    const workScope = { projectId, storyId };
    void Promise.all([
      loadOutline(projectId, storyId),
      window.hairuiboAPI.listStoryCast(workScope),
      window.hairuiboAPI.listCharactersByProject({ projectId }),
    ]).then(([next, cast, saved]) => {
      if (!live) return;
      setOutline(next);
      const byId = new Map(cast.records.map((item) => [item.characterId, item.name]));
      if (collectionId) {
        for (const character of charactersFromResponse(saved)) {
          if (character.collectionId === collectionId) byId.set(character.id, character.name);
        }
      }
      setCharacters(Array.from(byId, ([id, name]) => ({ id, name })));
    }).catch((failure) => {
      if (live) setScopeError(describeIpcError(failure));
    });
    return () => { live = false; };
  }, [exporting, projectId, collectionId, storyId]);

  const run = async (action: () => Promise<void>): Promise<void> => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (failure) {
      if (mounted.current) setError(describeIpcError(failure));
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const chooseReply = (path?: string): void => {
    if (!api) return;
    void run(async () => {
      await flushAssistantWriting();
      if (!mounted.current) return;
      setPreview(null);
      setSelected([]);
      setUndoNotice('');
      const result = await api.previewReply({ storyId, path });
      if (!result || !mounted.current) return;
      setPreview(result);
      if (result.targetStoryId) setLastTargetStoryId(result.targetStoryId);
      setSelected(result.items.filter((item) => !item.conflict).map((item) => item.id));
      setStrategy('non-conflicting');
    });
  };

  useEffect(() => {
    if (!droppedPath || exporting) return;
    chooseReply(droppedPath);
  }, [droppedPath, exporting]);

  const showCandidate = (targetStoryId: string, candidateId: string): void => {
    if (!api) return;
    void run(async () => {
      const next = await api.previewCandidate(targetStoryId, candidateId);
      if (!mounted.current) return;
      setUndoNotice('');
      setStrategy('non-conflicting');
      setPreview(next);
      setSelected(next.items.filter(({ conflict }) => !conflict).map(({ id }) => id));
    });
  };

  useEffect(() => {
    if (initialCandidate && !exporting) showCandidate(initialCandidate.storyId, initialCandidate.id);
  }, [initialCandidate, exporting]);

  const submitExport = (): void => {
    if (!api || !storyId) return;
    void run(async () => {
      await flushAssistantWriting();
      const output = await api.exportRequest({
        storyId,
        creativeProtocol: true,
        task: { taskType, targetScope: scope, strictBeatCheck, targetVideoModel, generationMode,
          directorDepth, userPrompt: taskPrompt.trim() },
        taskBrief: taskBrief.trim() || undefined,
        ...(selectMaterials ? { selectMaterials: true } : {}),
      });
      if (output && mounted.current) setExported(output);
    });
  };

  const eligible = preview?.items.filter((item) =>
    selected.includes(item.id) && (strategy === 'overwrite' || !item.conflict),
  ) ?? [];
  const holdLocal = !preview?.candidateOnly && preview?.status === 'conflict' && strategy === 'keep-local';

  const apply = (applyCreativeResult = false): void => {
    if (!api || !preview || readOnly || preview.status === 'new-project' || !eligible.length) return;
    void run(async () => {
      await flushAssistantWriting();
      const result = await api.applyReply({
        previewId: preview.previewId,
        selectedPatchIds: eligible.map(({ id }) => id),
        conflictStrategy: strategy,
        ...(applyCreativeResult ? { applyCreativeResult } : {}),
      });
      if (!mounted.current) return;
      if (result.saved) {
        if (result.candidateId) {
          setPreview({ ...preview, candidateId: result.candidateId,
            items: preview.items.filter(({ id }) => result.appliedPatchIds.includes(id)) });
          setSelected([]);
          if (preview.targetStoryId) {
            setLastTargetStoryId(preview.targetStoryId);
            setCandidates(await api.listCandidates(preview.targetStoryId));
          }
          return;
        }
        const action = preview.targetKind === 'new-work' ? '已新建《' + preview.title + '》，写入 ' : '已写入 ';
        onSaved(action + result.appliedPatchIds.length + ' 项回执内容', result);
      }
    });
  };

  const shortDrama = work?.category === 'SHORT_DRAMA';
  const unitName = shortDrama ? '集' : '幕';
  const scopeCount =
    scope.actIds.length + scope.episodeNumbers.length + scope.sceneIds.length + scope.characterIds.length;
  const conflictIds = preview?.items.filter((item) => item.conflict).map((item) => item.id) ?? [];
  const archived = initialCandidate?.archived || preview?.archivedRevision;
  return (
    <Dialog
      title={exporting ? '导出创作包 (.hbpack)' : archived ? 'Gemini 修订记录' :
        reviewing ? '审阅 Gemini 修订' : '导入 Gemini 回执 (.hbreply)'}
      lead={exporting ? work?.title : undefined}
      wide
      dismissible
      busy={busy}
      onClose={onClose}
      dataOdId={exporting ? 'exchange-export-dialog' : 'exchange-reply-dialog'}
      backdropClass={exporting ? undefined : 'exchange-drawer'}
      boxClass="exchange-dialog"
      footer={
        <>
          {onLegacy && <button type="button" className="btn btn-ghost" onClick={onLegacy} disabled={busy}>文字创作包</button>}
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>关闭</button>
          {!exporting && !archived && api && preview?.candidateId && preview.targetStoryId && !readOnly && (
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void run(async () => {
              const cid = preview.candidateId!;
              const removed = await api.undoCandidate(preview.targetStoryId!, cid);
              if (!mounted.current) return;
              setPreview(null);
              setSelected([]);
              setUndoNotice(removed ? '候选稿已撤销。' : '候选稿已不存在。');
              setCandidates((rows) => rows.filter((row) => row.id !== cid));
            })}>撤销候选稿</button>
          )}
          {!exporting && !archived && preview?.candidateOnly && !preview.candidateId && preview.status === 'ready' && (
            <button type="button" className="btn btn-secondary" disabled={busy || readOnly || !eligible.length}
              onClick={() => apply()}>保存候选稿</button>
          )}
          {exporting ? (
            <button type="button" className="btn btn-primary" onClick={submitExport} disabled={busy || !storyId || !taskPrompt.trim()}>
              {busy ? '正在导出…' : '保存创作包'}
            </button>
          ) : archived ? null : preview?.candidateId ? (
            <button type="button" className="btn btn-primary"
              disabled={busy || readOnly || preview.status === 'conflict' || !preview.targetStoryId}
              onClick={() => void run(async () => {
                if (!api || !preview.targetStoryId || !preview.candidateId) return;
                await flushAssistantWriting();
                const result = await api.applyCandidate(preview.targetStoryId, preview.candidateId);
                if (result.saved && mounted.current) onSaved('已写入 ' + result.appliedPatchIds.length + ' 项候选稿内容', result);
              })}>确认写入作品</button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={holdLocal ? onClose : () => apply(Boolean(preview?.candidateOnly))}
              disabled={busy || (!holdLocal && (readOnly || !eligible.length || preview?.status === 'new-project'))}>
              {busy ? '正在处理…' : holdLocal ? '保留本地并关闭' : preview?.candidateOnly
                ? '确认写入作品'
                : preview?.targetKind === 'new-work'
                ? '确认新建并写入'
                : '确认写入' + (eligible.length ? ' ' + eligible.length + ' 项' : '')}
            </button>
          )}
        </>
      }
    >
      {error && <p role="alert" className="exchange-banner bad">{error}</p>}
      {undoNotice && <p role="status" className="exchange-banner ok">{undoNotice}</p>}
      {exporting ? (
        <div className="exchange-form">
          <div className="exchange-section">
            <label>任务类型<select value={taskType} onChange={(event) => setTaskType(event.target.value as ExchangeTask['taskType'])}>
              {EXCHANGE_TASK_TYPES.map((type) => <option key={type} value={type}>{TASKS[type]}</option>)}
            </select></label>
            <label>
              <span className="exchange-label-title">创作要求 <span className="exchange-req">*</span></span>
              <textarea rows={4} maxLength={20_000} value={taskPrompt}
                placeholder="例如：按当前大纲续写下一场，保留人物关系和场景绑定。"
                onChange={(event) => setTaskPrompt(event.target.value)} />
              {!taskPrompt.trim() && (
                <p className="exchange-field-hint">填写本轮要让 Gemini 完成的具体创作任务后即可导出。</p>
              )}
            </label>
            <label className="exchange-check"><input type="checkbox" checked={selectMaterials}
              onChange={(event) => setSelectMaterials(event.target.checked)} /> 附上选中的参考素材（最多 12 个文件）</label>
          </div>
          <details>
            <summary>
              <span>创作范围（默认全作品）</span>
              {scopeCount > 0 && <span className="exchange-pill ok">已选 {scopeCount} 项</span>}
            </summary>
            {scopeError && <p role="alert" className="exchange-banner bad">{scopeError}</p>}
            {!outline && !scopeError && <p className="muted">正在读取大纲与角色…</p>}
            {outline?.units.length === 0 && <p className="muted">当前作品还没有分{unitName}或场次。</p>}
            {outline?.units.map((unit, index) => (
              <fieldset key={unit.act.id} className="exchange-scope">
                <legend><label>
                  <input type="checkbox"
                    checked={shortDrama ? scope.episodeNumbers.includes(index + 1) : scope.actIds.includes(unit.act.id)}
                    onChange={() => setScope((current) => shortDrama
                      ? { ...current, episodeNumbers: toggle(current.episodeNumbers, index + 1) }
                      : { ...current, actIds: toggle(current.actIds, unit.act.id) })} />
                  {unit.act.title || '第' + (index + 1) + unitName}
                </label></legend>
                {unit.scenes.map(({ scene }, sceneIndex) => (
                  <label key={scene.id}><input type="checkbox" checked={scope.sceneIds.includes(scene.id)}
                    onChange={() => setScope((current) => ({ ...current, sceneIds: toggle(current.sceneIds, scene.id) }))} />
                    {scene.title || '第' + (sceneIndex + 1) + '场'}
                  </label>
                ))}
              </fieldset>
            ))}
            {characters.length > 0 && <fieldset className="exchange-scope">
              <legend>角色</legend>
              {characters.map((character) => (
                <label key={character.id}><input type="checkbox" checked={scope.characterIds.includes(character.id)}
                  onChange={() => setScope((current) => ({ ...current, characterIds: toggle(current.characterIds, character.id) }))} />
                  {character.name}
                </label>
              ))}
            </fieldset>}
          </details>
          <details>
            <summary>创作选项与备注</summary>
            <div className="exchange-options">
              <label>视频模型<select value={targetVideoModel}
                onChange={(event) => setTargetVideoModel(event.target.value as ExchangeTask['targetVideoModel'])}>
                {Object.entries(MODELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select></label>
              <label>生成方式<select value={generationMode}
                onChange={(event) => setGenerationMode(event.target.value as ExchangeTask['generationMode'])}>
                {MODES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select></label>
              <label>导演深度<select value={directorDepth} onChange={(event) => setDirectorDepth(event.target.value)}>
                <option value="quick">快速</option><option value="director">导演</option>
                <option value="professional">专业</option><option value="precision">精细</option>
              </select></label>
            </div>
            <label className="exchange-check"><input type="checkbox" checked={strictBeatCheck}
              onChange={(event) => setStrictBeatCheck(event.target.checked)} />校验分场节拍</label>
            <label>补充备注<textarea rows={3} maxLength={60_000} value={taskBrief}
              placeholder="可选：补充画风约束、禁忌词、平台尺度说明等…"
              onChange={(event) => setTaskBrief(event.target.value)} /></label>
          </details>
          {exported && (
            <div className="exchange-export-result" role="status">
              <span>已保存：<b>{exported.fileName}</b></span>
              <button type="button" className="btn btn-secondary sm" disabled={busy}
                onClick={() => { if (api) void run(() => api.showExport(exported.requestId)); }}>打开所在文件夹</button>
            </div>
          )}
        </div>
      ) : (
        <>
          {reviewing && !preview && busy && <p role="status">正在读取修订…</p>}
          {!reviewing && (!preview ? (
            <div className="exchange-dropzone">
              <button type="button" className="btn btn-primary sm" disabled={busy} onClick={() => chooseReply()}>
                选择回执文件
              </button>
              <p>支持 <code>.hbreply.zip</code> 或 <code>.hbreply.json</code>，也可以直接拖入工作站窗口</p>
            </div>
          ) : (
            <div>
              <button type="button" className="btn btn-secondary sm" disabled={busy} onClick={() => chooseReply()}>
                选择另一个回执
              </button>
            </div>
          ))}
          {!reviewing && !preview && api && candidateStoryId && !!candidates.length && (
            <details open>
              <summary>
                <span>已保存候选稿</span>
                <span className="exchange-pill">{candidates.length} 份</span>
              </summary>
              <ul className="exchange-candidate-list">{candidates.map((candidate) => (
                <li key={candidate.id} className="exchange-candidate-row">
                  <div className="exchange-candidate-info">
                    <b>{candidate.summary}</b>
                    <small>{candidate.patchIds.length} 项改动 · 基于修订 {candidate.baseRevision}</small>
                  </div>
                  <div className="exchange-candidate-actions">
                    <button type="button" className="btn btn-secondary sm" disabled={busy}
                      onClick={() => showCandidate(candidateStoryId, candidate.id)}>查看差异</button>
                    {!readOnly && <button type="button" className="btn btn-secondary sm" disabled={busy}
                      onClick={() => void run(async () => {
                        const removed = await api.undoCandidate(candidateStoryId, candidate.id);
                        if (!mounted.current) return;
                        setCandidates((rows) => rows.filter((row) => row.id !== candidate.id));
                        setUndoNotice(removed ? '候选稿已撤销。' : '候选稿已不存在。');
                      })}>撤销候选稿</button>}
                  </div>
                </li>
              ))}</ul>
            </details>
          )}
          {preview && (
            <div className="exchange-preview">
              <div className="exchange-section">
                <div className="exchange-section-head">
                  <p className="exchange-target" style={{ margin: 0 }}>
                    <b>{archived ? '修订记录' : preview.candidateOnly ? '作品候选稿' :
                      preview.targetKind === 'new-work' ? '新建作品' : '写入作品'}</b>
                    {' '}《{preview.title}》
                    {preview.targetProjectTitle && <span className="muted"> · {preview.targetProjectTitle}</span>}
                  </p>
                  <span className={`exchange-pill ${preview.status === 'conflict' ? 'warn' : 'ok'}`}>
                    {archived ? '已写入' : preview.candidateBlockingReason ? '需修正' :
                      preview.status === 'conflict' ? '有冲突待决' : preview.status === 'new-project' ? '需先建作品' : '可安全写入'}
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: 13 }}>{preview.summary}</p>
              </div>
              {!!preview.missingFields?.length && (
                <p role="status" className="exchange-banner warn">回执尚缺：{preview.missingFields.join('、')}。</p>
              )}
              {preview.candidateId && !reviewing && <p role="status" className="exchange-banner ok">候选稿已保存。</p>}
              {preview.candidateOnly && preview.status === 'conflict' && <p role="alert" className="exchange-banner bad">
                {preview.candidateBlockingReason ?? '作品已有新修订，请基于当前版本重新提交。'}
              </p>}
              {preview.status === 'new-project' && <p role="status" className="exchange-banner warn">这是新立项回执。请先在写作台新建作品。</p>}
              {readOnly && !archived && <p role="status" className="exchange-banner warn">当前作品以只读方式打开，无法写入改动。</p>}
              {preview.status === 'conflict' && !preview.candidateOnly && (
                <fieldset className="exchange-scope">
                  <legend>作品在导出后有变动</legend>
                  {Object.entries(STRATEGIES).map(([value, label]) => (
                    <label key={value}><input type="radio" name="exchange-conflict-strategy" value={value}
                      checked={strategy === value} onChange={() => setStrategy(value as Strategy)} />{label}</label>
                  ))}
                  {strategy === 'overwrite' && conflictIds.length > 0 && (
                    <button type="button" className="btn btn-secondary sm" disabled={busy || readOnly}
                      onClick={() => setSelected((current) => [...new Set([...current, ...conflictIds])])}>
                      全选冲突项（{conflictIds.length}）
                    </button>
                  )}
                </fieldset>
              )}
              {preview.items.map((item) => {
                const disabledCheck = busy || readOnly || Boolean(preview.candidateId) || holdLocal ||
                  preview.status === 'new-project' || (item.conflict && strategy !== 'overwrite');
                const checked = selected.includes(item.id) && (!item.conflict || strategy === 'overwrite');
                return (
                  <div key={item.id} className={`exchange-diff-card${item.conflict ? ' has-conflict' : ''}`}>
                    {!archived && <label className="exchange-diff-check" title="勾选写入此项">
                      <input type="checkbox" aria-label="写入此项" disabled={disabledCheck} checked={checked}
                        onChange={() => setSelected((current) => toggle(current, item.id))} />
                    </label>}
                    <details className="exchange-diff">
                      <summary>
                        <span>{item.label}{item.conflict ? ' · 有冲突' : ''}</span>
                        {!archived && <span className={`exchange-pill ${item.conflict ? 'warn' : 'ok'}`}>
                          {item.conflict ? '冲突' : '无冲突'}
                        </span>}
                      </summary>
                      <div className="exchange-diff-columns">
                        <div className="exchange-before"><b>{archived ? '写入前' : '本地'}</b><pre>{item.before || '无'}</pre></div>
                        <div className="exchange-after"><b>{archived ? '写入后' : reviewing ? 'Gemini 修订' : '回执'}</b><pre>{item.after}</pre></div>
                      </div>
                    </details>
                  </div>
                );
              })}
              {preview.downstreamImpacts.length > 0 && <details>
                <summary>下游联动提醒</summary>
                <ul>{preview.downstreamImpacts.map((impact, index) => <li key={index}>{impact}</li>)}</ul>
              </details>}
              {preview.citations.length > 0 && <details>
                <summary>引用的参考资料（{preview.citations.length}）</summary>
                <ul className="exchange-citations">{preview.citations.map((citation, index) => (
                  <CitationCard key={citation.table + ':' + citation.id + ':' + index} citation={citation} loadImage={index < 30} />
                ))}</ul>
              </details>}
              <details><summary>{reviewing ? '修订说明' : '回执全文预览'}</summary><pre className="exchange-literal">{preview.previewMarkdown}</pre></details>
              {preview.submissionMarkdown && <details>
                <summary>抖音送审稿</summary>
                <pre className="exchange-literal">{preview.submissionMarkdown}</pre>
                <button type="button" className="btn btn-secondary sm"
                  onClick={() => downloadTextFile('douyin_submission_pure.md', preview.submissionMarkdown!)}>保存送审稿</button>
              </details>}
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}
