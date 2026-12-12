import { useCallback, useEffect, useMemo, useState } from 'react';
import type { WorkflowRecordView } from '@hairuibo/ipc-contracts';
import type { AgentStatus } from '../../shared/agent';
import type { CodexView } from '../../shared/codex';
import type { GeminiRunStatus } from '../../shared/gemini-creative-run';
import {
  ASSISTANT_COMPOSE_EVENT,
  requestAssistantCompose,
  type AssistantComposeDetail,
} from '../codex/assistant-compose';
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
import { useGeminiActivity } from './GeminiMcpProgress';
import { SceneQuickFixDrawer, type QuickFixTarget } from './SceneQuickFixDrawer';
import { SopCommandCenter } from './SopCommandCenter';
import { SOP_STAGE_DEFS, stageSuggestions } from './sop-stages';
import { UnifiedTaskStreamView } from './UnifiedTaskStreamView';
import { WorkflowComfyView } from './WorkflowComfyView';
import { TeamFilm } from './TeamFilm';
import { inspectionKey, useWorkflow } from './WorkflowProvider';
import './workflow-design.css';
import './workflow-deck.css';

interface ImportRequest {
  readonly templateId: string | null;
}

const SIDE_DOCK_STORAGE_KEY = 'hairuibo.workflow.sideDockOverlay.v3';

