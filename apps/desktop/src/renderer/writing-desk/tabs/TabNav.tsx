/** In-tab navigation pane (页内导航) shared by the Writing Desk tabs: a header, rows and an optional footer note. */
import type { ReactNode } from 'react';
import { Icon } from '../../shell/Icon';
import type { IconName } from '../../shell/icons.data';

export function TabNav({
  title,
  footer,
  children,
}: {
  readonly title: string;
  readonly footer?: ReactNode;
  readonly children: ReactNode;
}): React.ReactElement {
  return (
    <aside className="pnav" data-od-id="page-nav" aria-label="页内导航">
      <div className="u2-head">
        <div className="u2-title">{title}</div>
      </div>
      <div className="u2-scroll">{children}</div>
      {footer && <div className="u2-foot">{footer}</div>}
    </aside>
  );
}

export function NavRow({
  icon,
  label,
  count,
  selected,
  onClick,
  pick,
}: {
  readonly icon: IconName;
  readonly label: string;
  readonly count: number;
  readonly selected: boolean;
  readonly onClick: () => void;
  readonly pick: string;
}): React.ReactElement {
  return (
    <button
      type="button"
      className="nav-row"
      data-pick={pick}
      aria-selected={selected}
      onClick={onClick}
    >
      <Icon name={icon} size={16} />
      <span className="grow">{label}</span>
      <span className="sub">{count}</span>
    </button>
  );
}

export function AddRow({
  label,
  onClick,
  disabled,
  odId,
}: {
  readonly label: string;
  readonly onClick: () => void;
  readonly disabled: boolean;
  readonly odId: string;
}): React.ReactElement {
  return (
    <button
      type="button"
      className="nav-row add"
      data-od-id={odId}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name="plus" size={16} />
      <span className="grow">{label}</span>
    </button>
  );
}
