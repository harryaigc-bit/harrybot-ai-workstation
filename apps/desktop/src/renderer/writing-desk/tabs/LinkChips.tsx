/** References shown as removable chips with an add button (faction members, the scenes of an event). */
import { Icon } from '../../shell/Icon';

export function LinkChips({
  entries,
  readOnly,
  addLabel,
  emptyLabel,
  onAdd,
  onRemove,
}: {
  readonly entries: readonly { readonly id: string; readonly name: string }[];
  readonly readOnly: boolean;
  readonly addLabel: string;
  readonly emptyLabel?: string;
  readonly onAdd: () => void;
  readonly onRemove: (id: string) => void;
}): React.ReactElement {
  return (
    <div className="chips">
      {entries.length === 0 && emptyLabel && (
        <span className="muted" style={{ fontSize: 12.5, alignSelf: 'center' }}>
          {emptyLabel}
        </span>
      )}
      {entries.map((entry) => (
        <span className="chip" key={entry.id}>
          {entry.name}
          <button
            type="button"
            className="chip-x"
            aria-label={`移除 ${entry.name}`}
            disabled={readOnly}
            onClick={() => onRemove(entry.id)}
          >
            ×
          </button>
        </span>
      ))}
      <button
        type="button"
        className="chip"
        style={{ color: 'var(--muted)' }}
        disabled={readOnly}
        onClick={onAdd}
      >
        <Icon name="plus" size={14} />
        {addLabel}
      </button>
    </div>
  );
}
