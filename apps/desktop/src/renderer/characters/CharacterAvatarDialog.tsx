import { useState } from 'react';
import type { Character } from '@hairuibo/shared-types';
import { Dialog } from '../shell/Dialog';
import { describeIpcError } from '../shell/ipc-error';
import { DuplicateDialog } from '../writing-desk/tabs/AssetsTab';
import { AssetMedia } from './AssetMedia';
import { CHARACTER_AVATAR_ROLE } from './asset-slots';
import { useCharacters } from './CharactersProvider';
import { useStateAssets } from './use-state-assets';
import type { DuplicateChoice, DuplicateQuestion } from './use-state-assets';

export function CharacterAvatarDialog({
  character,
  onClose,
}: {
  character: Character;
  onClose: () => void;
}): React.ReactElement {
  const { projectId, trackSave, readOnly } = useCharacters();
  const assets = useStateAssets(projectId, character.defaultStateId, trackSave);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState<{
    question: DuplicateQuestion;
    answer: (choice: DuplicateChoice | null) => void;
  } | null>(null);
  const images = [
    ...new Map(
      assets.items
        .filter((item) => item.mimeType?.startsWith('image/') && item.role !== 'TURNAROUND')
        .map((item) => [item.assetId, item]),
    ).values(),
  ];
  const current =
    assets.bySlot(CHARACTER_AVATAR_ROLE) ??
    assets.bySlot('FACE_CLOSEUP') ??
    assets.bySlot('PORTRAIT') ??
    assets.bySlot('HALF_BODY') ??
    assets.bySlot('FULL_BODY');
  const run = async (action: () => Promise<unknown>): Promise<void> => {
    if (readOnly || busy || !assets.loaded) return;
    setBusy(true);
    setProblem(null);
    try {
      const result = await action();
      if (result !== false) onClose();
    } catch (error: unknown) {
      setProblem(describeIpcError(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Dialog
        title="角色头像"
        wide
        busy={busy}
        onClose={onClose}
        boxClass="character-avatar-dialog"
        footer={
          <>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !selected || !assets.loaded || readOnly}
              onClick={() => {
                if (selected) void run(() => assets.assign(CHARACTER_AVATAR_ROLE, selected));
              }}
            >
              应用
            </button>
          </>
        }
      >
        <div className="character-avatar-current">
          <AssetMedia
            projectId={projectId}
            asset={images.find((item) => item.assetId === selected) ?? current}
            label="当前头像"
          />
        </div>
        <div className="row-flex">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy || readOnly || !assets.loaded}
            onClick={() =>
              void run(() =>
                assets.attach(
                  CHARACTER_AVATAR_ROLE,
                  (question) => new Promise((answer) => setDuplicate({ question, answer })),
                ),
              )
            }
          >
            上传图片
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy || readOnly || !assets.bySlot(CHARACTER_AVATAR_ROLE)}
            onClick={() => void run(() => assets.detach(CHARACTER_AVATAR_ROLE))}
          >
            恢复默认
          </button>
        </div>
        <div className="character-avatar-options">
          {images.map((image) => (
            <button
              key={image.assetId}
              type="button"
              className="character-avatar-choice"
              aria-label={`选择头像 ${image.name}`}
              aria-pressed={(selected ?? current?.assetId) === image.assetId}
              disabled={busy || readOnly}
              onClick={() => setSelected(image.assetId)}
            >
              <AssetMedia projectId={projectId} asset={image} label={image.name} />
            </button>
          ))}
        </div>
        {(problem || assets.error) && (
          <div className="pstate bad" role="alert">
            {problem ?? assets.error}
          </div>
        )}
      </Dialog>
      {duplicate && (
        <DuplicateDialog
          question={duplicate.question}
          onAnswer={(choice) => {
            duplicate.answer(choice);
            setDuplicate(null);
          }}
        />
      )}
    </>
  );
}
