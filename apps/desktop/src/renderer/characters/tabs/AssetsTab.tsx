import { useEffect, useMemo, useRef, useState } from 'react';
import type { NanoRefineMode } from '../../../shared/agent';
import { characterLookNotes } from '@hairuibo/shared-types';
import { Dialog } from '../../shell/Dialog';
import { ConfirmDialog } from '../../shell/DialogKit';
import { useFeedback } from '../../shell/FeedbackProvider';
import { Icon } from '../../shell/Icon';
import { describeIpcError } from '../../shell/ipc-error';
import { DuplicateDialog } from '../../writing-desk/tabs/AssetsTab';
import { emitCharacterAssetsChanged } from '../asset-events';
import { ASSET_SLOTS, CHARACTER_AVATAR_ROLE } from '../asset-slots';
import type { AssetSlot } from '../asset-slots';
import { AssetMedia } from '../AssetMedia';
import { isNanoRefinedAssetName, referencesFrom } from '../character-shapes';
import { useCharacters } from '../CharactersProvider';
import { readVisualMetadata, VISUAL_METADATA_FIELDS } from '../character-visual-meta';
import { StateLookSelect } from '../LookSwitcher';
import { ThreeViewControl } from '../ThreeViewControl';
import { RelatedAssetCards } from '../RelatedAssetCards';
import {
  parseCharacterNames,
  type RelatedMatchCharacterContext,
} from '../related-asset-matcher';
import { useStateAssets } from '../use-state-assets';
import type {
  DuplicateChoice,
  DuplicateQuestion,
  SlotAsset,
  StateAssetsApi,
} from '../use-state-assets';
import '../character-assets.css';

const SHEET: AssetSlot = { label: '四视图', role: 'TURNAROUND', icon: 'layers' };
const VIEWS = ['FACE_CLOSEUP', 'PORTRAIT', 'SIDE_VIEW', 'BACK_VIEW'];
const RELATED = ASSET_SLOTS.filter(
  (slot) => !VIEWS.includes(slot.role) && slot.role !== SHEET.role,
);

type AssetDialog =
  | { kind: 'remove'; slot: AssetSlot; asset: SlotAsset }
  | { kind: 'preview'; slot: AssetSlot; asset: SlotAsset }
  | { kind: 'sheet' }
  | {
      kind: 'duplicate';
      question: DuplicateQuestion;
      answer: (choice: DuplicateChoice | null) => void;
    };

export function AssetsTab(): React.ReactElement {
  const { projectId, state, readOnly, trackSave } = useCharacters();
  if (!state)
    return (
      <div className="col" role="status">
        正在读取角色资料……
      </div>
    );
  return (
    <AssetPage
      key={`${projectId}:${state.id}`}
      projectId={projectId}
      stateId={state.id}
      readOnly={readOnly}
      trackSave={trackSave}
    />
  );
}

function CharacterSheet({
  projectId,
  assets,
  controls = false,
}: {
  projectId: string;
  assets: StateAssetsApi;
  controls?: boolean;
}): React.ReactElement {
  const sheet = assets.bySlot(SHEET.role);
  return (
    <div className="character-sheet-original">
      <AssetMedia projectId={projectId} asset={sheet} label="四视图" controls={controls} />
    </div>
  );
}

