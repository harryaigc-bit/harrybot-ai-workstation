import type { ReactNode } from 'react';
import { Icon } from '../shell/Icon';
import type { IconName } from '../shell/icons.data';

export function SettingsSectionHeader({
  icon,
  title,
  lead,
  groupEyebrow,
  tone = 'accent',
  actions,
}: {
  readonly icon: IconName;
  readonly title: string;
  readonly lead?: string;
  readonly groupEyebrow?: string;
  readonly tone?: 'accent' | 'neutral';
  readonly actions?: ReactNode;
}): React.ReactElement {
  return (
    <>
      {groupEyebrow && <div className="set-group-eyebrow">{groupEyebrow}</div>}
      <div className="set-sec-head">
        <div className="set-sec-title-wrap">
          <span className={`set-sec-ico${tone === 'neutral' ? ' neutral' : ''}`} aria-hidden="true">
            <Icon name={icon} size={17} />
          </span>
          <div>
            <h2>{title}</h2>
            {lead && <p className="lead">{lead}</p>}
          </div>
        </div>
        {actions && <div className="set-sec-head-actions">{actions}</div>}
      </div>
    </>
  );
}

export function SettingsEmptyState({
  icon,
  title,
  description,
  action,
}: {
  readonly icon: IconName;
  readonly title: string;
  readonly description?: string;
  readonly action?: ReactNode;
}): React.ReactElement {
  return (
    <div className="set-empty-state">
      <span className="set-empty-ico" aria-hidden="true">
        <Icon name={icon} size={18} />
      </span>
      <b>{title}</b>
      {description && <small>{description}</small>}
      {action && <div className="set-empty-act">{action}</div>}
    </div>
  );
}

export function SettingsAlert({
  tone,
  icon,
  badge,
  title,
  message,
  action,
  role,
}: {
  readonly tone: 'info' | 'warn' | 'bad';
  readonly icon?: IconName;
  readonly badge?: string;
  readonly title?: string;
  readonly message: ReactNode;
  readonly action?: ReactNode;
  readonly role?: 'alert' | 'status';
}): React.ReactElement {
  const resolvedIcon: IconName =
    icon ?? (tone === 'bad' || tone === 'warn' ? 'alert' : 'info');
  return (
    <div className={`set-alert ${tone}`} role={role}>
      <span className="set-alert-ico" aria-hidden="true">
        <Icon name={resolvedIcon} size={16} />
      </span>
      <div className="set-alert-body">
        {(badge || title) && (
          <div className="set-alert-head">
            {badge && <span className="tag">{badge}</span>}
            {title && <b>{title}</b>}
          </div>
        )}
        <div className="set-alert-msg">{message}</div>
      </div>
      {action && <div className="set-alert-act">{action}</div>}
    </div>
  );
}
