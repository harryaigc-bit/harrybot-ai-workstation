/**
 * 工作流管理: the two M12 import entries (a workflow JSON, a complete M11 package), their progress and
 * their result. Importing only opens workflows in ComfyUI; it never submits a generation task.
 */
import { useSyncExternalStore } from 'react';
import { Icon } from '../../shell/Icon';
import {
  disabledReason,
  importRows,
  progressHint,
  progressTitle,
  resultTitle,
} from '../overlay-model';
import type { ImportController } from '../import-controller';
import type { OverlayUi } from '../ui-store';

export function WorkflowTab({
  ui,
  controller,
}: {
  readonly ui: OverlayUi;
  readonly controller: ImportController;
}): React.ReactElement {
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getState,
    controller.getState,
  );
  const reason = state.run ? '正在导入，请稍候' : disabledReason(ui.context);
  const { result, run, note } = state;
  const status = result ? (result.status === 'CANCELLED' ? 'FAILED' : result.status) : null;
  const failures = result?.units.filter((unit) => unit.message && unit.state === 'FAILED') ?? [];
  return (
    <>
      <div className="sec-t">导入到 ComfyUI</div>
      {importRows().map((row) => (
        <button
          key={row.kind}
          type="button"
          className="row-act"
          data-imp={row.kind}
          data-od-id={`panel-import-${row.kind === 'JSON' ? 'json' : 'dir'}`}
          disabled={reason !== null}
          onClick={() => void controller.start(row.kind)}
        >
          <span className="mi">
            <Icon name={row.icon} size={17} />
          </span>
          <span>
            <b>{row.title}</b>
            <small>{row.hint}</small>
          </span>
        </button>
      ))}
      {reason !== null && run === null && <p className="hintp">{reason}。</p>}
      <p className="hintp">
        导入只会在 ComfyUI
        中打开工作流，不会提交生成任务。要把外部工作流保存为可复用模板，请在“工作流 →
        工作流模板”中导入。
      </p>
      {run && (
        <div className="box" data-od-id="import-progress">
          <div className="row">
            {run.progress === null || run.progress.step === 'PREPARING' ? (
              <Icon name={run.kind === 'JSON' ? 'file' : 'folder'} size={15} />
            ) : (
              <span className="spin sm" />
            )}
            <span>
              {run.progress
                ? (progressHint(run.progress) ?? progressTitle(run.progress))
                : '准备导入'}
            </span>
            <span className="grow" />
            {run.progress !== null && run.progress.step !== 'PREPARING' && (
              <button type="button" className="lk" onClick={() => controller.cancel()}>
                取消导入
              </button>
            )}
          </div>
          {run.progress !== null && run.progress.step === 'PREPARING' && (
            <div className="xs">{progressTitle(run.progress)}</div>
          )}
        </div>
      )}
      {note !== null && (
        <div className="box warn" role="alert">
          <b>{note}</b>
        </div>
      )}
      {result && status && (
        <div
          className={`box ${status === 'SUCCEEDED' ? 'ok' : status === 'PARTIAL' ? 'warn' : 'bad'}`}
          role={status === 'SUCCEEDED' ? 'status' : 'alert'}
          data-od-id="import-result"
        >
          <b>{resultTitle(status)}</b>
          {result.message}
          {result.detail ? ` ${result.detail}` : ''}
          {failures.length > 0 && (
            <div className="fl">
              {failures.map((unit) => (
                <div key={unit.order}>
                  {unit.label}
                  <span>{unit.message}</span>
                </div>
              ))}
            </div>
          )}
          <div className="xs">
            <button type="button" className="lk" onClick={() => controller.dismiss()}>
              关闭结果
            </button>
          </div>
        </div>
      )}
    </>
  );
}
