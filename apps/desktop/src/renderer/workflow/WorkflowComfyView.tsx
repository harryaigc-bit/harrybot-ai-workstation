import type { WorkflowRecordView } from '@hairuibo/ipc-contracts';
import { ExportView } from './ExportView';
import type { ExportDialog } from './ExportView';
import { RecordsView } from './RecordsView';
import { TemplatesView } from './TemplatesView';
import { useWorkflow } from './WorkflowProvider';

export function WorkflowComfyView({
  onOpenDialog,
  onStartImport,
  onDetailRecord,
  onExportAgain,
}: {
  readonly onOpenDialog: (dialog: ExportDialog) => void;
  readonly onStartImport: (templateId?: string) => void;
  readonly onDetailRecord: (record: WorkflowRecordView) => void;
  readonly onExportAgain: (record: WorkflowRecordView) => void;
}): React.ReactElement {
  const { comfyTab, setComfyTab, state } = useWorkflow();
  const templateCount = state.context?.templates.length ?? 0;
  const recordCount = state.records.length;

  return (
    <div className="wf-deck-subpage" data-od-id="wf-comfy-view">
      <div className="wf-deck-subbar">
        <div className="wf-deck-subbar-left">
          <h1>ComfyUI 工作流</h1>
          <div className="wf-deck-seg" role="tablist" aria-label="ComfyUI 工作流标签">
            <button
              type="button"
              role="tab"
              aria-selected={comfyTab === 'export'}
              data-od-id="wf-nav-export"
              onClick={() => setComfyTab('export')}
            >
              工作流导出
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={comfyTab === 'tpl'}
              data-od-id="wf-nav-tpl"
              onClick={() => setComfyTab('tpl')}
            >
              工作流模板{templateCount > 0 ? ` (${templateCount})` : ''}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={comfyTab === 'rec'}
              data-od-id="wf-nav-rec"
              onClick={() => setComfyTab('rec')}
            >
              导出记录{recordCount > 0 ? ` (${recordCount})` : ''}
            </button>
          </div>
        </div>
      </div>
      <div className="wf-deck-subview-body">
        {comfyTab === 'export' && (
          <ExportView open={onOpenDialog} onImport={() => onStartImport()} />
        )}
        {comfyTab === 'tpl' && (
          <TemplatesView
            onImport={onStartImport}
            onMatrix={() => onOpenDialog('matrix')}
          />
        )}
        {comfyTab === 'rec' && (
          <RecordsView onDetail={onDetailRecord} onAgain={onExportAgain} />
        )}
      </div>
    </div>
  );
}
