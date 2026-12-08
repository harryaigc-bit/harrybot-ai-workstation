import type { SettingsConnectionStatus } from '@hairuibo/ipc-contracts';
import { statusTone } from './api-status';
export interface ApiStatusProps {
  readonly status: SettingsConnectionStatus;
  readonly label: string;
  readonly testing?: boolean;
}
export function ApiStatus({ status, label, testing }: ApiStatusProps): React.ReactElement {
  if (testing) {
    return (
      <span className="api-st run">
        <i />
        测试中…
      </span>
    );
  }
  return (
    <span className={`api-st ${statusTone(status)}`}>
      <i />
      {label}
    </span>
  );
}
export function ApiStatusUnset({ text }: { readonly text: string }): React.ReactElement {
  return (
    <span className="api-st idle">
      <i />
      {text}
    </span>
  );
}
