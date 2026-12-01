/**
 * U3 of the 工作流: centers on the docked AI Assistant hero workspace with a live companion rail
 * (Colab login/compute, ComfyUI workflow management & import, live task progress preview) plus
 * dedicated subviews for 任务中心, Colab 算力, 助手设置, 工作流导出, 工作流模板, and 导出记录.
 */
import { useCallback, useEffect, useState } from 'react';
import type { WorkflowRecordView } from '@hairuibo/ipc-contracts';
import type { CodexView } from '../../shared/codex';
import { ASSISTANT_COMPOSE_EVENT, type AssistantComposeDetail } from '../codex/assistant-compose';
import { registerAssistantDock } from '../codex/assistant-dock';
import { Icon } from '../shell/Icon';
import { ASSISTANT_PROVIDER_EVENT, readDefaultAssistantProvider } from '../shell/shell-preferences';
import {
  ImportPickDialog,
  ImportResultDialog,
  MatrixDialog,
  RecordDialog,
  SavedDialog,
  SkipsDialog,
  SourceDialog,
  TemplateDetailDialog,
  TemplatePickDialog,
  TreeDialog,
} from './dialogs';
import { ExportView } from './ExportView';
import type { ExportDialog } from './ExportView';
import { RecordsView } from './RecordsView';
import { TemplatesView } from './TemplatesView';
import { WorkflowAssistantSettingsView } from './WorkflowAssistantSettingsView';
import { WorkflowColabView } from './WorkflowColabView';
import { WorkflowWorkbenchRail } from './WorkflowWorkbenchRail';
import { inspectionKey, useWorkflow } from './WorkflowProvider';
import { TaskCenter } from './TaskCenter';
import './workflow-design.css';

interface ImportRequest {
  readonly templateId: string | null;
}

const SIDE_DOCK_STORAGE_KEY = 'hairuibo.workflow.sideDockOpen';

