/**
 * The React part of the ComfyUI overlay: the unified panel (工作流管理 / 生成任务) and the transient
 * status chip shown while the panel is closed. The ball itself (drag, keyboard, frame) stays in
 * overlay.ts; this component reads where the ball is and lays itself out around it.
 */
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { Icon } from '../../shell/Icon';
import type { ExecutionStore } from '../../execution/execution-store';
import type { ColabStore } from '../colab-store';
import type { ImportController } from '../import-controller';
import {
  BALL_GAP,
  BALL_SIZE,
  SUCCESS_AUTO_CLOSE_MS,
  ballSide,
  placePanel,
  progressTitle,
  resultTitle,
} from '../overlay-model';
import type { OverlayUiStore, PanelTab } from '../ui-store';
import { ColabTab } from './ColabTab';
import { TasksTab } from './TasksTab';
import { WorkflowTab } from './WorkflowTab';
import { activeCount } from './format';
import './panel-design.css';

const NOTE_MILLISECONDS = 3000;

export interface OverlayAppProps {
  readonly ui: OverlayUiStore;
  readonly controller: ImportController;
  readonly tasks: ExecutionStore;
  readonly colab: ColabStore;
  readonly onClose: () => void;
  readonly onTab: (tab: PanelTab) => void;
  /** Called after every commit so the frame of the overlay view can follow what is drawn. */
  readonly onLayout: () => void;
}

