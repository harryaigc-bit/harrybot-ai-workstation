/** Compact look (CharacterState) switcher shown under the character name; shared by every tab. */
import type { CharacterState } from '@hairuibo/shared-types';
import { lookColor } from '../shell/look-color';
import './character-looks.css';

const VISIBLE = 4;

export function LookSwitcher({
  states,
  defaultId,
  currentId,
  onSelect,
  onMore,
}: {
  states: readonly CharacterState[];
  defaultId: string;
  currentId: string;
  onSelect: (stateId: string) => void;
  onMore: (event: React.MouseEvent<HTMLButtonElement>, rest: CharacterState[]) => void;
}): React.ReactElement {
  const ordered = [...states].sort(
    (a, b) =>
      Number(b.id === defaultId) - Number(a.id === defaultId) ||
      a.createdAt.localeCompare(b.createdAt),
  );
  let shown = ordered.slice(0, VISIBLE);
  const current = ordered.find((item) => item.id === currentId);
  if (current && !shown.includes(current)) shown = [...shown.slice(0, VISIBLE - 1), current];
  const rest = ordered.filter((item) => !shown.includes(item));
  return (
    <div className="look-switcher" role="radiogroup" aria-label="当前角色形象">
      {shown.map((item) => {
        const selected = item.id === currentId;
        return (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={selected}
            data-state-id={item.id}
            className="look-chip"
            title={item.id === defaultId ? `${item.name}（默认形象）` : item.name}
            onClick={() => {
              if (!selected) onSelect(item.id);
            }}
          >
            <i style={{ background: lookColor(item.id, item.id === defaultId) }} />
            <span>{item.name}</span>
          </button>
        );
      })}
      {rest.length > 0 && (
        <button
          type="button"
          className="look-chip look-chip-more"
          aria-label={`其余 ${rest.length} 个形象`}
          onClick={(event) => onMore(event, rest)}
        >
          +{rest.length}
        </button>
      )}
    </div>
  );
}

export function StateLookSelect({
  states,
  defaultId,
  currentId,
  onSelect,
  dataOdId = 'assets-look-select',
}: {
  states: readonly CharacterState[];
  defaultId: string;
  currentId: string;
  onSelect: (stateId: string) => void;
  dataOdId?: string;
}): React.ReactElement | null {
  if (!states.length) return null;
  const ordered = [...states].sort(
    (a, b) =>
      Number(b.id === defaultId) - Number(a.id === defaultId) ||
      a.createdAt.localeCompare(b.createdAt),
  );
  const current = ordered.find((item) => item.id === currentId) ?? ordered[0];
  if (!current) return null;
  const isDefault = current.id === defaultId;
  return (
    <label className="character-assets-look character-assets-look-select" title="切换角色状态">
      <i style={{ background: lookColor(current.id, isDefault) }} aria-hidden="true" />
      <select
        aria-label="选择角色状态"
        data-od-id={dataOdId}
        value={current.id}
        onChange={(event) => {
          const nextId = event.target.value;
          if (nextId && nextId !== currentId) onSelect(nextId);
        }}
      >
        {ordered.map((item) => (
          <option key={item.id} value={item.id}>
            {item.id === defaultId ? `${item.name}（默认）` : item.name}
          </option>
        ))}
      </select>
    </label>
  );
}
