/** Small pieces of the 工作流 design shared by its pages and dialogs. */
import { Icon } from '../shell/Icon';

export type Tone = 'ok' | 'warn' | 'bad' | 'idle';

/** The round status mark of the design (`.ci`). */
export function Ci({ tone }: { readonly tone: Tone }): React.ReactElement {
  return (
    <span className={`ci ${tone}`}>
      <Icon
        name={
          tone === 'ok' ? 'check' : tone === 'warn' ? 'alert' : tone === 'idle' ? 'info' : 'close'
        }
        size={11}
      />
    </span>
  );
}

export function Tag({ children }: { readonly children: React.ReactNode }): React.ReactElement {
  return <span className="tag">{children}</span>;
}

export function Skeleton({ children }: { readonly children: React.ReactNode }): React.ReactElement {
  return (
    <div className="skel" role="status">
      <span className="spin" />
      {children}
    </div>
  );
}

export function Block({
  no,
  title,
  odId,
  actions,
  children,
}: {
  readonly no: string;
  readonly title: string;
  readonly odId: string;
  readonly actions?: React.ReactNode;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <section className="blk" data-od-id={odId}>
      <div className="blk-h">
        <h2>
          <span className="no">{no}</span>
          {title}
        </h2>
        {actions !== undefined && <div className="acts">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

/** A block whose step cannot run yet (the design's greyed "未就绪" blocks). */
export function PendingBlock({
  no,
  title,
  text,
  odId,
}: {
  readonly no: string;
  readonly title: string;
  readonly text: string;
  readonly odId?: string;
}): React.ReactElement {
  return (
    <section className="blk pendb" data-od-id={odId}>
      <div className="blk-h">
        <h2>
          <span className="no">{no}</span>
          {title}
        </h2>
        <span className="match muted">
          <span className="dot idle" />
          未就绪
        </span>
      </div>
      <p className="say" style={{ marginTop: 0 }}>
        {text}
      </p>
    </section>
  );
}
