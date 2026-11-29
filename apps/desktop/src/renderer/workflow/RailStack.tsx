import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Icon } from '../shell/Icon';

export type RailDirection = 'root' | 'forward' | 'back';

export interface RailStackController<T> {
  readonly current: T | null;
  readonly depth: number;
  readonly direction: RailDirection;
  readonly push: (item: T) => void;
  readonly pop: () => void;
  readonly reset: () => void;
}

/** Manages an in-rail navigation stack with push/pop direction metadata for transitions. */
export function useRailStack<T>(resetSignal?: number): RailStackController<T> {
  const [state, setState] = useState<{
    readonly stack: readonly T[];
    readonly direction: RailDirection;
  }>({ stack: [], direction: 'root' });

  const push = useCallback((item: T) => {
    setState((prev) => ({ stack: [...prev.stack, item], direction: 'forward' }));
  }, []);

  const pop = useCallback(() => {
    setState((prev) => {
      if (prev.stack.length === 0) return prev;
      return { stack: prev.stack.slice(0, -1), direction: 'back' };
    });
  }, []);

  const reset = useCallback(() => {
    setState((prev) => (prev.stack.length === 0 ? prev : { stack: [], direction: 'root' }));
  }, []);

  useEffect(() => {
    if (resetSignal !== undefined && resetSignal > 0) reset();
  }, [resetSignal, reset]);

  return {
    current: state.stack[state.stack.length - 1] ?? null,
    depth: state.stack.length,
    direction: state.direction,
    push,
    pop,
    reset,
  };
}

/** Animated container for each level in the in-rail navigation stack. */
export function RailView({
  viewKey,
  direction,
  odId,
  children,
}: {
  readonly viewKey: string;
  readonly direction: RailDirection;
  readonly odId?: string;
  readonly children: ReactNode;
}): React.ReactElement {
  return (
    <div key={viewKey} className={`wf-insp-view is-${direction}`} data-od-id={odId}>
      {children}
    </div>
  );
}

/** Sticky Level-2/Level-3 header with back navigation and optional full-page expand trigger. */
export function RailSubHeader({
  backLabel,
  title,
  onBack,
  onExpand,
  expandTitle,
  expandOdId,
}: {
  readonly backLabel: string;
  readonly title: string;
  readonly onBack: () => void;
  readonly onExpand?: () => void;
  readonly expandTitle?: string;
  readonly expandOdId?: string;
}): React.ReactElement {
  return (
    <div className="wf-insp-subhead">
      <button
        type="button"
        className="wf-insp-back"
        data-od-id="wf-rail-back"
        onClick={onBack}
      >
        <Icon name="chevL" size={14} />
        <span>{backLabel}</span>
      </button>
      <h3 className="wf-insp-subhead-title" title={title}>
        {title}
      </h3>
      {onExpand && (
        <button
          type="button"
          className="wf-insp-expand"
          data-od-id={expandOdId}
          title={expandTitle ?? '展开整页'}
          aria-label={expandTitle ?? '展开整页'}
          onClick={onExpand}
        >
          <Icon name="expand" size={14} />
        </button>
      )}
    </div>
  );
}

