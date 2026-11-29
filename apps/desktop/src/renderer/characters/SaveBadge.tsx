/** The real save status of the 角色库 (the design's "已自动保存" indicator), following actual writes. */
import type { SaveStatus } from './CharactersProvider';

const SAVE_TEXT: Readonly<Record<SaveStatus, string>> = {
  saved: '已自动保存',
  saving: '保存中…',
  failed: '保存失败，请重试',
};

const SAVE_COLOR: Readonly<Record<SaveStatus, string | undefined>> = {
  saved: undefined,
  saving: 'var(--warn)',
  failed: 'var(--danger)',
};

export function SaveBadge({ status }: { readonly status: SaveStatus }): React.ReactElement {
  return (
    <span className="save-state" role="status" data-od-id="character-save">
      <i style={{ background: SAVE_COLOR[status] }} />
      {SAVE_TEXT[status]}
    </span>
  );
}