export function WorkflowU3(): React.ReactElement {
  const {
    active,
    project: activeProject,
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
  const [sideDockOpen, setSideDockOpen] = useState(false);
  const [quickFix, setQuickFix] = useState<QuickFixTarget | null>(null);
  const [assistantStatus, setAssistantStatus] = useState<CodexView['status']>('disconnected');
  const [dockElement, setDockElement] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!active || !agentApi?.status) return undefined;
    let alive = true;
    const loadStatus = (): void => {
      void agentApi
        .status()
        .then((next) => {
          if (alive) setAgentStatus(next);
        })
        .catch(() => undefined);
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
        window.localStorage.setItem(SIDE_DOCK_STORAGE_KEY, next ? 'true' : 'false');
      } catch {
        /* Local UI preference is optional. */
      }
      if (next) setQuickFix(null);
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
    const api =
      assistantProvider === 'ollama'
        ? window.hairuiboOllama
        : assistantProvider === 'gemini'
          ? window.hairuiboGemini
          : window.hairuiboCodex;
    if (typeof api?.read !== 'function') return undefined;
    let alive = true;
    void api
      .read()
      .then((next) => {
        if (alive) setAssistantStatus(next.status);
      })
      .catch(() => undefined);
    const off = api.onChanged((next) => {
      if (alive) setAssistantStatus(next.status);
    });
    return () => {
      alive = false;
      off();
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
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'j'
      ) {
        event.preventDefault();
        setSideDockPersisted((prev) => !prev);
      } else if (event.key === 'Escape' && sideDockOpen) {
        setSideDockPersisted(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, sideDockOpen, setSideDockPersisted]);

  useEffect(() => {
    const scopeId = state.project?.projectId;
    const onCompose = (event: Event): void => {
      const detail = (event as CustomEvent<Partial<AssistantComposeDetail> | undefined>).detail;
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
    selectedSopStageId ?? currentWork?.sopEvidence?.earliestIncompleteSopStage ?? 'SOP-10';
  const activeStageDef =
    SOP_STAGE_DEFS.find((item) => item.id === activeStageId) ?? SOP_STAGE_DEFS[0]!;
  const activeStageMissing =
    currentWork?.sopEvidence?.stages.find((item) => item.id === activeStageDef.id)?.missingSlots ??
    [];
  const dockSuggestions =
    view === 'overview' && currentWork && project
      ? stageSuggestions(activeStageDef, currentWork, activeStageMissing)
      : [];

  return (
    <div className="wf-workspace">
      <div key={view} className="wf-main-pane">
        {view === 'overview' && (
          <SopCommandCenter
            activity={mcp}
            onOpenAutoDialog={(job) => {
              if (project) setAutoDialog({ projectId: project.projectId, job });
            }}
            onOpenQuickFix={(target) => {
              setSideDockOpen(false);
              setQuickFix(target);
            }}
          />
        )}
        {view === 'team' && (activeProject && (currentWork || (!preparation.loading && !preparation.works.length && !preparation.error)) ? (
          <TeamFilm
            request={{ projectId: activeProject.projectId, sessionId: activeProject.sessionId, workId: currentWork?.id ?? '' }}
            active={active}
            readOnly={readOnly}
            work={currentWork ?? {title: '', scenes: []}}
            onLinked={preparation.selectWork}
          />
        ) : <div className="team-film">{preparation.loading ? '读取作品中…' : '请先在左侧选择一部作品，或在写作台建立作品。'}</div>)}
        {view === 'stream' && (
          <UnifiedTaskStreamView
            activity={mcp}
            onOpenAutoDialog={(job) => {
              if (project) setAutoDialog({ projectId: project.projectId, job });
            }}
          />
        )}
        {view === 'comfy' && (
          <WorkflowComfyView
            onOpenDialog={setDialog}
            onStartImport={startImport}
            onDetailRecord={setRecord}
            onExportAgain={again}
          />
        )}
      </div>

      {sideDockOpen && (
        <div
          className="wf-drawer-backdrop"
          aria-hidden="true"
          onClick={() => setSideDockPersisted(false)}
        />
      )}

      <aside
        className={`wf-assistant-dock is-overlay${sideDockOpen ? '' : ' is-collapsed'}`}
        data-od-id="wf-assistant-dock"
        aria-label="AI 创作助手抽屉"
        aria-hidden={!sideDockOpen}
      >
        <div className="wf-assistant-dock-bar">
          <div className="wf-side-dock-title">
            <span className="wf-assistant-dock-title">🤖 随行助手</span>
          </div>
          <button
            type="button"
            className="wf-assistant-dock-toggle"
            aria-label="收起 AI 助手"
            title="收起 (Esc / Ctrl+J)"
            onClick={() => setSideDockPersisted(false)}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
        {view === 'overview' && currentWork && project && dockSuggestions.length > 0 && (
          <div className="wf-dock-stage-ctx" data-od-id="wf-dock-stage-context">
            <div className="wf-dock-stage-ctx-card">
              <strong>当前阶段 · {activeStageDef.title}</strong>
              {activeStageDef.targetLabel}
            </div>
            {dockSuggestions.map((sugg) => (
              <button
                key={sugg.label}
                type="button"
                className="wf-dock-sugg"
                onClick={() =>
                  requestAssistantCompose({
                    projectId: project.projectId,
                    text: sugg.prompt,
                    autoSend: false,
                  })
                }
              >
                {sugg.label}
              </button>
            ))}
          </div>
        )}
        <div ref={bindDockHost} className="wf-assistant-dock-host" hidden={!sideDockOpen} />
      </aside>

      {!sideDockOpen && (
        <button
          type="button"
          className="wf-assistant-fab"
          data-od-id="wf-assistant-fab"
          aria-label="打开随行 AI 助手 (Ctrl+J)"
          onClick={() => setSideDockPersisted(true)}
        >
          <span
            className={`wf-assistant-fab-dot${
              assistantStatus === 'ready'
                ? ' is-ready'
                : assistantStatus === 'connecting'
                  ? ' is-connecting'
                  : assistantStatus === 'error'
                    ? ' is-error'
                    : ''
            }`}
            aria-hidden="true"
          />
          <span>🤖 随行助手</span>
          <kbd>Ctrl+J</kbd>
        </button>
      )}

      {quickFix && project && currentWork && (
        <SceneQuickFixDrawer
          projectId={project.projectId}
          sessionId={project.sessionId}
          workId={currentWork.id}
          workTitle={currentWork.title}
          platform={currentWork.formatTrack === 'SHORT_DRAMA' ? 'SHORT_DRAMA' : 'MOVIE'}
          readOnly={readOnly}
          target={quickFix}
          onClose={() => setQuickFix(null)}
          onUpdated={() => void preparation.refresh()}
        />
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
