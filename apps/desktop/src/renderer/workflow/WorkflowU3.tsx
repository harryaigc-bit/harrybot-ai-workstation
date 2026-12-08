import { useCallback, useEffect, useMemo, useState } from 'react';
import type { WorkflowRecordView } from '@hairuibo/ipc-contracts';
import type { AgentStatus } from '../../shared/agent';
import type { CodexView } from '../../shared/codex';
import type { GeminiRunStatus } from '../../shared/gemini-creative-run';
import { ASSISTANT_COMPOSE_EVENT, requestAssistantCompose, type AssistantComposeDetail } from '../codex/assistant-compose';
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
import type { ExportDialog } from './ExportView';
import { CreativeAutoDialog, creativeDriverOptions } from './CreativeAutoDialog';
import { GeminiMcpPanel, useGeminiActivity } from './GeminiMcpProgress';
import { SopCommandCenter } from './SopCommandCenter';
import { SOP_STAGE_DEFS, stageSuggestions } from './sop-stages';
import { TaskCenter } from './TaskCenter';
import { WorkflowComfyView } from './WorkflowComfyView';
import { WorkflowResourcesView } from './WorkflowResourcesView';
import { inspectionKey, useWorkflow } from './WorkflowProvider';
import './workflow-design.css';
import './workflow-deck.css';
interface ImportRequest {
  readonly templateId: string | null;
}
const SIDE_DOCK_STORAGE_KEY = 'hairuibo.workflow.sideDockOpen.v2';
function readInitialSideDockOpen(): boolean {
  try {
    return window.localStorage?.getItem(SIDE_DOCK_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
}
export function WorkflowU3(): React.ReactElement {
  const {
    active,
    state,
    store,
    view,
    setView,
    readOnly,
    inspections,
    preparation,
    selectedSopStageId,
  } = useWorkflow();
  const mcp = useGeminiActivity(active);
  const agentApi = window.hairuiboAgent;
  const [agentStatus, setAgentStatus] = useState<AgentStatus | null>(null);
  const [autoDialog, setAutoDialog] = useState<{ projectId: string; job?: GeminiRunStatus }>();
  const [sideDockOpen, setSideDockOpen] = useState(readInitialSideDockOpen);
  const [assistantStatus, setAssistantStatus] = useState<CodexView['status']>('disconnected');
  const [dockElement, setDockElement] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!active || !agentApi?.status) return undefined;
    let alive = true;
    const loadStatus = (): void => {
      void agentApi.status().then((next) => {
        if (alive) setAgentStatus(next);
      }).catch(() => undefined);
    };
    loadStatus();
    const off = agentApi.onSettingsChanged?.(loadStatus);
    return () => {
      alive = false;
      off?.();
    };
  }, [active, agentApi, state.project?.projectId]);
  const driverOptions = useMemo(() => creativeDriverOptions(agentStatus), [agentStatus]);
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
  const currentWork = preparation.work;
  useEffect(() => {
    if (!active) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'j') {
        event.preventDefault();
        setSideDockPersisted((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, setSideDockPersisted]);
  useEffect(() => {
    const scopeId = state.project?.projectId;
    const onCompose = (event: Event): void => {
      const detail = (event as CustomEvent<Partial<AssistantComposeDetail>>).detail;
      if (detail?.text && (!scopeId || detail.projectId === scopeId)) {
        setSideDockPersisted(true);
      }
    };
    window.addEventListener(ASSISTANT_COMPOSE_EVENT, onCompose);
    return () => window.removeEventListener(ASSISTANT_COMPOSE_EVENT, onCompose);
  }, [state.project?.projectId, setSideDockPersisted]);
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
  const activeStageId =
    selectedSopStageId ??
    currentWork?.sopEvidence?.earliestIncompleteSopStage ??
    'SOP-10';
  const activeStageDef = SOP_STAGE_DEFS.find((item) => item.id === activeStageId) ?? SOP_STAGE_DEFS[0]!;
  const activeStageMissing =
    currentWork?.sopEvidence?.stages.find((item) => item.id === activeStageDef.id)?.missingSlots ?? [];
  const dockSuggestions =
    view === 'overview' && currentWork && project
      ? stageSuggestions(activeStageDef, currentWork, activeStageMissing)
      : [];
  return (
    <div className="wf-workspace wf-has-dock">
      <div key={view} className="wf-main-pane">
        {view === 'overview' && (
          <SopCommandCenter
            activity={mcp}
            onOpenAutoDialog={(job) => {
              if (project) setAutoDialog({ projectId: project.projectId, job });
            }}
          />
        )}
        {view === 'mcp-log' && (
          <GeminiMcpPanel
            activity={mcp}
            onOpenAutoDialog={(job) => {
              if (project) setAutoDialog({ projectId: project.projectId, job });
            }}
          />
        )}
        {view === 'production' && <TaskCenter />}
        {view === 'resources' && <WorkflowResourcesView />}
        {view === 'comfy' && (
          <WorkflowComfyView
            onOpenDialog={setDialog}
            onStartImport={startImport}
            onDetailRecord={setRecord}
            onExportAgain={again}
          />
        )}
      </div>
      <aside
        className={`wf-assistant-dock ${sideDockOpen ? 'is-side' : 'is-side is-collapsed'}`}
        data-od-id="wf-assistant-dock"
        aria-label="工作流 AI 助手工作区"
        aria-hidden={!sideDockOpen}
      >
        <div className="wf-assistant-dock-bar">
          {sideDockOpen && (
            <div className="wf-side-dock-title">
              <span className="wf-hero-mark" aria-hidden="true">
                <Icon name="chat" size={13} />
              </span>
              <span className="wf-assistant-dock-title">AI 助手</span>
              {currentWork && <span className="wf-head-pill">《{currentWork.title}》</span>}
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
        </div>
        {sideDockOpen && dockSuggestions.length > 0 && project && (
          <div className="wf-dock-stage-ctx" data-od-id="wf-dock-stage-ctx">
            <div className="wf-dock-stage-ctx-card">
              <strong>
                已关联：{activeStageDef.id} {activeStageDef.shortLabel}
              </strong>
              点选流水线阶段，右侧助手同步带入缺项上下文
            </div>
            {dockSuggestions.map((item, idx) => (
              <button
                key={idx}
                type="button"
                className="wf-dock-sugg"
                onClick={() =>
                  requestAssistantCompose({
                    projectId: project.projectId,
                    text: item.prompt,
                    autoSend: false,
                  })
                }
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
        <div
          ref={bindDockHost}
          className="wf-assistant-dock-host"
          data-od-id="wf-assistant-dock-host"
          hidden={!sideDockOpen}
        />
      </aside>
      {!sideDockOpen && (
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
      {project && autoDialog?.projectId === project.projectId && !readOnly && (
        <CreativeAutoDialog
          options={driverOptions}
          jobTitle={autoDialog.job?.title}
          onClose={() => setAutoDialog(undefined)}
          onSave={(driver, brief) =>
            autoDialog.job
              ? agentApi!.resumeAutoCreativeRun!(project.projectId, autoDialog.job.id, driver)
              : agentApi!.startAutoCreativeRun!(project.projectId, driver, brief)
          }
        />
      )}
    </div>
  );
}
