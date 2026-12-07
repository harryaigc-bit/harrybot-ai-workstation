/**
 * The 角色库 dialogs: add / rename a 合集 or 角色, delete a 合集 (only when empty) and delete a 角色
 * (after the engine's reference check; a referenced character needs an explicit second confirmation).
 */
import { useEffect, useState } from 'react';
import type { CharacterDeleteGuardResult } from '@hairuibo/shared-types';
import { describeIpcError } from '../shell/ipc-error';
import { Dialog } from '../shell/Dialog';
import { ConfirmDialog, TextPromptDialog } from '../shell/DialogKit';
import { useFeedback } from '../shell/FeedbackProvider';
import { useCharacters } from './CharactersProvider';
import type { CharactersValue } from './CharactersProvider';
import { ImportToWorkDialog } from './ImportToWorkDialog';
import { AddCharacterDialog } from './AddCharacterDialog';
import { CollectFromWorkDialog } from './CollectFromWorkDialog';
import { CharacterAvatarDialog } from './CharacterAvatarDialog';
import { CharacterTagDialog } from './CharacterTagDialog';

const NAME_LIMIT = 100;
const COLLECTION_NAME_LIMIT = 200;

function DeleteCharacterDialog({
  id,
  characters,
  onClose,
}: {
  readonly id: string;
  readonly characters: CharactersValue;
  readonly onClose: () => void;
}): React.ReactElement {
  const { toast } = useFeedback();
  const target = characters.characters.find((item) => item.id === id);
  const [guard, setGuard] = useState<CharacterDeleteGuardResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    characters
      .checkDelete(id)
      .then((result) => {
        if (live) setGuard(result);
      })
      .catch((error: unknown) => {
        if (live) setProblem(describeIpcError(error));
      });
    return () => {
      live = false;
    };
    // The check runs once per opened dialog.
  }, [id]);

  const name = target?.name ?? '该角色';
  if (guard === null) {
    return (
      <Dialog
        title={`删除角色「${name}」？`}
        onClose={onClose}
        dataOdId="confirm-dialog"
        footer={
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            取消
          </button>
        }
      >
        <div role={problem ? 'alert' : 'status'}>{problem ?? '正在检查该角色被哪些内容引用……'}</div>
      </Dialog>
    );
  }
  return (
    <ConfirmDialog
      title={`删除角色「${name}」？`}
      okLabel="删除角色"
      danger
      requireCheck="我了解这会删除正式角色，且无法恢复"
      body={
        <>
          这是删除<b>正式角色实体</b>，不会被静默级联处理。
          {guard.references.length > 0 ? (
            <>
              <br />
              该角色目前被引用于：
              {guard.references.map((reference, index) => (
                <div key={`${reference.sourceType}-${reference.sourceId}-${index}`}>
                  · {reference.description}
                </div>
              ))}
            </>
          ) : (
            <>
              <br />
              该角色目前没有被其他内容引用。
            </>
          )}
          <br />
          如果只想从某个作品的关系图中移除，请在作品集中操作——那不会删除角色。
        </>
      }
      onConfirm={async () => {
        await characters.deleteCharacter(id, !guard.canDelete);
        toast('已删除角色');
      }}
      onClose={onClose}
    />
  );
}

