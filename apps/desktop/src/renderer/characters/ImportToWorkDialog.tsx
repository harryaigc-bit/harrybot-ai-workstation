import { useEffect, useState } from 'react';
import { readCharacterIpAppearances, type CharacterIpMode } from '@hairuibo/shared-types';
import { Dialog } from '../shell/Dialog';
import { describeIpcError } from '../shell/ipc-error';
import { useFeedback } from '../shell/FeedbackProvider';
import { PLATFORM_LABELS, useCharacters, type CharacterWorkTarget } from './CharactersProvider';
import { statesFrom } from './character-shapes';

export function IpImportModeFields({ mode, onChange, disabled }: {
  readonly mode: CharacterIpMode;
  readonly onChange: (mode: CharacterIpMode) => void;
  readonly disabled: boolean;
}): React.ReactElement {
  return <fieldset className="group character-ip-fieldset" disabled={disabled}>
    <legend>导入方式</legend>
    <label className="item"><input type="radio" name="ip-mode" checked={mode === 'skeleton_link'}
      onChange={() => onChange('skeleton_link')} /><span className="t"><b>外貌与视觉参考复用（推荐）</b><small>姓名、脸型外貌描述与视觉参考图（不带入其他作品标签与剧情）</small></span></label>
    <label className="item"><input type="radio" name="ip-mode" checked={mode === 'full_copy'}
      onChange={() => onChange('full_copy')} /><span className="t"><b>完整复制</b><small>同步复制全部形象状态、视觉资产与声纹</small></span></label>
  </fieldset>;
}

export function ImportToWorkDialog({
  characterId,
  onClose,
}: {
  readonly characterId: string;
  readonly onClose: () => void;
}): React.ReactElement {
  const characters = useCharacters();
  const { toast } = useFeedback();
  const [options, setOptions] = useState<readonly CharacterWorkTarget[] | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [mode, setMode] = useState<CharacterIpMode>('skeleton_link');
  const [linkedCollectionIds, setLinkedCollectionIds] = useState<ReadonlySet<string>>(new Set());
  const supportsIp = Boolean(window.hairuiboAPI.transferCharacterBetweenProjects);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const source = characters.characters.find((item) => item.id === characterId);
  const groups = new Map<string | null, CharacterWorkTarget[]>();
  for (const item of options ?? []) {
    const batch = groups.get(item.packName);
    if (batch) batch.push(item);
    else groups.set(item.packName, [item]);
  }

  const toggle = (ids: readonly string[], checked: boolean) => {
    setChosen((current) => checked ? [...new Set([...current, ...ids])] : current.filter((id) => !ids.includes(id)));
  };

  useEffect(() => {
    let alive = true;
    characters
      .workCollections()
      .then((list) => {
        if (!alive) return;
        setOptions(list);
        setChosen(list[0] ? [list[0].id] : []);
      })
      .catch((error: unknown) => {
        if (alive) setProblem(describeIpcError(error));
      });
    if (source && window.hairuiboAPI.getCharacterWithStates) {
      void window.hairuiboAPI
        .getCharacterWithStates({ projectId: characters.projectId, characterId: source.id })
        .then((res) => {
          if (!alive) return;
          const def = statesFrom(res).find((s) => s.id === source.defaultStateId);
          const ids = new Set(
            readCharacterIpAppearances(def?.metadata)
              .filter((entry) => entry.projectId === characters.workProjectId)
              .map((entry) => entry.collectionId),
          );
          setLinkedCollectionIds(ids);
        })
        .catch(() => undefined);
    }
    return () => {
      alive = false;
    };
    // the list is read once when the dialog opens
  }, []);

  const submit = (): void => {
    if (!chosen.length || busy) return;
    setBusy(true);
    setProblem(null);
    characters
      .importCharacter(characterId, supportsIp ? chosen : chosen[0]!, mode)
      .then((name) => {
        const target = options?.find((item) => item.id === chosen[0]);
        toast(chosen.length === 1 ? `已把「${name}」导入到合集「${target?.name ?? ''}」` : `已创建 ${chosen.length} 个作品角色副本。`);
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
      lead={`为「${source?.name ?? '角色'}」创建作品内独立档案，并在母版保留参演记录。`}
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
            disabled={!chosen.length || busy}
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
        <div role={supportsIp ? 'group' : 'radiogroup'} aria-label="导入到的合集" className="group character-ip-targets">
          {[...groups].map(([packName, members]) => (
            <fieldset className="character-ip-fieldset" key={packName ?? ''} disabled={busy}>
              <legend>{packName ?? '单部作品与独立合集'}</legend>
              {supportsIp && packName && <label className="item">
                <input type="checkbox" aria-label={`全选本系列 ${packName}`}
                  checked={members.every(({ id }) => chosen.includes(id))}
                  ref={(element) => {
                    if (element) element.indeterminate = members.some(({ id }) => chosen.includes(id)) &&
                      !members.every(({ id }) => chosen.includes(id));
                  }}
                  onChange={(event) => toggle(members.map(({ id }) => id), event.target.checked)} />
                <span className="t"><b>全选本系列</b></span>
              </label>}
              {members.map((item) => (
                <label key={item.id} className="item" data-od-id={`import-target-${item.id}`}>
                  <input
                    type={supportsIp ? 'checkbox' : 'radio'}
                    name="import-target"
                    checked={chosen.includes(item.id)}
                    onChange={(event) => supportsIp ? toggle([item.id], event.target.checked) : setChosen([item.id])}
                  />
                  <span className="t">
                    <b>{item.displayName}</b>
                    <small>{item.platform === undefined ? '' : PLATFORM_LABELS[item.platform]}</small>
                  </span>
                  {linkedCollectionIds.has(item.id) && <span className="tag ok">已关联</span>}
                </label>
              ))}
            </fieldset>
          ))}
        </div>
      )}
      {supportsIp && options?.length ? <IpImportModeFields mode={mode} onChange={setMode} disabled={busy} /> : null}
      {problem !== null && (
        <div className="pstate bad" role="alert">
          {problem}
        </div>
      )}
    </Dialog>
  );
}
