/**
 * Honest placeholder for a module whose approved production UI has not been connected yet. It
 * states the module is not available; it never shows sample content or simulated results.
 */
import type { ShellModuleDefinition } from './shell-types';

export function PendingModule({
  label,
  children,
}: {
  readonly label: ShellModuleDefinition['label'];
  readonly children?: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="u3-body" data-od-id="module-pending">
      <div className="col">
        <h1 className="h-page">{label}</h1>
        <div className="pending">
          <b>{label}的正式界面正在接入</b>
          <span>当前版本暂不可用，不会显示示例内容或模拟结果。</span>
        </div>
        {children}
      </div>
    </div>
  );
}
