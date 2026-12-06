/**
 * 人物 tab: the people of the Work in the in-tab navigation (with 添加人物) and the selected
 * person's story-side page. People are 角色库 characters; adding one only records that the Work uses
 * them. Removing a person from the Work never touches the library character or the scenes.
 */
import { useState } from 'react';
import type { CastMemberDto, WorkDto } from '@hairuibo/ipc-contracts';
import { ConfirmDialog } from '../../shell/DialogKit';
import { useFeedback } from '../../shell/FeedbackProvider';
import { describeIpcError } from '../../shell/ipc-error';
import { useWritingDesk } from '../WritingDeskProvider';
import { Avatar } from './Avatar';
import { CastDetail } from './CastDetail';
import { CharacterPickerDialog } from './CharacterPickerDialog';
import { AddRow, TabNav } from './TabNav';
import { loadLibraryCharacters } from './library-characters';
import type { LibraryCharacter } from './library-characters';
import { useCast } from './use-cast';
import { buildCharacterSections, useCharacterListPreferences } from '../../characters/character-list-order';
import { Icon } from '../../shell/Icon';

type CastDialog =
  | { readonly kind: 'add'; readonly candidates: readonly LibraryCharacter[] }
  | { readonly kind: 'remove'; readonly member: CastMemberDto };

export function CastTab({ work }: { readonly work: WorkDto }): React.ReactElement {
  const { projectId, readOnly, patchWorkspace, setTab } = useWritingDesk();
  const { toast, showMenu } = useFeedback();
  const cast = useCast(work.storyId);
  const { listGroupMode } = useCharacterListPreferences();
  const members = buildCharacterSections(cast.members, listGroupMode).flatMap(({ rows }) => rows);
  const [chosen, setChosen] = useState<string | null>(null);
  const [dialog, setDialog] = useState<CastDialog | null>(null);

  const fail = (error: unknown): void =>
    toast(error instanceof Error ? error.message : describeIpcError(error));
  const selected = members.find(({ item }) => item.id === chosen)?.item ?? members[0]?.item ?? null;

  const openAddDialog = (): void => {
    loadLibraryCharacters(projectId, work.category)
      .then((library) => {
        const present = new Set(cast.members.map((member) => member.characterId));
        setDialog({
          kind: 'add',
          candidates: library.filter((character) => !present.has(character.id)),
        });
      })
      .catch(fail);
  };

  const openScene = (sceneId: string): void => {
    patchWorkspace({ nodeId: sceneId });
    setTab('outline');
  };

  return (
    <>
      <TabNav title="人物" footer="人物来自角色库，正式角色资产在角色库中管理。">
        <AddRow label="添加人物" odId="add-person" disabled={readOnly} onClick={openAddDialog} />
        {cast.loaded && cast.members.length > 0 && (
          <div className="u2-label">共 {cast.members.length} 位人物</div>
        )}
        {members.map(({ item: member, resolved }) => {
          const subtitle =
            [resolved.identity, resolved.group].filter(Boolean).join(' · ') ||
            resolved.traits[0] ||
            null;
          return (
            <button
              type="button"
              className="nav-row char cast-nav-row"
              key={member.id}
              data-cast={member.id}
              aria-selected={selected?.id === member.id}
              onClick={() => setChosen(member.id)}
              onContextMenu={(event) => {
                event.preventDefault();
                showMenu(event.clientX, event.clientY, [
                  {
                    label: '从本作品移除',
                    danger: true,
                    disabled: readOnly,
                    run: () => setDialog({ kind: 'remove', member }),
                  },
                ]);
              }}
            >
              <Avatar id={member.characterId} name={member.name} />
              <div className="cast-row-body">
                <div className="cast-row-top">
                  <span className="grow">{member.name}</span>
                  <span className="tag cast-row-badge" data-tier={resolved.tier ?? undefined}>
                    {resolved.roleLabel ?? '未设置'}
                  </span>
                </div>
                {subtitle && <span className="cast-row-sub">{subtitle}</span>}
              </div>
            </button>
          );
        })}
        {cast.loaded && cast.members.length === 0 && (
          <div className="muted" style={{ padding: 10, fontSize: 13 }}>
            还没有人物
          </div>
        )}
      </TabNav>
      <div className="u3-body" id="body" data-od-id="cast-tab">
        {cast.error && (
          <div className="col">
            <div className="pstate bad" role="alert">
              <b>无法读取人物</b>
              {cast.error}
            </div>
          </div>
        )}
        {!cast.error && !cast.loaded && (
          <div className="col">
            <p className="lead">正在读取人物…</p>
          </div>
        )}
        {cast.loaded && selected && (
          <CastDetail
            key={selected.id}
            member={selected}
            cast={cast}
            readOnly={readOnly}
            onOpenScene={openScene}
          />
        )}
        {cast.loaded && !selected && (
          <div className="col">
            <h1 className="h-page">人物</h1>
            <div className="sect-head" />
            <div className="pending">
              <Icon name="user" size={28} />
              <b>还没有人物</b>
              <button
                type="button"
                className="btn btn-secondary sm"
                disabled={readOnly}
                onClick={openAddDialog}
              >
                <Icon name="plus" size={15} />
                添加人物
              </button>
            </div>
          </div>
        )}
      </div>
      {dialog?.kind === 'add' && (
        <CharacterPickerDialog
          title="添加人物"
          lead="从角色库中选择；这里只记录他在这部作品里的定位与目标。"
          candidates={dialog.candidates}
          onPick={async (characterId) => {
            const member = await cast.add(characterId);
            setChosen(member.id);
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'remove' && (
        <ConfirmDialog
          title="从本作品移除人物"
          body={`将把“${dialog.member.name}”从这部作品的人物中移除，同时清除他在这里的故事定位与目标。角色库中的角色和各场的出场记录不受影响。`}
          okLabel="移除"
          danger
          onConfirm={() => cast.remove(dialog.member.id)}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}
