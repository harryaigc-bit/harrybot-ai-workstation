/**
 * FACS Expression Authoring Workspace (U3 "表情设计工作台"). All user-facing text is Simplified Chinese.
 *
 * Entered from the Expression Library (U2): 新建表情 / 编辑 / 创建我的副本. It edits ONE in-memory draft
 * (see draft-model / draft-state); nothing is written until the user saves, and saving is one atomic
 * call to Main (`expressionAuthoringSave`).
 *
 * Draft safety: while the draft has unsaved edits, every way out asks 保存 / 不保存 / 取消 — the
 * 返回 button here, and (through the shell's leave guards) switching or closing the work and closing the
 * window or quitting. Saving is real (the same atomic save); a failed save keeps the user here.
 *
 * Read-only cases: a built-in seed is shown as a reference and can only be turned into a NEW user
 * draft ("创建我的副本"); a built-in row in the user store can be viewed but not saved.
 *
 * Canonical FACS is not ready: the workspace keeps `data-canonical-status="NOT_READY"` as internal
 * state and never presents AU information as official Canonical authority.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { FacsBuiltInExpressionDto } from '@hairuibo/ipc-contracts';
import { browserAuthoringApi } from './authoring-api';
import type { AuthoringApi } from './authoring-api';
import { AuthoringController } from './authoring-controller';
import { isDirty } from './draft-state';
import type { FacsCameraState, FacsWorkspaceSnapshot } from '../ui-contract/types';
import { AuthoringPreview } from './AuthoringPreview';
import type { AuthoringTarget } from './authoring-target';
import { AuthoringMessages, AuthoringTopBar } from './AuthoringToolbar';
import { EMPTY_PERFORMANCE, listDescriptors } from './draft-model';
import { NoopFacialPreviewDriver } from './facial-preview-driver';
import { useAvoidZoneRef } from '../../codex/assistant-dock';
import type { FacialPreviewDriver } from './facial-preview-driver';
import { ActiveAuAccordion, AuSelectorPanel, InfoPanel, PhaseStrip } from './panels';
import type { CatalogState } from './panels';
import { Dialog } from '../../shell/Dialog';
import { createUnsavedSource } from '../../shell/exit-coordinator';
import { registerLeaveGuard } from '../../shell/leave-guards';
import { createAuKnowledgePort, mergeAuthoringCatalog } from '../ui-contract/au-knowledge-port';
import {
  buildAuthoringStatusViewModel,
  buildAuthoringToolbarViewModel,
  createToolbarCommands,
} from '../ui-contract/authoring-view-models';
import { resolveProductionCapabilities } from '../ui-contract/production-capabilities';
import './authoring.css';

export type { AuthoringTarget };

export interface ExpressionAuthoringWorkspaceProps {
  readonly initialSession?: FacsWorkspaceSnapshot;
  readonly onSessionChange?: (session: FacsWorkspaceSnapshot) => void;
  readonly target: AuthoringTarget;
  readonly api?: AuthoringApi;
  readonly driver?: FacialPreviewDriver;
  /** Reports the DIRTY/ERROR state so the shell can guard navigation away from unsaved edits. */
  readonly onDirtyChange?: (dirty: boolean) => void;
  /** Filled with the workspace's own 保存 / 不保存 / 取消 question: the host asks it before it replaces the draft. */
  readonly leaveRef?: React.MutableRefObject<(() => Promise<boolean>) | null>;
  /** The host's own controls for the top bar (open / new expression). */
  readonly toolbarExtras?: React.ReactNode;
  /** Called after a successful save with the persisted expression id. */
  readonly onSaved?: (id: string) => void;
  /** Back to the Expression Library. */
  readonly onClose: () => void;
  /**
   * The user chose 不保存 for the open draft (the workspace is about to go away): the owner must forget
   * any session it kept for it, so the discarded edits can never come back.
   */
  readonly onDiscard?: () => void;
  /** Test seam for the F01 preview (keeps WebGL out of jsdom). */
  readonly renderHead?: React.ComponentProps<typeof AuthoringPreview>['renderHead'];
}

function useAuCatalog(api: AuthoringApi): CatalogState {
  const [catalog, setCatalog] = useState<CatalogState>({ status: 'loading' });
  useEffect(() => {
    let active = true;
    createAuKnowledgePort(api)
      .listAUs({ withRegions: true })
      .then((result) => {
        if (!active) return;
        setCatalog(
          result.ok
            ? {
                status: 'ready',
                entries: mergeAuthoringCatalog(result.data),
              }
            : { status: 'unavailable' },
        );
      })
      .catch(() => {
        if (active) setCatalog({ status: 'unavailable' });
      });
    return () => {
      active = false;
    };
  }, [api]);
  return catalog;
}