/** Divider-separated section inside the minimalist Inspector rail. */
export function RailSection({
  title,
  count,
  action,
  first = false,
  odId,
  ariaLabel,
  children,
}: {
  readonly title?: string;
  readonly count?: number;
  readonly action?: ReactNode;
  readonly first?: boolean;
  readonly odId?: string;
  readonly ariaLabel?: string;
  readonly children: ReactNode;
}): React.ReactElement {
  return (
    <section
      className={`wf-insp-section${first ? ' is-first' : ''}`}
      data-od-id={odId}
      aria-label={ariaLabel ?? title}
    >
      {(title || action) && (
        <div className="wf-insp-sec-head">
          {title && (
            <span className="wf-insp-sec-title">
              {title}
              {count !== undefined ? ` · ${count}` : ''}
            </span>
          )}
          {action && <div className="wf-insp-sec-action">{action}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/** Compact semantic status dot (only colored accents on neutral Inspector rows). */
export function RailDot({
  tone = 'idle',
  pulse = false,
}: {
  readonly tone?: 'ok' | 'warn' | 'bad' | 'accent' | 'idle';
  readonly pulse?: boolean;
}): React.ReactElement {
  return (
    <span
      className={`wf-insp-dot is-${tone}${pulse ? ' is-pulse' : ''}`}
      aria-hidden="true"
    />
  );
}

/** Vertical timeline marker (✓ done / ● active / ○ idle). */
export function RailStepMark({
  state,
}: {
  readonly state: 'done' | 'active' | 'idle';
}): React.ReactElement {
  if (state === 'done') {
    return (
      <span className="wf-insp-step-mark is-done" aria-hidden="true">
        <Icon name="check" size={10} />
      </span>
    );
  }
  return <span className={`wf-insp-step-mark is-${state}`} aria-hidden="true" />;
}

/** Full-row Inspector item; splits main click area from trailing controls to prevent nested buttons. */
export function RailRow({
  leading,
  title,
  subtitle,
  value,
  trailing,
  chevron = 'none',
  onClick,
  disabled = false,
  odId,
  titleAttr,
  className,
}: {
  readonly leading?: ReactNode;
  readonly title: string;
  readonly subtitle?: string;
  readonly value?: ReactNode;
  readonly trailing?: ReactNode;
  readonly chevron?: 'push' | 'expand' | 'external' | 'none';
  readonly onClick?: () => void;
  readonly disabled?: boolean;
  readonly odId?: string;
  readonly titleAttr?: string;
  readonly className?: string;
}): React.ReactElement {
  const chevronIcon =
    chevron === 'push' ? (
      <span className="wf-insp-chev" aria-hidden="true">
        <Icon name="chevR" size={14} />
      </span>
    ) : chevron === 'expand' ? (
      <span className="wf-insp-chev" aria-hidden="true">
        <Icon name="expand" size={13} />
      </span>
    ) : chevron === 'external' ? (
      <span className="wf-insp-chev" aria-hidden="true">
        <Icon name="external" size={13} />
      </span>
    ) : null;

  const content = (
    <>
      {leading && <span className="wf-insp-row-lead">{leading}</span>}
      <span className="wf-insp-row-copy">
        <span className="wf-insp-row-title">{title}</span>
        {subtitle && <span className="wf-insp-row-sub">{subtitle}</span>}
      </span>
      {value !== undefined && value !== null && value !== '' && (
        <span className="wf-insp-row-val">{value}</span>
      )}
    </>
  );

  if (onClick && trailing) {
    return (
      <div
        className={`wf-insp-row is-split${disabled ? ' is-disabled' : ''}${className ? ` ${className}` : ''}`}
        data-od-id={odId}
      >
        <button
          type="button"
          className="wf-insp-row-main"
          disabled={disabled}
          title={titleAttr ?? title}
          onClick={onClick}
        >
          {content}
        </button>
        <div className="wf-insp-row-trail">
          {trailing}
          {chevronIcon}
        </div>
      </div>
    );
  }

  if (onClick) {
    return (
      <button
        type="button"
        className={`wf-insp-row is-clickable${className ? ` ${className}` : ''}`}
        data-od-id={odId}
        disabled={disabled}
        title={titleAttr ?? title}
        onClick={onClick}
      >
        {content}
        {chevronIcon}
      </button>
    );
  }

  return (
    <div
      className={`wf-insp-row${className ? ` ${className}` : ''}`}
      data-od-id={odId}
      title={titleAttr}
    >
      {content}
      {trailing && <div className="wf-insp-row-trail">{trailing}</div>}
      {chevronIcon}
    </div>
  );
}