export function CharacterDialogs(): React.ReactElement | null {
  const characters = useCharacters();
  const { toast } = useFeedback();
  const { dialog, closeDialog } = characters;
  if (dialog === null) return null;

  const nameRule =
    (limit: number, what: string) =>
    (value: string): string | null => {
      if (value === '') return `请填写${what}。`;
      return [...value].length > limit ? `${what}最多 ${limit} 个字符。` : null;
    };

  switch (dialog.kind) {
    case 'avatar': {
      const target = characters.characters.find((item) => item.id === dialog.id);
      return target ? (
        <CharacterAvatarDialog
          key={`${characters.projectId}:${target.defaultStateId}`}
          character={target}
          onClose={closeDialog}
        />
      ) : null;
    }
    case 'label': {
      const target = characters.characters.find((item) => item.id === dialog.id);
      return target ? (
        <CharacterTagDialog
          key={`label:${target.id}`}
          character={target}
          collectionCharacters={characters.charactersOf(target.collectionId)}
          onClose={closeDialog}
        />
      ) : null;
    }
    case 'add-collection':
      return (
        <TextPromptDialog
          title="添加合集"
          label="合集名称"
          okLabel="添加"
          maxLength={COLLECTION_NAME_LIMIT}
          validate={nameRule(COLLECTION_NAME_LIMIT, '合集名称')}
          onSubmit={(name) => characters.createCollection(name)}
          onClose={closeDialog}
        />
      );
    case 'rename-collection': {
      const target = [
        ...characters.collectionsOf('MOVIE'),
        ...characters.collectionsOf('SHORT_DRAMA'),
      ].find((item) => item.id === dialog.id);
      const bound = characters.workOf(dialog.id);
      return (
        <TextPromptDialog
          title="重命名合集"
          label="合集名称"
          okLabel="保存"
          initialValue={target?.name ?? ''}
          maxLength={COLLECTION_NAME_LIMIT}
          validate={nameRule(COLLECTION_NAME_LIMIT, '合集名称')}
          onSubmit={async (name) => {
            await characters.renameCollection(dialog.id, name);
            if (bound) toast('已同步更新作品名称');
          }}
          onClose={closeDialog}
        />
      );
    }
    case 'delete-collection': {
      const target = [
        ...characters.collectionsOf('MOVIE'),
        ...characters.collectionsOf('SHORT_DRAMA'),
      ].find((item) => item.id === dialog.id);
      const count = characters.workCharactersOf(dialog.id).length;
      const bound = characters.workOf(dialog.id);
      // a collection can always be deleted: what is in it only makes the warning longer
      return (
        <ConfirmDialog
          title={`确认删除合集「${target?.name ?? ''}」？`}
          okLabel="确认删除"
          danger
          body={
            <>
              {count > 0 ? (
                <>
                  该合集包含以下内容，删除后将一并彻底清除且无法恢复：
                  <ul style={{ margin: '8px 0 0 18px' }} data-od-id="delete-collection-impact">
                    <li>{count} 个角色</li>
                  </ul>
                </>
              ) : (
                '该合集目前没有角色。'
              )}
              {bound && (
                <p style={{ margin: '8px 0 0' }}>
                  它已与作品「{bound.title}」绑定。删除后作品仍保留，但不再有对应的角色库合集。
                </p>
              )}
              <p style={{ margin: '8px 0 0' }}>
                <b>此操作无法恢复。</b>
              </p>
            </>
          }
          onConfirm={() => characters.deleteCollection(dialog.id)}
          onClose={closeDialog}
        />
      );
    }
    case 'add-character':
      return <AddCharacterDialog initialMode="manual" onClose={closeDialog} />;
    case 'rename-character': {
      const target = characters.characters.find((item) => item.id === dialog.id);
      return (
        <TextPromptDialog
          title="重命名角色"
          label="角色名称"
          okLabel="保存"
          initialValue={target?.name ?? ''}
          maxLength={NAME_LIMIT}
          validate={nameRule(NAME_LIMIT, '角色名称')}
          onSubmit={(name) => characters.renameCharacter(dialog.id, name)}
          onClose={closeDialog}
        />
      );
    }
    case 'delete-character':
      return <DeleteCharacterDialog id={dialog.id} characters={characters} onClose={closeDialog} />;
    case 'import-character':
      return (
        <ImportToWorkDialog
          characterId={dialog.id}
          initialSourceStateId={dialog.sourceStateId}
          onClose={closeDialog}
        />
      );
    case 'import-ip-to-collection':
      return (
        <AddCharacterDialog collectionId={dialog.id} initialMode="import" onClose={closeDialog} />
      );
    case 'collect-from-work':
      return <CollectFromWorkDialog onClose={closeDialog} />;
  }
}