type AuthoringOrigin = 'new' | 'user' | 'builtin-seed' | 'builtin-row';
type LeaveDecision = 'save' | 'discard' | 'cancel';

function originLabel(origin: AuthoringOrigin): string {
  switch (origin) {
    case 'new':
      return '新表情';
    case 'user':
      return '用户表情';
    case 'builtin-seed':
    case 'builtin-row':
      return '系统表情 · 只读';
  }
}

function identityText(origin: AuthoringOrigin): string {
  switch (origin) {
    case 'new':
      return '新的自建表情（尚未保存）';
    case 'user':
      return '自建表情';
    case 'builtin-seed':
    case 'builtin-row':
      return '系统内置表情 — 只读';
  }
}

export function ExpressionAuthoringWorkspace({
  target,
  api = browserAuthoringApi,
  driver,
  onDirtyChange,
  toolbarExtras,
  leaveRef,
  onSaved,
  onClose,
  onDiscard,
  renderHead,
  initialSession,
  onSessionChange,
}: ExpressionAuthoringWorkspaceProps): React.ReactElement {
  const controller = useMemo(() => new AuthoringController(api), [api]);
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);
  const [leaveAsk, setLeaveAsk] = useState<{
    readonly resolve: (decision: LeaveDecision) => void;
  } | null>(null);
  const [leaveSaving, setLeaveSaving] = useState(false);
  const [tab, setTab] = useState<'au' | 'info'>('au');
  const [focusViewport, setFocusViewport] = useState(false);
  const cameraRef = useRef<FacsCameraState | null>(initialSession?.cameraState ?? null);
  const restoredSession = useRef(initialSession);
  // set when the user chose 不保存: from then on nothing may report this draft's state to the owner again
  // (the head preview reports its camera while it is torn down, which would revive the discarded session)
  const discardedRef = useRef(false);
  const sessionCallback = useRef(onSessionChange);
  sessionCallback.current = onSessionChange;
  const sessionRef = useRef<FacsWorkspaceSnapshot | null>(null);
  const { workspace: sessionWorkspace, ui: sessionUi, load: sessionLoad } = snapshot;
  useEffect(() => {
    if (discardedRef.current) return;
    const session: FacsWorkspaceSnapshot = {
      version: 1,
      workspace: sessionWorkspace,
      selectedAU: sessionUi.selectedAuCode,
      selectedPhase:
        sessionWorkspace.draft.mode === 'DYNAMIC' &&
        sessionWorkspace.draft.phases.some((p) => p.phaseType === sessionUi.activePhase)
          ? sessionUi.activePhase
          : null,
      cameraState: cameraRef.current,
      dirty: isDirty(sessionWorkspace),
      loading: sessionLoad.status === 'loading',
      error:
        sessionLoad.status === 'error'
          ? { code: 'FACS_WORKSPACE_LOAD', message: sessionLoad.message }
          : null,
    };
    sessionRef.current = session;
    sessionCallback.current?.(structuredClone(session));
  }, [sessionWorkspace, sessionUi.selectedAuCode, sessionUi.activePhase, sessionLoad]);
  const cameraChanged = (camera: FacsCameraState): void => {
    cameraRef.current = camera;
    if (discardedRef.current) return;
    if (sessionRef.current) {
      sessionRef.current = { ...sessionRef.current, cameraState: camera };
      sessionCallback.current?.(structuredClone(sessionRef.current));
    }
  };
  const catalog = useAuCatalog(api);
  const fallbackDriver = useMemo(() => new NoopFacialPreviewDriver(), []);
  const activeDriver = driver ?? fallbackDriver;
  const capabilities = useMemo(
    () => resolveProductionCapabilities({ driver: activeDriver, authoringApi: api }),
    [activeDriver, api],
  );

  const { workspace, ui, load, reference, skippedDescriptors } = snapshot;
  const draft = workspace.draft;
  const toolbar = buildAuthoringToolbarViewModel(snapshot, capabilities);
  const status = buildAuthoringStatusViewModel(snapshot);
  const readOnly = toolbar.readonly;
  const dirty = toolbar.dirty;

  // ---- load the target ----
  // Keyed by VALUE: a parent re-render that builds an equal target object must not reload
  // (and thereby discard) the draft.
  const targetRef = useRef(target);
  targetRef.current = target;
  const targetKey = `${target.kind}:${target.kind === 'new' ? '' : target.id}`;
  useEffect(() => {
    // A session restored after a page switch keeps its draft; interrupted / error loads are retried and
    // system references are refreshed so the user-copy action still has its authoritative seed.
    const saved = restoredSession.current;
    restoredSession.current = undefined;
    if (saved && !saved.loading && !saved.error && saved.workspace.origin.kind !== 'builtin-seed') {
      controller.restore(saved);
    } else {
      controller.loadTarget(targetRef.current);
    }
    return () => {
      controller.cancelLoad();
    };
  }, [controller, targetKey]);

  // ---- dirty reporting for the shell's navigation guard ----
  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;
  useEffect(() => {
    onDirtyChangeRef.current?.(dirty || workspace.status === 'SAVING');
  }, [dirty, workspace.status]);
  useEffect(
    () => () => {
      onDirtyChangeRef.current?.(false);
    },
    [],
  );

  // ---- unsaved edits: the shell and the window must ask before they are lost ----
  const unsaved = useMemo(() => createUnsavedSource(), []);
  const unsavedNow = dirty || workspace.status === 'SAVING';
  const unsavedRef = useRef(unsavedNow);
  unsavedRef.current = unsavedNow;
  useEffect(() => {
    unsaved.setDirty(unsavedNow);
  }, [unsaved, unsavedNow]);
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;
  const onDiscardRef = useRef(onDiscard);
  onDiscardRef.current = onDiscard;
  useEffect(
    () => () => {
      unsaved.release();
      if (discardedRef.current) onDiscardRef.current?.();
    },
    [unsaved],
  );

  /**
   * Resolves true when the caller may leave: nothing to lose, the user chose 不保存, or 保存 succeeded.
   * Cancel, a refused save or a failed save keep the user here with the draft untouched.
   */
  const decideLeave = useCallback(async (): Promise<boolean> => {
    discardedRef.current = false;
    if (!unsavedRef.current) return true;
    const decision = await new Promise<LeaveDecision>((resolve) => {
      setLeaveAsk({ resolve });
    });
    if (decision === 'cancel') return false;
    if (decision === 'discard') {
      discardedRef.current = true;
      return true;
    }
    setLeaveSaving(true);
    try {
      const id = await controller.save();
      if (id === null) return false;
      onSavedRef.current?.(id);
      return true;
    } finally {
      setLeaveSaving(false);
    }
  }, [controller]);
  const decideLeaveRef = useRef(decideLeave);
  decideLeaveRef.current = decideLeave;
  useEffect(() => registerLeaveGuard(() => decideLeaveRef.current()), []);
  useEffect(() => {
    if (!leaveRef) return undefined;
    leaveRef.current = () => decideLeaveRef.current();
    return () => {
      leaveRef.current = null;
    };
  }, [leaveRef]);

  const paramAvoidRef = useAvoidZoneRef('facs-param-panel');

  const answerLeave = (decision: LeaveDecision): void => {
    const ask = leaveAsk;
    setLeaveAsk(null);
    ask?.resolve(decision);
  };

  const commands = createToolbarCommands(controller, {
    onBack: () => {
      void decideLeave().then((leave) => {
        if (leave) onClose();
      });
    },
    onSaved,
  });

  const loadNotice = load.status === 'loading' ? (
      <p className="loading fa-loadstate" data-testid="authoring-loading">
        正在加载表情…
      </p>
    ) : load.status === 'error' ? (
      <div className="fa-loadstate" data-testid="authoring-error">
        <p className="error" role="alert">
          {load.message}
        </p>
        <button type="button" className="nav-button" onClick={onClose}>
          返回表情库
        </button>
      </div>
    ) : null;

  const selectedAu = ui.selectedAuCode;
  const editedPhase =
    draft.mode === 'DYNAMIC'
      ? (draft.phases.find((p) => p.phaseType === ui.activePhase) ?? null)
      : null;
  const toggleAu = (code: string): string | null => {
    if (code === 'AU0') {
      for (const au of draft.aus) controller.removeAu(au.auNumber);
      for (const phase of draft.phases)
        for (const au of phase.aus) controller.removePhaseAu(phase.phaseType, au.auNumber);
      controller.setPerformance(EMPTY_PERFORMANCE);
      return null;
    }
    if (draft.aus.some((au) => au.auNumber === code)) {
      controller.removeAu(code);
      return null;
    }
    const error = controller.addAu(code);
    if (error === null) {
      setTab('au');
      return null;
    }
    return error === 'AU_DUPLICATE' ? `${code} 已经添加过了。` : '请输入类似 AU12 的编号。';
  };

  return (
    <>
    {loadNotice}
    <div
      style={load.status === 'ready' ? undefined : { display: 'none' }}
      className={`fa-workspace${focusViewport ? ' fa-focus-viewport' : ''}`}
      id="edit"
      data-testid={load.status === 'ready' ? 'authoring-workspace' : undefined}
      data-status={workspace.status}
      data-expression-mode={draft.mode}
      data-canonical-status="NOT_READY"
    >
      <AuthoringTopBar
        viewModel={toolbar}
        status={status}
        name={draft.name}
        originLabel={originLabel(toolbar.origin)}
        extras={toolbarExtras}
        onName={(name) => {
          controller.patchFields({ name });
        }}
        onBack={commands.onBack}
        onSave={commands.onSave}
        onReset={() => {
          if (dirty) setPendingLeave(() => () => controller.reset());
          else controller.reset();
        }}
        onCreateCopy={commands.onCreateCopy}
      />

      <AuSelectorPanel
        catalog={catalog}
        aus={draft.aus}
        selected={selectedAu}
        readOnly={readOnly}
        onToggle={toggleAu}
        onSelect={(code) => {
          setTab('au');
          controller.selectAu(code);
        }}
        onRemove={(code) => {
          controller.removeAu(code);
        }}
      />

      <div className="stage-cell">
        <AuthoringPreview
          draft={draft}
          title={draft.name}
          phase={draft.mode === 'DYNAMIC' ? ui.activePhase : null}
          selectedAu={selectedAu}
          driver={activeDriver}
          onStatusChange={(next) => {
            controller.setPreviewStatus(next);
          }}
          renderHead={renderHead}
          initialCameraState={initialSession?.cameraState}
          onCameraStateChange={cameraChanged}
        />
        <AuthoringMessages status={status} />
        <button
          type="button"
          className="fa-viewport-focus"
          aria-pressed={focusViewport}
          onClick={() => setFocusViewport((focused) => !focused)}
        >
          {focusViewport ? '显示面板' : '专注视口'}
        </button>
      </div>

      <aside
        ref={paramAvoidRef}
        className="panel pr"
        data-od-id="param-panel"
        aria-label="参数面板"
      >
        {reference !== null ? (
          <div className="pscroll">
            <BuiltInReference view={reference} skipped={skippedDescriptors} />
            <InfoPanel
              draft={draft}
              readOnly
              identity={identityText(toolbar.origin)}
              onChange={() => undefined}
              onPerformance={() => undefined}
              onActingNotes={() => undefined}
            />
          </div>
        ) : (
          <>
            <div className="tabs" role="tablist">
              <button
                type="button"
                role="tab"
                data-testid="tab-au"
                aria-selected={tab === 'au'}
                onClick={() => {
                  setTab('au');
                }}
              >
                已选动作 <span className="mono">{draft.aus.length}</span>
              </button>
              <button
                type="button"
                role="tab"
                data-testid="tab-info"
                aria-selected={tab === 'info'}
                onClick={() => {
                  setTab('info');
                }}
              >
                表情信息
              </button>
            </div>
            <div className="pscroll">
              {tab === 'au' ? (
                <ActiveAuAccordion
                  draft={draft}
                  catalog={catalog}
                  selected={selectedAu}
                  readOnly={readOnly}
                  phase={editedPhase}
                  onSelect={(code) => {
                    controller.selectAu(code);
                  }}
                  onToggle={(code, enabled) => {
                    controller.setAuEnabled(code, enabled);
                  }}
                  onRemove={(code) => {
                    controller.removeAu(code);
                  }}
                  onUpdate={(code, patch) => {
                    controller.updateAu(code, patch);
                  }}
                  onUpdatePhaseAu={(code, patch) => {
                    if (editedPhase === null) return;
                    if (!editedPhase.aus.some((au) => au.auNumber === code))
                      controller.addPhaseAu(editedPhase.phaseType, code);
                    controller.updatePhaseAu(editedPhase.phaseType, code, patch);
                  }}
                  onResetPhaseAu={(code) => {
                    if (editedPhase !== null) controller.removePhaseAu(editedPhase.phaseType, code);
                  }}
                />
              ) : (
                <InfoPanel
                  draft={draft}
                  readOnly={readOnly}
                  identity={identityText(toolbar.origin)}
                  onChange={(patch) => {
                    controller.patchFields(patch);
                  }}
                  onPerformance={(patch) => {
                    controller.setPerformance(patch);
                  }}
                  onActingNotes={(value) => {
                    controller.setActingNotes(value);
                  }}
                />
              )}
            </div>
          </>
        )}
      </aside>

      <PhaseStrip
        draft={draft}
        selectedPhase={ui.activePhase}
        readOnly={readOnly}
        onMode={(mode) => {
          controller.setMode(mode);
        }}
        onSelectPhase={(phase) => {
          controller.selectPhase(phase);
        }}
        onAddPhase={(phase) => {
          controller.addPhase(phase);
        }}
        onRemovePhase={(phase) => {
          controller.removePhase(phase);
        }}
        onUpdatePhase={(phase, patch) => {
          controller.updatePhase(phase, patch);
        }}
      />

      {pendingLeave !== null && (
        <div
          className="fa-dialog-backdrop"
          data-testid="discard-dialog"
          role="dialog"
          aria-modal="true"
          aria-label="放弃修改"
        >
          <div className="fa-dialog">
            <p>重置会放弃所有未保存的修改，要继续吗？</p>
            <div className="fa-row">
              <button
                type="button"
                className="nav-button fa-primary"
                data-testid="discard-confirm"
                onClick={() => {
                  const action = pendingLeave;
                  setPendingLeave(null);
                  action();
                }}
              >
                放弃修改
              </button>
              <button
                type="button"
                className="nav-button"
                data-testid="discard-cancel"
                onClick={() => {
                  setPendingLeave(null);
                }}
              >
                取消
              </button>
            </div>
          </div>
        </div>
      )}
      {leaveAsk !== null && (
        <Dialog
          title="要保存对这个表情所做的更改吗？"
          lead="如果不保存，这些更改会丢失。"
          dataOdId="facs-leave-dialog"
          busy={leaveSaving}
          onClose={() => {
            answerLeave('cancel');
          }}
          footer={
            <>
              <button
                type="button"
                className="btn btn-ghost"
                data-testid="leave-cancel"
                disabled={leaveSaving}
                onClick={() => {
                  answerLeave('cancel');
                }}
              >
                取消
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                data-testid="leave-discard"
                disabled={leaveSaving}
                onClick={() => {
                  answerLeave('discard');
                }}
              >
                不保存
              </button>
              <button
                type="button"
                className="btn btn-primary"
                data-testid="leave-save"
                disabled={leaveSaving}
                onClick={() => {
                  answerLeave('save');
                }}
              >
                保存
              </button>
            </>
          }
        >
          <p className="note" data-testid="leave-note">
            「{draft.name.trim() === '' ? '未命名表情' : draft.name}」有尚未保存的修改。
          </p>
        </Dialog>
      )}
    </div>
    </>
  );
}

