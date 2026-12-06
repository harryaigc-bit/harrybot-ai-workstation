import { useState } from 'react';
import { GENERAL_LIBRARY_PROJECT_ID } from '@hairuibo/ipc-contracts';
import type { CharacterIpMode } from '@hairuibo/shared-types';
import { Dialog } from '../shell/Dialog';
import { useFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import { useLoaded } from '../writing-desk/tabs/use-loaded';
import { CharacterAvatar } from './CharacterAvatar';
import { charactersFrom } from './character-shapes';
import { useCharacters } from './CharactersProvider';
import { IpImportModeFields } from './ImportToWorkDialog';

export function ImportIpToCollectionDialog({ collectionId, onClose }: {
  readonly collectionId: string;
  readonly onClose: () => void;
}): React.ReactElement {
  const characters = useCharacters();
  const { toast } = useFeedback();
  const { data: actors, error } = useLoaded(async () =>
    charactersFrom(await window.hairuiboAPI.listCharactersByProject({ projectId: GENERAL_LIBRARY_PROJECT_ID }))
      .filter(({ archivedAt }) => !archivedAt), GENERAL_LIBRARY_PROJECT_ID);
  const [chosen, setChosen] = useState<string[]>([]);
  const [mode, setMode] = useState<CharacterIpMode>('full_copy');
  const [busy, setBusy] = useState(false);
  const [failures, setFailures] = useState<string[]>([]);
  const [imported, setImported] = useState<string[]>([]);

  const submit = async () => {
    setBusy(true);
    setFailures([]);
    const failed: string[] = [];
    for (const id of chosen) {
      try {
        await characters.importCharacter(id, collectionId, mode);
        setImported((current) => [...current, id]);
        setChosen((current) => current.filter((item) => item !== id));
      } catch (cause: unknown) {
        const name = actors?.find((item) => item.id === id)?.name ?? '角色';
        failed.push(name + '：' + describeIpcError(cause));
      }
    }
    if (failed.length === 0) {
      toast('已引入 ' + (imported.length + chosen.length) + ' 个个人 IP。');
      onClose();
    } else {
      setFailures(failed);
      setBusy(false);
    }
  };

  return <Dialog title="从通用角色库引入 IP" dataOdId="import-ip-to-collection" onClose={onClose} busy={busy}
    lead={characters.collection?.name} footer={<>
      <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>关闭</button>
      <button type="button" className="btn btn-primary" disabled={busy || !chosen.length || characters.readOnly}
        onClick={() => void submit()}>{busy ? '正在引入…' : '引入所选角色'}</button>
    </>}>
    {error ? <p role="alert">{error}</p> : actors === null ? <p role="status">正在读取演员库…</p>
      : !actors.length ? <p className="muted">通用角色库还没有个人 IP。</p>
      : <div className="group character-ip-targets" role="group" aria-label="选择个人 IP">
        {actors.map((actor) => <label key={actor.id} className="item">
          <input type="checkbox" checked={chosen.includes(actor.id)} disabled={busy || imported.includes(actor.id)}
            onChange={(event) => {
              const checked = event.target.checked;
              setChosen((current) => checked ? [...current, actor.id] : current.filter((id) => id !== actor.id));
            }} />
          <CharacterAvatar projectId={GENERAL_LIBRARY_PROJECT_ID} id={actor.id} stateId={actor.defaultStateId} name={actor.name} />
          <span className="t"><b>{actor.name}</b>{actor.roleLabel && <small>{actor.roleLabel}</small>}</span>
          {imported.includes(actor.id) && <span className="tag ok">已引入</span>}
        </label>)}
      </div>}
    {actors?.length ? <IpImportModeFields mode={mode} onChange={setMode} disabled={busy} /> : null}
    {failures.length > 0 && <ul role="alert" className="pstate bad">{failures.map((message, index) =>
      <li key={index}>{message}</li>)}</ul>}
  </Dialog>;
}
