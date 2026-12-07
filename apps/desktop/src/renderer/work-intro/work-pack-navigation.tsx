import { useState } from 'react';
import { readWorkPackPart } from '../../shared/work-pack';
import { Icon } from '../shell/Icon';
import { chineseNumber } from '../writing-desk/outline/outline-model';

interface WorkRow<T> {
  readonly kind: 'work';
  readonly item: T;
  readonly label: string;
}

interface WorkPack<T> {
  readonly kind: 'pack';
  readonly name: string;
  readonly members: (WorkRow<T> & { readonly ordinal: number })[];
}

type WorkPackRow<T> = WorkRow<T> | WorkPack<T>;

/** Derive navigation from the existing work names so every module can use the same story IDs. */
export function useWorkPackNavigation<T>(
  scope: string,
  items: readonly T[],
  titleOf: (item: T) => string,
  controlled?: { name: string | null; setName(name: string | null): void },
) {
  const [selection, setSelection] = useState<{ scope: string; name: string } | null>(null);
  const byName = new Map<string, WorkPack<T>>();
  const rootRows: WorkPackRow<T>[] = [];
  for (const item of items) {
    const title = titleOf(item);
    const part = readWorkPackPart(title);
    if (!part) {
      rootRows.push({ kind: 'work', item, label: title });
      continue;
    }
    let pack = byName.get(part.name);
    if (!pack) {
      pack = { kind: 'pack', name: part.name, members: [] };
      byName.set(part.name, pack);
      rootRows.push(pack);
    }
    const label = `第${chineseNumber(part.ordinal)}部${part.subtitle ? `·${part.subtitle}` : ''}`;
    pack.members.push({ kind: 'work', item, label, ordinal: part.ordinal });
  }

  for (const pack of byName.values()) {
    pack.members.sort((a, b) => a.ordinal - b.ordinal || a.label.localeCompare(b.label, 'zh-CN'));
  }
  const selectedName = controlled ? controlled.name : selection?.scope === scope ? selection.name : null;
  const pack = selectedName ? byName.get(selectedName) : undefined;
  return {
    pack,
    rootRows,
    rows: pack?.members ?? rootRows,
    open: (name: string) => controlled ? controlled.setName(name) : setSelection({ scope, name }),
    close: () => controlled ? controlled.setName(null) : setSelection(null),
  };
}

export function WorkPackRows<T>({
  rows,
  open,
  renderWork,
  selectedPackName,
  hideChevron = false,
}: {
  readonly rows: readonly WorkPackRow<T>[];
  readonly open: (name: string) => void;
  readonly renderWork: (item: T, label: string) => React.ReactElement;
  readonly selectedPackName?: string | null;
  readonly hideChevron?: boolean;
}): React.ReactElement {
  return (
    <>
      {rows.map((row) =>
        row.kind === 'work' ? renderWork(row.item, row.label) : (
          <button
            key={row.name}
            type="button"
            className="nav-row"
            data-od-id="work-package"
            aria-selected={selectedPackName === row.name ? true : undefined}
            onClick={() => open(row.name)}
          >
            <Icon name="folder" size={16} />
            <span className="grow">{row.name}</span>
            <span className="sub">{row.members.length} 部</span>
            {!hideChevron && <Icon name="chevR" size={14} />}
          </button>
        ),
      )}
    </>
  );
}