/** Read-only summary of a built-in seed (plain descriptors — no intensities are invented). */
function BuiltInReference({
  view,
  skipped,
}: {
  readonly view: FacsBuiltInExpressionDto;
  readonly skipped: readonly string[];
}): React.ReactElement {
  const list = (key: string): string[] => listDescriptors(view.facial, key);
  const meaning = view.semantic?.['literalMeaning'];
  return (
    <section className="fa-reference" data-testid="builtin-reference" aria-label="系统表情参考">
      <h3>系统表情参考</h3>
      <p>
        <strong>{view.name['zh'] ?? view.name['en'] ?? view.id}</strong>
      </p>
      {typeof meaning === 'string' && <p className="fa-muted">{meaning}</p>}
      <p>主要 AU：{list('primaryAUs').join('、') || '—'}</p>
      <p>可选 AU：{list('optionalAUs').join('、') || '—'}</p>
      {skipped.length > 0 && (
        <p className="fa-muted" data-testid="skipped-descriptors">
          未复制（不是单个 AU）：{skipped.join('、')}
        </p>
      )}
      <p className="fa-muted">
        系统内置表情不能直接编辑。创建我的副本后，可以设置强度并保存你自己的版本。
      </p>
    </section>
  );
}

export default ExpressionAuthoringWorkspace;