function readInitialSideDockOpen(): boolean {
  try {
    return window.localStorage?.getItem(SIDE_DOCK_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function WorkflowU3(): React.ReactElement {
  const { active, state, store, view, setView, navigate, readOnly, inspections, preparation } =
    useWorkflow();
  const [sideDockOpen, setSideDockOpen] = useState(readInitialSideDockOpen);
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [assistantStatus, setAssistantStatus] = useState<CodexView['status']>('disconnected');
  const [dockElement, setDockElement] = useState<HTMLDivElement | null>(null);
  const bindDockHost = useCallback((element: HTMLDivElement | null) => {
    setDockElement(element);
  }, []);
  useEffect(() => {
    registerAssistantDock(dockElement);
    return () => registerAssistantDock(null);
  }, [dockElement]);

  const setSideDockPersisted = useCallback((updater: boolean | ((prev: boolean) => boolean)) => {
    setSideDockOpen((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      try {
        window.localStorage?.setItem(SIDE_DOCK_STORAGE_KEY, next ? 'true' : 'false');
      } catch {
        /* Local UI preference is optional. */
      }
      return next;
    });
  }, []);

  const [assistantProvider, setAssistantProvider] = useState(readDefaultAssistantProvider);
  useEffect(() => {
    const sync = (): void => setAssistantProvider(readDefaultAssistantProvider());
    window.addEventListener(ASSISTANT_PROVIDER_EVENT, sync);
    return () => window.removeEventListener(ASSISTANT_PROVIDER_EVENT, sync);
  }, []);
  useEffect(() => {
    const api = assistantProvider === 'ollama' ? window.hairuiboOllama
      : assistantProvider === 'gemini' ? window.hairuiboGemini : window.hairuiboCodex;
    if (typeof api?.read !== 'function') return undefined;
    let alive = true;
    void api
      .read()
      .then((next) => {
        if (alive) setAssistantStatus(next.status);
      })
      .catch(() => undefined);
    const off = api.onChanged?.((next) => {
      if (alive) setAssistantStatus(next.status);
    });
    return () => {
      alive = false;
      off?.();
    };
  }, [assistantProvider, view, sideDockOpen]);

  const [dialog, setDialog] = useState<ExportDialog | null>(null);
  const [importing, setImporting] = useState<ImportRequest | null>(null);
  const [record, setRecord] = useState<WorkflowRecordView | null>(null);
  const busy = store.busy;
  const project = state.project;
  const context = state.context;
  const isAssistantHero = view === 'assistant';
  const dockExpanded = isAssistantHero || sideDockOpen;
  const currentWork = preparation.work;

  useEffect(() => {
    if (!active || isAssistantHero) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'j') {
        event.preventDefault();
        setSideDockPersisted((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, isAssistantHero, setSideDockPersisted]);

  useEffect(() => {
    if (isAssistantHero) return undefined;
    const scopeId = state.project?.projectId;
    const onCompose = (event: Event): void => {
      const detail = (event as CustomEvent<Partial<AssistantComposeDetail>>).detail;
      if (detail?.text && (!scopeId || detail.projectId === scopeId)) {
        setSideDockPersisted(true);
      }
    };
    window.addEventListener(ASSISTANT_COMPOSE_EVENT, onCompose);
    return () => window.removeEventListener(ASSISTANT_COMPOSE_EVENT, onCompose);
  }, [isAssistantHero, state.project?.projectId, setSideDockPersisted]);

  const startImport = (templateId?: string): void => {
    setDialog(null);
    setImporting({ templateId: templateId ?? null });
  };
  const chooseFile = async (): Promise<void> => {
    await store.importFile(importing?.templateId ?? undefined);
    if (store.getState().imported?.importToken) setImporting(null);
  };
  const again = (item: WorkflowRecordView): void => {
    setView('export');
    if (project && item.selection.projectId === project.projectId) {
      void store.selectSource(item.selection);
    } else {
      setDialog('source');
    }
  };

  return (
    <div className="wf-workspace wf-has-dock">
      {!isAssistantHero && (
        <div key={view} className="wf-main-pane">
          {view === 'tasks' && <TaskCenter />}
          {view === 'colab' && <WorkflowColabView onOpenComfy={() => navigate('comfyui')} />}
          {view === 'assistant-settings' && <WorkflowAssistantSettingsView />}
          {view === 'export' && <ExportView open={setDialog} onImport={() => startImport()} />}
          {view === 'tpl' && (
            <TemplatesView onImport={startImport} onMatrix={() => setDialog('matrix')} />
          )}
          {view === 'rec' && <RecordsView onDetail={setRecord} onAgain={again} />}
        </div>
      )}

      <aside
        className={`wf-assistant-dock ${isAssistantHero ? 'is-hero' : sideDockOpen ? 'is-side' : 'is-side is-collapsed'}`}
        data-od-id="wf-assistant-dock"
        aria-label="工作流 AI 助手工作区"
        aria-hidden={!dockExpanded}
      >
        <div className="wf-assistant-dock-bar">
          {isAssistantHero ? (
            <>
              <div className="wf-hero-heading">
                <span className="wf-hero-mark" aria-hidden="true">
                  <Icon name="chat" size={13} />
                </span>
                <span className="wf-assistant-dock-title">AI 助手工作台</span>
                {preparation.works.length > 0 ? (
                  <select
                    className="wf-hero-work-select"
                    aria-label="切换当前作品"
                    value={preparation.selectedWorkId || currentWork?.id || ''}
                    onChange={(event) => preparation.selectWork(event.target.value)}
                  >
                    {preparation.works.length > 1 && !preparation.selectedWorkId && !currentWork && (
                      <option value="">选择作品</option>
                    )}
                    {preparation.works.map((item) => (
                      <option key={item.id} value={item.id}>
                        《{item.title}》
                      </option>
                    ))}
                  </select>
                ) : (
                  currentWork && <span className="wf-head-pill">《{currentWork.title}》</span>
                )}
              </div>
              <div className="wf-hero-actions">
                <button
                  type="button"
                  className="wf-assistant-dock-toggle"
                  data-od-id="wf-rail-toggle"
                  title={railCollapsed ? '展开工作台概览' : '收起工作台概览'}
                  aria-label={railCollapsed ? '展开工作台概览' : '收起工作台概览'}
                  aria-expanded={!railCollapsed}
                  onClick={() => setRailCollapsed((prev) => !prev)}
                >
                  <Icon name="sidebar" size={15} />
                </button>
              </div>
            </>
          ) : (
            <>
              {sideDockOpen && (
                <div className="wf-side-dock-title">
                  <span className="wf-hero-mark" aria-hidden="true">
                    <Icon name="chat" size={13} />
                  </span>
                  <span className="wf-assistant-dock-title">AI 助手 · 随行调度</span>
                </div>
              )}
              {sideDockOpen && (
                <button
                  type="button"
                  className="wf-assistant-dock-toggle"
                  data-od-id="wf-assistant-dock-toggle"
                  title="收起 AI 助手（Ctrl+J）"
                  aria-label="收起 AI 助手"
                  aria-expanded={true}
                  onClick={() => setSideDockPersisted(false)}
                >
                  <Icon name="chevR" size={14} />
                </button>
              )}
            </>
          )}
        </div>
        <div
          ref={bindDockHost}
          className="wf-assistant-dock-host"
          data-od-id="wf-assistant-dock-host"
          hidden={!dockExpanded}
        />
      </aside>

      {!isAssistantHero && !sideDockOpen && (
        <button
          type="button"
          className="wf-assistant-fab"
          data-od-id="wf-assistant-dock-toggle"
          title="展开 AI 助手（Ctrl+J）"
          aria-label="展开 AI 助手"
          aria-expanded={false}
          onClick={() => setSideDockPersisted(true)}
        >
          <span className={`wf-assistant-fab-dot is-${assistantStatus}`} aria-hidden="true" />
          <Icon name="chat" size={14} />
          <span>
            AI 助手
            {assistantStatus === 'ready'
              ? ' · 已连接'
              : assistantStatus === 'running'
                ? ' · 执行中'
                : assistantStatus === 'connecting'
                  ? ' · 连接中'
                  : ''}
          </span>
          <kbd>Ctrl+J</kbd>
        </button>
      )}

      {isAssistantHero && !railCollapsed && (
        <aside className="wf-rail-pane" aria-label="工作台状态与管理">
          <WorkflowWorkbenchRail />
        </aside>
      )}

      {dialog === 'source' && context && project && (
        <SourceDialog
          catalog={context.catalog}
          projectId={project.projectId}
          initial={state.source?.selection ?? null}
          onClose={() => setDialog(null)}
          onConfirm={(selection) => {
            setDialog(null);
            void store.selectSource(selection);
          }}
        />
      )}
      {dialog === 'template' && context && (
        <TemplatePickDialog
          templates={context.templates}
          selected={state.templateIds}
          inspections={inspections}
          inspectionKey={inspectionKey}
          readOnly={readOnly}
          onClose={() => setDialog(null)}
          onImport={() => startImport()}
          onConfirm={(ids) => {
            setDialog(null);
            store.setTemplates(ids);
          }}
        />
      )}
      {dialog === 'matrix' && <MatrixDialog onClose={() => setDialog(null)} />}
      {dialog === 'tree' && <TreeDialog onClose={() => setDialog(null)} />}
      {dialog === 'skips' && state.source && (
        <SkipsDialog
          source={state.source}
          catalog={context?.catalog ?? null}
          onClose={() => setDialog(null)}
        />
      )}

      {importing && (
        <ImportPickDialog
          busy={busy}
          error={state.error}
          updating={importing.templateId !== null}
          onChoose={() => void chooseFile()}
          onClose={() => setImporting(null)}
        />
      )}
      {state.imported?.importToken && (
        <ImportResultDialog
          analysis={state.imported}
          busy={busy}
          error={state.error}
          onClose={() => store.dismissImport()}
          onSave={(choices, name) => void store.saveImport(choices, name)}
        />
      )}
      {state.savedTemplate && (
        <SavedDialog
          template={state.savedTemplate}
          onClose={() => store.dismissImport()}
          onUse={() => {
            const saved = state.savedTemplate;
            if (saved) store.setTemplates([saved.id]);
            store.dismissImport();
            setView('export');
          }}
          onView={() => {
            store.dismissImport();
            setView('tpl');
          }}
        />
      )}
      {state.inspection && (
        <TemplateDetailDialog
          inspection={state.inspection}
          onClose={() => store.dismissInspection()}
        />
      )}
      {record && (
        <RecordDialog
          record={record}
          catalog={context?.catalog ?? null}
          busy={busy}
          onClose={() => setRecord(null)}
          onOpen={(action) => void store.openRecord(record.id, action)}
        />
      )}
    </div>
  );
}
