import { WorkflowAssistantSettingsView } from './WorkflowAssistantSettingsView';
import { WorkflowColabView } from './WorkflowColabView';
import { useWorkflow } from './WorkflowProvider';

export function WorkflowResourcesView(): React.ReactElement {
  const { resourcesTab, setResourcesTab, navigate } = useWorkflow();
  return (
    <div className="wf-deck-subpage" data-od-id="wf-resources-view">
      <div className="wf-deck-subbar">
        <div className="wf-deck-subbar-left">
          <h1>算力与接口</h1>
          <div className="wf-deck-seg" role="tablist" aria-label="算力与接口视图">
            <button
              type="button"
              role="tab"
              aria-selected={resourcesTab === 'settings'}
              data-od-id="wf-resources-tab-settings"
              onClick={() => setResourcesTab('settings')}
            >
              助手与接口设置
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={resourcesTab === 'colab'}
              data-od-id="wf-resources-tab-colab"
              onClick={() => setResourcesTab('colab')}
            >
              Colab 算力
            </button>
          </div>
        </div>
      </div>
      <div className="wf-deck-subview-body">
        {resourcesTab === 'settings' ? (
          <WorkflowAssistantSettingsView />
        ) : (
          <WorkflowColabView onOpenComfy={() => navigate('comfyui')} />
        )}
      </div>
    </div>
  );
}
