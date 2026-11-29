/**
 * Top bar of the integrated FACS editor (design: `etop`) and the stage messages.
 *
 * Presentational: they render an `AuthoringToolbarViewModel` / `AuthoringStatusViewModel` and call the command
 * set. They hold no draft state and know nothing about IPC.
 */

import type {
  AuthoringStatusViewModel,
  AuthoringToolbarViewModel,
} from '../ui-contract/authoring-view-models';
import { describeIssue } from '../ui-contract/zh-messages';

/** The draft-lifecycle indicator (新建 / 已加载 / 有未保存的更改 / 保存中 / 已保存 / 保存失败). */
export function AuthoringStatus({
  viewModel,
}: {
  readonly viewModel: AuthoringStatusViewModel;
}): React.ReactElement {
  return (
    <span
      className={`dirty fa-status fa-status-${viewModel.draftStatus.toLowerCase()} tone-${viewModel.tone}`}
      data-testid="authoring-status"
      data-status-kind={viewModel.kind}
      data-status-tone={viewModel.tone}
    >
      <i />
      {viewModel.label}
    </span>
  );
}

export interface AuthoringTopBarProps {
  readonly viewModel: AuthoringToolbarViewModel;
  readonly status: AuthoringStatusViewModel;
  readonly name: string;
  readonly originLabel: string;
  readonly onName: (name: string) => void;
  readonly onBack: () => void;
  readonly onSave: () => void;
  readonly onReset: () => void;
  readonly onCreateCopy: () => void;
  /** The host's own controls (open / new expression), placed after the identity. */
  readonly extras?: React.ReactNode;
}

export function AuthoringTopBar({
  viewModel,
  status,
  name,
  originLabel,
  onName,
  onBack,
  onSave,
  onReset,
  onCreateCopy,
  extras,
}: AuthoringTopBarProps): React.ReactElement {
  return (
    <header className="etop" data-testid="authoring-header" data-od-id="authoring-topbar">
      <button type="button" className="back" data-testid="authoring-back" onClick={onBack}>
        ‹ 返回
      </button>
      <span className="sep" />
      <span className="chain">
        <b>表情库</b>›<b data-testid="authoring-title">{viewModel.expressionTitle}</b>
      </span>
      <span className="tag">FACS AUTHORING</span>
      <input
        className="input nm"
        type="text"
        value={name}
        disabled={viewModel.readonly}
        aria-label="表情名称"
        placeholder="未命名表情"
        data-testid="expression-name"
        onChange={(event) => {
          onName(event.target.value);
        }}
      />
      <span className="badge usr">{originLabel}</span>
      {extras}
      <span className="grow" />
      <AuthoringStatus viewModel={status} />
      {viewModel.canCreateCopy && (
        <button
          type="button"
          className="btn btn-primary"
          data-testid="create-user-copy"
          onClick={onCreateCopy}
        >
          创建我的副本
        </button>
      )}
      {!viewModel.readonly && (
        <button
          type="button"
          className="btn btn-secondary"
          data-testid="reset-draft"
          disabled={!viewModel.canReset}
          onClick={onReset}
        >
          重置
        </button>
      )}
      {!viewModel.readonly && (
        <button
          type="button"
          className="btn btn-primary"
          data-testid="save-expression"
          disabled={!viewModel.canSave}
          onClick={onSave}
        >
          保存
        </button>
      )}
    </header>
  );
}

/** Muted-AU hint, the saved note and the failure message, drawn over the stage. */
export function AuthoringMessages({
  status,
}: {
  readonly status: AuthoringStatusViewModel;
}): React.ReactElement | null {
  const any = status.mutedAuCount > 0 || status.kind === 'saved' || status.failureMessage !== null;
  if (!any) return null;
  return (
    <div className="st-msg" data-testid="authoring-actions">
      {status.mutedAuCount > 0 && (
        <span className="fa-muted" data-testid="muted-hint">
          有 {status.mutedAuCount} 个已停用的 AU 不会被保存。
        </span>
      )}
      {status.kind === 'saved' && (
        <span className="fa-ok" data-testid="save-ok" role="status">
          已保存到表情库。
        </span>
      )}
      {status.failureMessage !== null && (
        <div className="error" role="alert" data-testid="save-error">
          <p>{status.failureMessage}</p>
          {status.issues.length > 0 && (
            <ul>
              {status.issues.map((issue) => (
                <li key={`${issue.path}-${issue.code}`}>{describeIssue(issue)}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