export function OverlayApp({
  ui: uiStore,
  controller,
  tasks,
  colab,
  onClose,
  onTab,
  onLayout,
}: OverlayAppProps): React.ReactElement {
  const ui = useSyncExternalStore(uiStore.subscribe, uiStore.getState, uiStore.getState);
  const imported = useSyncExternalStore(
    controller.subscribe,
    controller.getState,
    controller.getState,
  );
  const taskState = useSyncExternalStore(tasks.subscribe, tasks.getState, tasks.getState);
  const colabState = useSyncExternalStore(colab.subscribe, colab.getState, colab.getState);
  const pendingAutoCloseRef = useRef(false);

  useEffect(() => colab.listen(), [colab]);

  useEffect(() => {
    if (ui.open && ui.tab === 'colab') void colab.ensureLoaded();
  }, [ui.open, ui.tab, colab]);

  const colabView = colabState.view;
  const connStatus = ui.context?.connection.status;
  useEffect(() => {
    if (!ui.open || colabView?.stage === 'ERROR') {
      pendingAutoCloseRef.current = false;
      return;
    }
    if (colabView?.stage === 'CONNECTING_MIRROR') {
      pendingAutoCloseRef.current = true;
    }
    if (pendingAutoCloseRef.current && connStatus === 'CONNECTED' && colabView?.tunnel.active) {
      pendingAutoCloseRef.current = false;
      onClose();
    }
  }, [ui.open, colabView?.stage, colabView?.tunnel.active, connStatus, onClose]);

  // The task list is read (and kept fresh) only while the panel is open.
  useEffect(() => {
    if (!ui.open) return undefined;
    void tasks.init();
    return () => tasks.dispose();
  }, [ui.open, tasks]);

  useEffect(() => {
    if (!ui.open) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      if (ui.tab === 'gen' && tasks.getState().detail) tasks.closeDetail();
      else onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [ui.open, ui.tab, tasks, onClose]);

  // A finished import is shown briefly as a chip; a note disappears sooner.
  useEffect(() => {
    if (ui.open) return undefined;
    const timer =
      imported.note !== null
        ? setTimeout(() => controller.dismiss(), NOTE_MILLISECONDS)
        : imported.result?.status === 'SUCCEEDED'
          ? setTimeout(() => controller.dismiss(), SUCCESS_AUTO_CLOSE_MS)
          : null;
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [ui.open, imported.note, imported.result, controller]);

  useLayoutEffect(() => {
    onLayout();
  });

  const { ball, frame, context } = ui;
  if (!ball || !context) return <></>;
  const u3 = context.u3;

  if (ui.open) {
    const rect = placePanel(ball, u3);
    const active = activeCount(taskState.tasks);
    return (
      <section
        className="pnl"
        role="dialog"
        aria-modal="false"
        aria-label="工作流与生成任务"
        data-od-id="unified-panel"
        style={{
          left: rect.x - frame.x,
          top: rect.y - frame.y,
          width: rect.width,
          height: rect.height,
        }}
      >
        <header className="pnl-h">
          <div className="seg" role="tablist" aria-label="面板分区">
            <button
              type="button"
              role="tab"
              aria-selected={ui.tab === 'wf'}
              aria-pressed={ui.tab === 'wf'}
              data-dom="wf"
              data-od-id="panel-tab-workflow"
              onClick={() => onTab('wf')}
            >
              工作流管理
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={ui.tab === 'gen'}
              aria-pressed={ui.tab === 'gen'}
              data-dom="gen"
              data-od-id="panel-tab-tasks"
              onClick={() => onTab('gen')}
            >
              生成任务
              {active > 0 && (
                <span className="cnt" title={`${active} 个任务进行中`}>
                  {active}
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={ui.tab === 'colab'}
              aria-pressed={ui.tab === 'colab'}
              data-dom="colab"
              data-od-id="panel-tab-colab"
              onClick={() => onTab('colab')}
            >
              Colab 算力
              {colabView?.tunnel.active && (
                <span className="colab-tab-dot on" title="Colab 隧道已连接" />
              )}
              {!colabView?.tunnel.active && colabView?.busy && (
                <span className="colab-tab-dot busy" title="Colab 正在处理" />
              )}
            </button>
          </div>
          <button
            type="button"
            className="xbtn"
            aria-label="关闭面板"
            data-od-id="panel-close"
            onClick={onClose}
          >
            <Icon name="close" size={16} />
          </button>
        </header>
        <div className="pnl-b">
          {ui.tab === 'wf' ? (
            <WorkflowTab ui={ui} controller={controller} />
          ) : ui.tab === 'gen' ? (
            <TasksTab store={tasks} />
          ) : (
            <ColabTab store={colab} />
          )}
        </div>
      </section>
    );
  }

  const { run, result, note } = imported;
  if (!run && !result && note === null) return <></>;
  const side = ballSide(ball, u3);
  const top = ball.y + (BALL_SIZE - 36) / 2 - frame.y;
  const anchor =
    side === 'left'
      ? { right: frame.x + frame.width - (ball.x - BALL_GAP) }
      : { left: ball.x + BALL_SIZE + BALL_GAP - frame.x };
  const status = result ? (result.status === 'CANCELLED' ? 'FAILED' : result.status) : null;
  return (
    <div
      className="ovp-chip"
      role="status"
      aria-live="polite"
      data-od-id="panel-chip"
      style={{ top, ...anchor, maxWidth: Math.max(0, u3.width - 2 * 16 - BALL_SIZE - BALL_GAP) }}
    >
      {run ? (
        <>
          <span className="spin sm" />
          <span>{run.progress ? progressTitle(run.progress) : '准备导入…'}</span>
          {run.progress !== null && run.progress.step !== 'PREPARING' && (
            <button type="button" className="lk" onClick={() => controller.cancel()}>
              取消导入
            </button>
          )}
        </>
      ) : note !== null ? (
        <>
          <Icon name="alert" size={14} />
          <span>{note}</span>
        </>
      ) : (
        status && (
          <>
            <Icon name={status === 'SUCCEEDED' ? 'check' : 'alert'} size={14} />
            <span>{resultTitle(status)}</span>
            <button
              type="button"
              className="lk"
              data-chip-open
              onClick={() => {
                onTab('wf');
                uiStore.set({ open: true, tab: 'wf' });
              }}
            >
              查看
            </button>
          </>
        )
      )}
    </div>
  );
}
