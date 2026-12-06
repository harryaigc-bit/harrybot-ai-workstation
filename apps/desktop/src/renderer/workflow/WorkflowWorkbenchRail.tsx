import { useCallback, useEffect, useRef, useState } from 'react';
import type { ColabStateView } from '@hairuibo/ipc-contracts';
import type { ComfyConnectionView } from '@hairuibo/workflow-domain';
import type { AgentStatus, CliProviderId } from '../../shared/agent';
import { Icon } from '../shell/Icon';
import { RailColab } from './RailColab';
import { RailProgress } from './RailProgress';
import { RailWorkflow } from './RailWorkflow';
import { WorkflowRailSettings } from './WorkflowRailSettings';
import { useWorkflow } from './WorkflowProvider';

type RailTab = 'progress' | 'colab' | 'workflow' | 'settings';

const RAIL_CLI_PLATFORMS: readonly CliProviderId[] = ['codex', 'antigravity', 'claude', 'qwen'];

export function WorkflowWorkbenchRail(): React.ReactElement {
  const { setView, navigate, preparation } = useWorkflow();
  const [tab, setTab] = useState<RailTab>('progress');
  const [resetSignals, setResetSignals] = useState<Record<RailTab, number>>({
    progress: 0,
    colab: 0,
    workflow: 0,
    settings: 0,
  });
  const [agentStatus, setAgentStatus] = useState<AgentStatus | null>(null);
  const [colabState, setColabState] = useState<ColabStateView | null>(null);
  const [comfyConnection, setComfyConnection] = useState<ComfyConnectionView | null>(null);

  const selectTab = (next: RailTab): void => {
    setResetSignals((prev) => ({ ...prev, [next]: prev[next] + 1 }));
    setTab(next);
  };

  const agentStatusRequest = useRef(0);
  const refreshAgentStatus = useCallback((): void => {
    const agentApi = window.hairuiboAgent;
    if (typeof agentApi?.status !== 'function') return;
    const request = ++agentStatusRequest.current;
    void agentApi
      .status()
      .then((next) => {
        if (agentStatusRequest.current === request) setAgentStatus(next);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    refreshAgentStatus();
    const comfy = window.hairuiboAPI?.comfyui;
    let alive = true;
    const offs: Array<() => void> = [];
    const offAgent = window.hairuiboAgent?.onSettingsChanged?.(refreshAgentStatus);
    if (offAgent) offs.push(offAgent);
    if (typeof comfy?.COLAB === 'function') {
      void comfy
        .COLAB({ op: 'GET_STATE' })
        .then((next) => {
          if (alive) setColabState(next);
        })
        .catch(() => undefined);
      if (typeof comfy.onColabChanged === 'function') {
        offs.push(
          comfy.onColabChanged((next) => {
            if (alive) setColabState(next);
          }),
        );
      }
    }
    if (typeof comfy?.STATE === 'function') {
      void comfy
        .STATE({})
        .then((next) => {
          if (alive) setComfyConnection(next);
        })
        .catch(() => undefined);
      if (typeof comfy.onStateChanged === 'function') {
        offs.push(
          comfy.onStateChanged((next) => {
            if (alive) setComfyConnection(next);
          }),
        );
      }
    }
    return () => {
      alive = false;
      agentStatusRequest.current++;
      for (const off of offs) off();
    };
  }, [refreshAgentStatus]);

  const installedCliCount = RAIL_CLI_PLATFORMS.filter(
    (id) => agentStatus?.cli?.[id]?.installed,
  ).length;
  const unreadyCount = preparation.work
    ? preparation.work.scenes.reduce(
        (n, scene) =>
          n +
          (scene.script !== 'saved' || scene.segments.length === 0 ? 1 : 0) +
          scene.segments.filter(
            (part) =>
              part.castReview ||
              part.materialReview ||
              part.materialGaps.length > 0 ||
              part.prompt !== 'ready' ||
              part.characters.some((c) => !c.linked || c.missingViews.length > 0),
          ).length,
        0,
      )
    : 0;
  const colabNeedsAttention = Boolean(
    colabState?.environment.checked && (!colabState.auth.loggedIn || !colabState.tunnel.active),
  );
  const comfyNeedsAttention = Boolean(
    comfyConnection && comfyConnection.status !== 'CONNECTED',
  );
  const cliNeedsAttention = Boolean(agentStatus && installedCliCount === 0);

  return (
    <div className="wf-workbench-rail" data-od-id="wf-workbench-rail">
      <div className="wf-rail-tabs" role="tablist" aria-label="工作台右侧边栏">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'progress'}
          data-od-id="wf-rail-tab-progress"
          onClick={() => selectTab('progress')}
        >
          <Icon name="workflow" size={13} />
          <span>进度</span>
          {unreadyCount > 0 && <span className="wf-tab-dot warn" aria-hidden="true" />}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'colab'}
          data-od-id="wf-rail-tab-colab"
          onClick={() => selectTab('colab')}
        >
          <Icon name="cube" size={13} />
          <span>Colab</span>
          {colabNeedsAttention && <span className="wf-tab-dot idle" aria-hidden="true" />}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'workflow'}
          data-od-id="wf-rail-tab-workflow"
          onClick={() => selectTab('workflow')}
        >
          <Icon name="layers" size={13} />
          <span>工作流</span>
          {comfyNeedsAttention && <span className="wf-tab-dot bad" aria-hidden="true" />}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'settings'}
          data-od-id="wf-rail-tab-settings"
          onClick={() => selectTab('settings')}
        >
          <Icon name="sliders" size={13} />
          <span>设置</span>
          {cliNeedsAttention && <span className="wf-tab-dot warn" aria-hidden="true" />}
        </button>
      </div>

      {tab === 'progress' && (
        <RailProgress
          resetSignal={resetSignals.progress}
          onSwitchToColab={() => selectTab('colab')}
        />
      )}

      {tab === 'colab' && (
        <RailColab
          resetSignal={resetSignals.colab}
          onExpand={() => setView('colab')}
        />
      )}

      {tab === 'workflow' && (
        <RailWorkflow
          resetSignal={resetSignals.workflow}
          onOpenColab={() => selectTab('colab')}
          onOpenComfyApp={() => navigate('comfyui')}
          onOpenView={(next) => setView(next)}
        />
      )}

      {tab === 'settings' && (
        <WorkflowRailSettings
          resetSignal={resetSignals.settings}
          agentStatus={agentStatus}
          colabState={colabState}
          onRefreshAgentStatus={refreshAgentStatus}
          onSwitchToColab={() => selectTab('colab')}
          onOpenFullSettings={() => setView('assistant-settings')}
          onOpenMcpSettings={() => navigate('settings', 's-agent-mcp')}
        />
      )}
    </div>
  );
}
