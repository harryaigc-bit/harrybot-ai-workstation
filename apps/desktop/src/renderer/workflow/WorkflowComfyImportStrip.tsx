import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type {
  ComfyConnectionView,
  ComfyImportKind,
  ComfyImportOutcome,
  ComfyImportProgress,
} from '@hairuibo/workflow-domain';
import { ImportController } from '../comfy-overlay/import-controller';
import { progressHint, progressTitle, resultTitle } from '../comfy-overlay/overlay-model';
import { Icon } from '../shell/Icon';

const CANCELLED_OUTCOME = (kind: ComfyImportKind): ComfyImportOutcome => ({
  kind,
  status: 'CANCELLED',
  failureCode: 'CANCELLED',
  message: '导入已取消。',
  detail: null,
  units: [],
  openedCount: 0,
  failedCount: 0,
});

const CONNECTION_LABELS: Record<ComfyConnectionView['status'], string> = {
  UNCONFIGURED: '未连接 ComfyUI',
  CONNECTING: '正在连接 ComfyUI…',
  CONNECTED: 'ComfyUI 已连接',
  UNREACHABLE: '无法连接 ComfyUI',
  ACCESS_DENIED: 'ComfyUI 拒绝访问',
};

export function WorkflowComfyImportStrip({
  compact = false,
  onOpenComfyApp,
  onOpenColab,
}: {
  readonly compact?: boolean;
  readonly onOpenComfyApp?: () => void;
  readonly onOpenColab?: () => void;
}): React.ReactElement {
  const api = window.hairuiboAPI?.comfyui;
  const [connection, setConnection] = useState<ComfyConnectionView | null>(null);

  useEffect(() => {
    if (typeof api?.STATE !== 'function') return undefined;
    let alive = true;
    void api
      .STATE({})
      .then((next) => {
        if (alive) setConnection(next);
      })
      .catch(() => undefined);
    const off = api.onStateChanged?.((next) => {
      if (alive) setConnection(next);
    });
    return () => {
      alive = false;
      off?.();
    };
  }, [api]);

  const controller = useMemo(
    () =>
      new ImportController({
        IMPORT_JSON: () =>
          typeof api?.IMPORT_JSON === 'function'
            ? api.IMPORT_JSON({})
            : Promise.resolve(CANCELLED_OUTCOME('JSON')),
        IMPORT_PACKAGE: () =>
          typeof api?.IMPORT_PACKAGE === 'function'
            ? api.IMPORT_PACKAGE({})
            : Promise.resolve(CANCELLED_OUTCOME('PACKAGE')),
        CANCEL_IMPORT: () =>
          typeof api?.CANCEL_IMPORT === 'function'
            ? api.CANCEL_IMPORT({})
            : Promise.resolve({ cancelled: false }),
        onProgress: (listener: (progress: ComfyImportProgress) => void) =>
          typeof api?.onProgress === 'function' ? api.onProgress(listener) : () => undefined,
      }),
    [api],
  );

  useEffect(() => {
    return () => controller.dispose();
  }, [controller]);

  const importState = useSyncExternalStore(
    controller.subscribe,
    controller.getState,
    controller.getState,
  );
  const { run, result, note } = importState;
  const canImport =
    connection?.status === 'CONNECTED' && Boolean(connection.frontendReady) && run === null;
  const disabledHint =
    run !== null
      ? '正在导入，请稍候'
      : !connection || connection.status !== 'CONNECTED'
        ? '请先在 Colab 算力或顶部 ComfyUI 页面完成连接后导入'
        : !connection.frontendReady
          ? '正在等待 ComfyUI 前端就绪'
          : undefined;

  const resultStatus = result
    ? result.status === 'CANCELLED'
      ? 'FAILED'
      : result.status
    : null;
  const failures = result?.units.filter((unit) => unit.message && unit.state === 'FAILED') ?? [];

  const startImport = (kind: ComfyImportKind): void => {
    if (!canImport) return;
    void controller.start(kind);
  };

  return (
    <div
      className={`wf-comfy-strip${compact ? ' is-compact' : ''}`}
      data-od-id="wf-comfy-import-strip"
    >
      <div className="wf-comfy-strip-top">
        <div className="wf-comfy-status">
          <span
            className={`wf-comfy-dot${connection?.status === 'CONNECTED' ? ' on' : ''}`}
            aria-hidden="true"
          />
          <span>{CONNECTION_LABELS[connection?.status ?? 'UNCONFIGURED']}</span>
          {connection?.endpoint && <code>{connection.endpoint}</code>}
        </div>
        {onOpenComfyApp && (
          <button
            type="button"
            className="link-btn"
            data-od-id="wf-comfy-open-app"
            onClick={onOpenComfyApp}
          >
            打开 ComfyUI
          </button>
        )}
      </div>

      <div className="wf-comfy-actions">
        <button
          type="button"
          className="btn btn-secondary sm"
          data-od-id="wf-comfy-import-json"
          disabled={!canImport}
          title={disabledHint}
          onClick={() => startImport('JSON')}
        >
          <Icon name="file" size={14} /> 导入工作流 JSON
        </button>
        <button
          type="button"
          className="btn btn-secondary sm"
          data-od-id="wf-comfy-import-package"
          disabled={!canImport}
          title={disabledHint}
          onClick={() => startImport('PACKAGE')}
        >
          <Icon name="folder" size={14} /> 导入完整工作流包
        </button>
      </div>

      {!canImport && disabledHint && (
        <div className={compact ? 'wf-comfy-inline-guide' : 'wf-comfy-hint'}>
          <span>
            {run !== null
              ? disabledHint
              : !connection || connection.status !== 'CONNECTED'
                ? '未连接 ComfyUI：请先在「Colab」分页启动云端算力，或打开 ComfyUI 配置本地地址。'
                : disabledHint}
          </span>
          {onOpenColab && (!connection || connection.status !== 'CONNECTED') && (
            <button
              type="button"
              className="link-btn"
              data-od-id="wf-comfy-goto-colab"
              onClick={onOpenColab}
            >
              去 Colab 启动
            </button>
          )}
        </div>
      )}

      {run && (
        <div className="wf-comfy-banner info" role="status" data-od-id="wf-comfy-import-progress">
          <span>
            {run.progress
              ? (progressHint(run.progress) ?? progressTitle(run.progress))
              : '正在准备导入…'}
          </span>
          {run.progress !== null && run.progress.step !== 'PREPARING' && (
            <button type="button" className="link-btn" onClick={() => controller.cancel()}>
              取消导入
            </button>
          )}
        </div>
      )}

      {note && (
        <div className="wf-comfy-banner warn" role="alert">
          <span>{note}</span>
          <button type="button" className="link-btn" onClick={() => controller.dismiss()}>
            关闭
          </button>
        </div>
      )}

      {result && resultStatus && (
        <div
          className={`wf-comfy-banner ${
            resultStatus === 'SUCCEEDED' ? 'ok' : resultStatus === 'PARTIAL' ? 'warn' : 'bad'
          }`}
          role={resultStatus === 'SUCCEEDED' ? 'status' : 'alert'}
          data-od-id="wf-comfy-import-result"
        >
          <div className="wf-comfy-result-text">
            <strong>{resultTitle(resultStatus)}</strong>
            <span>
              {' '}
              {result.message}
              {result.detail ? ` ${result.detail}` : ''}
            </span>
            {failures.length > 0 && (
              <div className="wf-comfy-failures">
                {failures.map((unit) => (
                  <span key={unit.order}>
                    {unit.label}：{unit.message}
                  </span>
                ))}
              </div>
            )}
          </div>
          <button type="button" className="link-btn" onClick={() => controller.dismiss()}>
            关闭结果
          </button>
        </div>
      )}
    </div>
  );
}
