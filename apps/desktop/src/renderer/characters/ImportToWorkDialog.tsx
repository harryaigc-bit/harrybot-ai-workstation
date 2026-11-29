/**
 * 导入到作品: copies a 通用角色库 character into one 合集 of the open 作品 as an INDEPENDENT copy (see
 * general-transfer.ts). The author picks the 合集; nothing in the 通用角色库 changes, and the copy is not linked to it.
 */
import { useEffect, useState } from 'react';
import type { CharacterCollection } from '@hairuibo/shared-types';
import { Dialog } from '../shell/Dialog';
import { describeIpcError } from '../shell/ipc-error';
import { useFeedback } from '../shell/FeedbackProvider';
import { PLATFORM_LABELS, useCharacters } from './CharactersProvider';

export function ImportToWorkDialog({
  characterId,
  onClose,
}: {
  readonly characterId: string;
  readonly onClose: () => void;
}): React.ReactElement {
  const characters = useCharacters();
  const { toast } = useFeedback();
  const [options, setOptions] = useState<readonly CharacterCollection[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const source = characters.characters.find((item) => item.id === characterId);

  useEffect(() => {
    let alive = true;
    characters
      .workCollections()
      .then((list) => {
        if (!alive) return;
        setOptions(list);
        setChosen(list[0]?.id ?? null);
      })
      .catch((error: unknown) => {
        if (alive) setProblem(describeIpcError(error));
      });
    return () => {
      alive = false;
    };
    // the list is read once when the dialog opens
  }, []);

  const submit = (): void => {
    if (chosen === null || busy) return;
    setBusy(true);
    setProblem(null);
    characters
      .importCharacter(characterId, chosen)
      .then((name) => {
        const target = options?.find((item) => item.id === chosen);
        toast(`已把「${name}」导入到合集「${target?.name ?? ''}」`);
        onClose();
      })
      .catch((error: unknown) => {
        setProblem(describeIpcError(error));
        setBusy(false);
      });
  };

  return (
    <Dialog
      title="导入到作品"
      lead={`把「${source?.name ?? '角色'}」复制到当前作品的一个合集。导入的是独立副本，之后两边各自修改，互不影响。`}
      busy={busy}
      onClose={onClose}
      dataOdId="import-to-work-dialog"
      footer={
        <>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={chosen === null || busy}
            onClick={submit}
          >
            导入
          </button>
        </>
      }
    >
      {options === null && problem === null && <p className="muted">正在读取作品的合集……</p>}
      {options !== null && options.length === 0 && (
        <p className="muted" data-od-id="import-no-collection">
          当前作品还没有角色合集。先在角色库的电影台或短剧台里为作品创建合集，再来导入。
        </p>
      )}
      {options !== null && options.length > 0 && (
        <div role="radiogroup" aria-label="导入到的合集" className="group">
          {options.map((item) => (
            <label key={item.id} className="item" data-od-id={`import-target-${item.id}`}>
              <input
                type="radio"
                name="import-target"
                checked={chosen === item.id}
                onChange={() => setChosen(item.id)}
              />
              <span className="t">
                <b>{item.name}</b>
                <small>{item.platform === undefined ? '' : PLATFORM_LABELS[item.platform]}</small>
              </span>
            </label>
          ))}
        </div>
      )}
      {problem !== null && (
        <div className="pstate bad" role="alert">
          {problem}
        </div>
      )}
    </Dialog>
  );
}
