/** Picks one 角色库 character that is not used yet; says so plainly when there is none to pick. */
import { FormDialog } from '../../shell/DialogKit';
import type { LibraryCharacter } from './library-characters';

export function CharacterPickerDialog({
  title,
  lead,
  candidates,
  onPick,
  onClose,
}: {
  readonly title: string;
  readonly lead: string;
  readonly candidates: readonly LibraryCharacter[];
  readonly onPick: (characterId: string) => Promise<unknown>;
  readonly onClose: () => void;
}): React.ReactElement {
  if (candidates.length === 0) {
    return (
      <FormDialog
        title={title}
        lead="角色库中没有可以添加的角色。请先在角色库中创建角色，或已全部加入。"
        fields={[]}
        okLabel="知道了"
        cancellable={false}
        onSubmit={() => undefined}
        onClose={onClose}
      />
    );
  }
  return (
    <FormDialog
      title={title}
      lead={lead}
      fields={[
        {
          id: 'c',
          label: '角色',
          type: 'select',
          options: candidates.map((candidate) => ({ value: candidate.id, label: candidate.name })),
        },
      ]}
      okLabel="添加"
      onSubmit={(values) => onPick(values['c'] ?? '')}
      onClose={onClose}
    />
  );
}