function AssetPage({
  projectId,
  stateId,
  readOnly,
  trackSave,
}: {
  projectId: string;
  stateId: string;
  readOnly: boolean;
  trackSave: <T>(write: Promise<T>) => Promise<T>;
}): React.ReactElement {
  const assets = useStateAssets(projectId, stateId, trackSave);
  const { character, collection, states, selectState, workOf, charactersOf } = useCharacters();
  const workId = collection ? (workOf(collection.id)?.storyId ?? null) : null;
  const characterContext = useMemo<RelatedMatchCharacterContext | undefined>(() => {
    if (!character) return undefined;
    const ownNames = parseCharacterNames(character.name, character.aliases);
    const ownSet = new Set(ownNames);
    const otherNames: string[] = [];
    const seen = new Set<string>();
    const peers = collection ? charactersOf(collection.id) : [];
    for (const peer of peers) {
      if (peer.id === character.id) continue;
      for (const n of parseCharacterNames(peer.name, peer.aliases)) {
        if (!ownSet.has(n) && !seen.has(n)) {
          seen.add(n);
          otherNames.push(n);
        }
      }
    }
    return { ownNames, otherNames };
  }, [character, collection, charactersOf]);
  const identityAssets = useStateAssets(projectId, character?.defaultStateId ?? stateId, trackSave);
  const look = states.find((item) => item.id === stateId);
  const isDefaultLook = stateId === character?.defaultStateId;
  const identityFace = isDefaultLook ? null : identityAssets.bySlot('FACE_CLOSEUP');
  const { toast, showMenu } = useFeedback();
  const [dialog, setDialog] = useState<AssetDialog | null>(null);
  const [refineOpen, setRefineOpen] = useState(false);
  const busy = useRef(false);
  const agentApi = window.hairuiboAgent;
  const sheet = assets.bySlot(SHEET.role);
  const hasSheet = sheet !== null;
  const isNanoRefined = isNanoRefinedAssetName(sheet?.name);
  const croppedCount = VIEWS.filter((role) => assets.bySlot(role) !== null).length;
  const related = assets.items.filter(
    (asset) =>
      asset.role !== CHARACTER_AVATAR_ROLE &&
      asset.role !== SHEET.role &&
      (!sheet || !VIEWS.includes(asset.role)),
  );
  const fail = (error: unknown): void =>
    toast(error instanceof Error ? error.message : describeIpcError(error));

  const add = (slot: AssetSlot, replace = true): void => {
    if (busy.current || readOnly) return;
    busy.current = true;
    void assets
      .attach(
        slot.role,
        (question) =>
          new Promise<DuplicateChoice | null>((resolve) =>
            setDialog({ kind: 'duplicate', question, answer: resolve }),
          ),
        replace,
      )
      .catch(fail)
      .finally(() => {
        busy.current = false;
      });
  };
  const preview = (slot: AssetSlot, asset: SlotAsset): void =>
    setDialog({ kind: 'preview', slot, asset });
  const assetMenu = (event: React.MouseEvent, slot: AssetSlot, asset: SlotAsset): void => {
    event.preventDefault();
    showMenu(event.clientX, event.clientY, [
      { label: '查看', run: () => preview(slot, asset) },
      ...(!RELATED.some((item) => item.role === slot.role)
        ? [{ label: '替换文件', disabled: readOnly, run: () => add(slot) }]
        : []),
      {
        label: '移除引用',
        danger: true,
        disabled: readOnly,
        run: () => setDialog({ kind: 'remove', slot, asset }),
      },
    ]);
  };

  const appearanceNotes = look ? characterLookNotes(look.metadata) : null;
  const visualMap = readVisualMetadata(look?.visualMetadata ?? null);
  const visualTags = VISUAL_METADATA_FIELDS.map((field) => ({
    label: field.label,
    value: visualMap[field.key] ?? '',
  })).filter((item) => item.value !== '');

  return (
    <div className="col character-assets-page" data-od-id="character-assets">
      {assets.error && (
        <div className="pstate bad" role="alert">
          <b>无法读取角色资产</b>
          {assets.error}
        </div>
      )}
      <section className="character-sheet-section" aria-label="四视图">
        <div className="character-assets-heading">
          <h3>
            四视图
            {look && (
              <StateLookSelect
                states={states}
                defaultId={character?.defaultStateId ?? look.id}
                currentId={look.id}
                onSelect={selectState}
                dataOdId="assets-look-select"
              />
            )}
            {sheet !== null && (
              <>
                <span className={`character-sheet-badge${croppedCount > 0 ? ' ok' : ''}`}>
                  {croppedCount > 0 ? `含 ${croppedCount}/4 分视图` : '仅总图'}
                </span>
                <span className={`character-sheet-badge${isNanoRefined ? ' ok' : ''}`}>
                  {isNanoRefined ? '已 Nano 去噪' : '待去噪（底图）'}
                </span>
              </>
            )}
          </h3>
          <div className="character-assets-actions">
            <ThreeViewControl
              projectId={projectId}
              stateId={stateId}
              characterId={character?.id}
              characterName={character?.name}
              stateName={look?.name}
              isDefaultState={isDefaultLook}
              referenceAsset={
                assets.bySlot('FACE_CLOSEUP') ??
                sheet ??
                identityAssets.bySlot('FACE_CLOSEUP') ??
                assets.bySlot('PORTRAIT') ??
                assets.bySlot('FULL_BODY') ??
                assets.bySlot('HALF_BODY')
              }
              readOnly={readOnly || !assets.loaded}
            />
            <button type="button" className="btn sm" disabled={readOnly} onClick={() => add(SHEET)}>
              <Icon name="plus" size={15} />
              导入
            </button>
            {sheet !== null && agentApi?.refineSheet && (
              <button
                type="button"
                className="btn sm"
                disabled={readOnly || !assets.loaded}
                onClick={() => setRefineOpen(true)}
              >
                <Icon name="prompt" size={15} />
                Nano 真人精修
              </button>
            )}
          </div>
        </div>
        <div className={`character-sheet${hasSheet ? ' populated' : ' empty'}`}>
          {sheet ? (
            <button
              type="button"
              className="character-sheet-open"
              aria-label="查看四视图"
              onClick={() => setDialog({ kind: 'sheet' })}
              onContextMenu={(event) => assetMenu(event, SHEET, sheet)}
            >
              <CharacterSheet projectId={projectId} assets={assets} />
            </button>
          ) : (
            <>
              <CharacterSheet projectId={projectId} assets={assets} />
              {identityFace && (
                <figure className="character-identity-ref">
                  <AssetMedia projectId={projectId} asset={identityFace} label="身份参考" />
                  <figcaption>身份参考</figcaption>
                </figure>
              )}
            </>
          )}
        </div>
      </section>
      {(appearanceNotes || visualTags.length > 0) && (
        <section className="character-visual-brief" aria-label="造型与视觉参考">
          <div className="character-visual-brief-head">
            <span className="h-sect">造型与视觉参考</span>
            <span className="character-visual-brief-sub">四视图生成与关联服饰道具出图依据</span>
          </div>
          {appearanceNotes && <p className="character-visual-brief-notes">{appearanceNotes}</p>}
          {visualTags.length > 0 && (
            <div className="character-visual-brief-tags">
              {visualTags.map((tag) => (
                <span className="character-visual-brief-tag" key={tag.label}>
                  <em>{tag.label}</em>
                  <span>{tag.value}</span>
                </span>
              ))}
            </div>
          )}
        </section>
      )}
      <RelatedAssetCards
        projectId={projectId}
        characterId={character?.id}
        characterContext={characterContext}
        stateId={stateId}
        workId={workId}
        assets={assets}
        items={related}
        sheetAsset={sheet}
        viewAssets={{
          portrait: assets.bySlot('PORTRAIT'),
          fullBody: assets.bySlot('FULL_BODY'),
        }}
        voiceSampleAsset={assets.bySlot('VOICE_SAMPLE')}
        readOnly={readOnly}
        trackSave={trackSave}
        preview={preview}
        decideDuplicate={(question) =>
          new Promise((answer) => setDialog({ kind: 'duplicate', question, answer }))
        }
      />
      {(dialog?.kind === 'preview' || dialog?.kind === 'sheet') && (
        <Dialog
          title={dialog.kind === 'sheet' ? '四视图' : dialog.slot.label}
          boxClass="character-asset-viewer"
          dismissible
          onClose={() => setDialog(null)}
          footer={
            <button type="button" className="btn" onClick={() => setDialog(null)}>
              关闭
            </button>
          }
        >
          {(dialog.kind === 'sheet' || VIEWS.includes(dialog.slot.role)) && (
            <div className="character-view-tabs">
              <button
                type="button"
                className={`btn sm ${dialog.kind === 'sheet' ? 'btn-primary' : 'btn-secondary'}`}
                aria-pressed={dialog.kind === 'sheet'}
                onClick={() => setDialog({ kind: 'sheet' })}
              >
                总图
              </button>
              {ASSET_SLOTS.filter((slot) => VIEWS.includes(slot.role)).map((slot) => {
                const held = assets.bySlot(slot.role);
                if (!held) return null;
                const isActive = dialog.kind === 'preview' && dialog.slot.role === slot.role;
                return (
                  <button
                    type="button"
                    key={slot.role}
                    className={`btn sm ${isActive ? 'btn-primary' : 'btn-secondary'}`}
                    aria-pressed={isActive}
                    onClick={() => preview(slot, held)}
                  >
                    {slot.label}
                  </button>
                );
              })}
            </div>
          )}
          {dialog.kind === 'sheet' ? (
            <CharacterSheet projectId={projectId} assets={assets} controls />
          ) : (
            <div className="character-asset-original">
              <AssetMedia
                projectId={projectId}
                asset={dialog.asset}
                label={dialog.slot.label}
                controls
              />
            </div>
          )}
        </Dialog>
      )}
      {dialog?.kind === 'remove' && (
        <ConfirmDialog
          title={`移除「${dialog.asset.name}」引用`}
          body="文件仍保留在项目素材中。"
          okLabel="移除"
          danger
          onConfirm={async () => {
            await assets.detach(dialog.asset.role, dialog.asset.referenceId);
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'duplicate' && (
        <DuplicateDialog
          question={dialog.question}
          onAnswer={(choice) => {
            dialog.answer(choice);
            setDialog(null);
          }}
        />
      )}
      {refineOpen && (
        <NanoRefineDialog
          projectId={projectId}
          stateId={stateId}
          lookName={look?.name}
          states={states}
          isRefined={isNanoRefined}
          readOnly={readOnly}
          onClose={() => setRefineOpen(false)}
          toast={toast}
        />
      )}
    </div>
  );
}

function NanoRefineDialog({
  projectId,
  stateId,
  lookName,
  states,
  isRefined,
  readOnly,
  onClose,
  toast,
}: {
  projectId: string;
  stateId: string;
  lookName?: string;
  states: readonly { id: string; name: string }[];
  isRefined: boolean;
  readOnly: boolean;
  onClose: () => void;
  toast: (message: string) => void;
}): React.ReactElement {
  const agentApi = window.hairuiboAgent;
  const [mode, setMode] = useState<NanoRefineMode>('sheet_and_closeup');
  const [guidance, setGuidance] = useState('');
  const [autoAfterSheet, setAutoAfterSheet] = useState(true);
  const [skipRefined, setSkipRefined] = useState(true);
  const [cliAvailable, setCliAvailable] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [batchProgress, setBatchProgress] = useState<{
    done: number;
    total: number;
    label: string;
  } | null>(null);
  const cancelBatchRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let live = true;
    void agentApi
      ?.status?.()
      .then((s) => {
        if (!live || !s.nanoRefine) return;
        setMode(s.nanoRefine.mode);
        setAutoAfterSheet(s.nanoRefine.autoAfterSheet);
        setCliAvailable(s.nanoRefine.available);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [agentApi]);

  const handleClose = (): void => {
    if (running) {
      cancelBatchRef.current = true;
      void agentApi?.cancelRefineSheet?.().catch(() => undefined);
    }
    onClose();
  };

  const updateSettings = (nextAuto: boolean, nextMode: NanoRefineMode): void => {
    void agentApi
      ?.saveNanoRefine?.(nextAuto, nextMode)
      .catch((err) => {
        if (mountedRef.current)
          setError(err instanceof Error ? err.message : describeIpcError(err));
      });
  };

  const refineCurrent = async (): Promise<void> => {
    if (running || readOnly || !agentApi?.refineSheet) return;
    setRunning(true);
    setError(null);
    setBatchProgress(null);
    try {
      await agentApi.refineSheet({
        projectId,
        stateId,
        mode,
        ...(guidance.trim() ? { guidance: guidance.trim() } : {}),
      });
      emitCharacterAssetsChanged(projectId, stateId);
      if (mountedRef.current) onClose();
      toast('已完成 Nano 真人质感精修（原图已保留，可随时还原）');
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : describeIpcError(failure);
      if (mountedRef.current && !message.includes('AGENT_CANCELLED')) setError(message);
    } finally {
      if (mountedRef.current) setRunning(false);
    }
  };

  const refineBatch = async (): Promise<void> => {
    if (running || readOnly || !agentApi?.refineSheet) return;
    setRunning(true);
    setError(null);
    cancelBatchRef.current = false;
    try {
      const api = window.hairuiboAPI;
      const targets: { id: string; name: string }[] = [];
      let totalWithSheet = 0;
      for (const item of states) {
        const refs = referencesFrom(
          await api.queryCharacterStateReferences({ projectId, stateId: item.id }),
        );
        const turnRef = refs.find((ref) => ref.role === 'TURNAROUND');
        if (!turnRef) continue;
        totalWithSheet++;
        if (skipRefined) {
          try {
            const asset = await api.getAsset({ projectId, assetId: turnRef.assetId });
            if (isNanoRefinedAssetName(asset.name)) continue;
          } catch {
            /* keep candidate if asset name lookup fails */
          }
        }
        targets.push(item);
      }
      if (!mountedRef.current) return;
      if (!totalWithSheet) {
        setError('当前角色暂无可精修的四视图总图。');
        return;
      }
      if (!targets.length) {
        setError('当前角色全部造型均已完成 Nano 去噪，无需重复精修（关闭“跳过已去噪”开关可重新精修）。');
        return;
      }
      let completed = 0;
      for (let i = 0; i < targets.length; i++) {
        if (cancelBatchRef.current || !mountedRef.current) break;
        const item = targets[i]!;
        setBatchProgress({ done: i, total: targets.length, label: item.name });
        await agentApi.refineSheet({
          projectId,
          stateId: item.id,
          mode,
          ...(guidance.trim() ? { guidance: guidance.trim() } : {}),
        });
        emitCharacterAssetsChanged(projectId, item.id);
        completed++;
      }
      if (mountedRef.current) onClose();
      toast(
        cancelBatchRef.current
          ? `已停止批量精修（已完成 ${completed}/${targets.length} 套）`
          : `已完成本角色全部 ${completed} 套造型的 Nano 真人精修`,
      );
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : describeIpcError(failure);
      if (mountedRef.current && !message.includes('AGENT_CANCELLED')) setError(message);
    } finally {
      if (mountedRef.current) {
        setBatchProgress(null);
        setRunning(false);
      }
    }
  };

  const revertCurrent = async (): Promise<void> => {
    if (running || readOnly || !agentApi?.revertRefinedSheet) return;
    setRunning(true);
    setError(null);
    try {
      await agentApi.revertRefinedSheet(projectId, stateId);
      emitCharacterAssetsChanged(projectId, stateId);
      if (mountedRef.current) onClose();
      toast('已还原为精修前的原始四视图');
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : describeIpcError(failure);
      if (mountedRef.current) setError(message);
    } finally {
      if (mountedRef.current) setRunning(false);
    }
  };

  return (
    <Dialog
      title="Nano 真人质感精修"
      wide
      dismissible
      boxClass="nano-refine-dialog"
      dataOdId="nano-refine-dialog"
      onClose={handleClose}
      footer={
        <>
          <button
            type="button"
            className="btn btn-secondary nano-refine-foot-close"
            onClick={handleClose}
          >
            {running ? '停止并关闭' : '关闭'}
          </button>
          {states.length > 1 && (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={running || readOnly || !cliAvailable}
              onClick={() => void refineBatch()}
            >
              {skipRefined ? '批量精修未去噪' : '批量精修全部'}
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary"
            disabled={running || readOnly || !cliAvailable}
            onClick={() => void refineCurrent()}
          >
            {running && !batchProgress
              ? '精修中…'
              : isRefined
                ? '重新精修当前'
                : '精修当前造型'}
          </button>
        </>
      }
    >
      <div className="nano-refine-status">
        <div className="nano-refine-status-info">
          <div className="nano-refine-status-row">
            <b>{lookName ?? '当前造型'}</b>
            <span className={`character-sheet-badge${isRefined ? ' ok' : ''}`}>
              {isRefined ? '已 Nano 去噪' : '待去噪（底图）'}
            </span>
          </div>
          <span className="nano-refine-status-sub">
            使用本机 Antigravity Nano · 锁定不扣 G1 积分 · 原图保留可随时还原
          </span>
        </div>
        {isRefined && agentApi?.revertRefinedSheet && (
          <button
            type="button"
            className="btn btn-secondary sm"
            disabled={running || readOnly}
            onClick={() => void revertCurrent()}
          >
            还原原图
          </button>
        )}
      </div>
      {!cliAvailable && (
        <div className="pstate bad" role="alert">
          未检测到本机 Antigravity CLI（agy），请先安装并登录后再试。
        </div>
      )}
      <div className="field">
        <label htmlFor="nano-refine-mode">精修模式</label>
        <div className="select-wrap">
          <select
            id="nano-refine-mode"
            className="select"
            aria-label="精修模式"
            value={mode}
            disabled={running || readOnly}
            onChange={(event) => {
              const nextMode = event.target.value as NanoRefineMode;
              setMode(nextMode);
              updateSettings(autoAfterSheet, nextMode);
            }}
          >
            <option value="sheet_and_closeup">总图 + 高清面部特写（推荐，2 次 Nano，约 40 秒）</option>
            <option value="all_views">总图 + 全部 4 视角高清（5 次 Nano，约 90 秒）</option>
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor="nano-refine-guidance">补充精修要求（可选）</label>
        <textarea
          id="nano-refine-guidance"
          className="textarea nano-refine-textarea"
          aria-label="补充精修要求"
          rows={3}
          maxLength={2000}
          placeholder="例如：保持右颊小黑痣与眼周疲惫感，增强真实肌肤通透度"
          value={guidance}
          onChange={(event) => setGuidance(event.target.value)}
          disabled={running || readOnly}
        />
      </div>
      <div className="group nano-refine-options">
        <div className="item">
          <div className="t">
            <b>Codex 出底图后自动 Nano 精修</b>
            <small>生成底图后自动升级真人质感，无需切换助手</small>
          </div>
          <label className="switch">
            <input
              type="checkbox"
              aria-label="Codex 出底图后自动 Nano 精修"
              checked={autoAfterSheet}
              disabled={running || readOnly}
              onChange={(event) => {
                const checked = event.target.checked;
                setAutoAfterSheet(checked);
                updateSettings(checked, mode);
              }}
            />
            <i />
          </label>
        </div>
        {states.length > 1 && (
          <div className="item">
            <div className="t">
              <b>批量精修时跳过已去噪造型</b>
              <small>默认跳过已完成精修的造型，避免重复消耗额度</small>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                aria-label="批量精修时跳过已去噪造型"
                checked={skipRefined}
                disabled={running || readOnly}
                onChange={(event) => setSkipRefined(event.target.checked)}
              />
              <i />
            </label>
          </div>
        )}
      </div>
      {running && (
        <div className="three-view-progress" role="status" aria-live="polite">
          <span className="three-view-spinner" aria-hidden="true" />
          {batchProgress
            ? `正在精修 第 ${batchProgress.done + 1}/${batchProgress.total} 套：${batchProgress.label}…`
            : '正在调用本机 Antigravity Nano 进行电影定妆质感精修…'}
        </div>
      )}
      {error && (
        <div className="pstate bad" role="alert">
          {error}
        </div>
      )}
    </Dialog>
  );
}
