/**
 * 世界观 tab: in-tab navigation (世界规则 / 阵营 · 组织) and the two panes. Entries are Story Engine
 * world entries; faction members are references to 角色库 characters. Which pane is open is a
 * device-local preference of the Work.
 */
import { useState } from 'react';
import type { WorkDto, WorldEntryDto } from '@hairuibo/ipc-contracts';
import { ConfirmDialog, TextPromptDialog } from '../../shell/DialogKit';
import { useFeedback } from '../../shell/FeedbackProvider';
import { describeIpcError } from '../../shell/ipc-error';
import { useWritingDesk } from '../WritingDeskProvider';
import { CharacterPickerDialog } from './CharacterPickerDialog';
import { NavRow, TabNav } from './TabNav';
import { FactionsPane, RulesPane } from './WorldPanes';
import { loadLibraryCharacters } from './library-characters';
import type { LibraryCharacter } from './library-characters';
import { useWorld } from './use-world';
import type { EditableWorldKind } from './use-world';
import type { WorldSection } from '../../../shared/world-bible';
import { WorldBibleDialog } from './WorldBible';

type WorldView = 'rules' | 'factions';

type WorldDialog =
  | {
      readonly kind: 'setting';
      readonly section: WorldSection;
      readonly entry: WorldEntryDto | undefined;
    }
  | { readonly kind: 'add'; readonly entryKind: EditableWorldKind }
  | { readonly kind: 'remove'; readonly entry: WorldEntryDto }
  | {
      readonly kind: 'member';
      readonly entry: WorldEntryDto;
      readonly candidates: readonly LibraryCharacter[];
    };

const ADD_COPY: Readonly<Record<EditableWorldKind, { title: string; label: string }>> = {
  RULE: { title: '添加世界规则', label: '规则名称' },
  FACTION: { title: '添加阵营 / 组织', label: '名称' },
  SETTING: { title: '添加背景设定', label: '名称' },
};

export function WorldTab({ work }: { readonly work: WorkDto }): React.ReactElement {
  const { projectId, readOnly, workspace, patchWorkspace } = useWritingDesk();
  const { toast } = useFeedback();
  const world = useWorld(work.storyId);
  const [view, setView] = useState<WorldView>(workspace.subView?.world ?? 'rules');
  const [dialog, setDialog] = useState<WorldDialog | null>(null);

  const fail = (error: unknown): void =>
    toast(error instanceof Error ? error.message : describeIpcError(error));
  const pick = (next: WorldView): void => {
    setView(next);
    patchWorkspace({ subView: { world: next } });
  };
  const close = (): void => setDialog(null);

  const openMemberPicker = (entry: WorldEntryDto): void => {
    loadLibraryCharacters(projectId, work.category)
      .then((library) => {
        const present = new Set(entry.links.map((link) => link.characterId));
        setDialog({
          kind: 'member',
          entry,
          candidates: library.filter((character) => !present.has(character.id)),
        });
      })
      .catch(fail);
  };

  return (
    <>
      <TabNav title="世界观">
        <NavRow
          icon="globe"
          label="世界设定"
          count={world.settings.length + world.rules.length}
          selected={view === 'rules'}
          pick="rules"
          onClick={() => pick('rules')}
        />
        <NavRow
          icon="users"
          label="阵营 / 组织"
          count={world.factions.length}
          selected={view === 'factions'}
          pick="factions"
          onClick={() => pick('factions')}
        />
      </TabNav>
      <div className="u3-body" id="body" data-od-id="world-tab">
        {world.error && (
          <div className="col">
            <div className="pstate bad" role="alert">
              <b>无法读取世界观</b>
              {world.error}
            </div>
          </div>
        )}
        {!world.error && !world.loaded && (
          <div className="col">
            <p className="lead">正在读取世界观…</p>
          </div>
        )}
        {world.loaded && view === 'rules' && (
          <RulesPane
            world={world}
            readOnly={readOnly}
            onAdd={() => setDialog({ kind: 'add', entryKind: 'RULE' })}
            onRemove={(entry) => setDialog({ kind: 'remove', entry })}
            onOpenSetting={(section, entry) => setDialog({ kind: 'setting', section, entry })}
          />
        )}
        {world.loaded && view === 'factions' && (
          <FactionsPane
            world={world}
            readOnly={readOnly}
            onAdd={() => setDialog({ kind: 'add', entryKind: 'FACTION' })}
            onRemove={(entry) => setDialog({ kind: 'remove', entry })}
            onAddMember={openMemberPicker}
            onRemoveMember={(linkId) => {
              world.removeMember(linkId).catch(fail);
            }}
          />
        )}
      </div>
      {dialog?.kind === 'setting' && (
        <WorldBibleDialog
          section={dialog.section}
          entry={dialog.entry}
          world={world}
          readOnly={readOnly}
          onClose={close}
        />
      )}
      {dialog?.kind === 'add' && (
        <TextPromptDialog
          title={ADD_COPY[dialog.entryKind].title}
          label={ADD_COPY[dialog.entryKind].label}
          okLabel="添加"
          maxLength={200}
          onSubmit={(title) => world.create(dialog.entryKind, title)}
          onClose={close}
        />
      )}
      {dialog?.kind === 'remove' && (
        <ConfirmDialog
          title={dialog.entry.kind === 'RULE' ? '删除世界规则' : '删除阵营 / 组织'}
          body={
            dialog.entry.kind === 'RULE'
              ? `将删除世界规则“${dialog.entry.title}”，此操作不能撤销。`
              : `将删除“${dialog.entry.title}”及其成员关联，此操作不能撤销；成员角色本身不受影响，作品关系图将不再读取它。`
          }
          okLabel="删除"
          danger
          onConfirm={() => world.remove(dialog.entry.id)}
          onClose={close}
        />
      )}
      {dialog?.kind === 'member' && (
        <CharacterPickerDialog
          title="添加成员"
          lead={`从角色库中选择“${dialog.entry.title}”的成员；这里只记录他属于该阵营 / 组织。`}
          candidates={dialog.candidates}
          onPick={(characterId) => world.addMember(dialog.entry.id, characterId)}
          onClose={close}
        />
      )}
    </>
  );
}
