import { useState } from 'react';
import type { CharacterLookReuseOption } from '@hairuibo/ipc-contracts';
import { Dialog } from '../shell/Dialog';
import { useFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import { useLoaded } from '../writing-desk/tabs/use-loaded';
import { useCharacters } from './CharactersProvider';

function optionKey(option: CharacterLookReuseOption): string {
  return option.source + ':' + option.stateId;
}

export function CharacterLookReuseDialog({ characterId, onClose }: {
  readonly characterId: string;
  readonly onClose: () => void;
}): React.ReactElement {
  const characters = useCharacters();
  const { toast } = useFeedback();
  const projectId = characters.workProjectId;
  const target = characters.general ? 'ip' : 'work';
  const request = { projectId, target, characterId } as const;
  const { data, error } = useLoaded(async () =>
    (await window.hairuiboAPI.listCharacterLookReuseOptions!(request)).options,
  JSON.stringify([projectId, target, characterId]));
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<readonly CharacterLookReuseOption[]>([]);
  const [copied, setCopied] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<readonly string[]>([]);
  const query = search.trim().toLocaleLowerCase();
  const groups = new Map<string, CharacterLookReuseOption[]>();
  for (const option of data ?? []) {
    if (query && ![option.workTitle, option.stateName, option.characterName, option.preview].some((text) => text.toLocaleLowerCase().includes(query)))
      continue;
    const group = groups.get(option.workTitle);
    if (group) group.push(option);
    else groups.set(option.workTitle, [option]);
  }
  const submit = async () => {
    if (busy || !selected.length) return;
    setBusy(true);
    setProblems([]);
    const finished = new Set(copied);
    const remaining: CharacterLookReuseOption[] = [];
    const errors: string[] = [];
    let lastCopiedId: string | undefined;
    for (const option of selected) {
      try {
        const { state } = await characters.trackSave(window.hairuiboAPI.reuseCharacterLook!({
          ...request, source: option.source, sourceStateId: option.stateId,
        }));
        lastCopiedId = state.id;
        finished.add(optionKey(option));
      } catch (cause: unknown) {
        remaining.push(option);
        errors.push(option.stateName + '：' + describeIpcError(cause));
      }
    }
    if (lastCopiedId) {
      characters.refreshStates();
      characters.selectState(lastCopiedId);
    }
    if (remaining.length === 0) {
      toast('已复用 ' + finished.size + ' 套形象。');
      onClose();
      return;
    }
    setCopied(finished);
    setSelected(remaining);
    setProblems(errors);
    setBusy(false);
  };
  return <Dialog title="复用形象" lead={characters.general ? '将关联作品的形象保存到个人 IP。' : '复制到本部，按本部场次调整。'}
    dataOdId="character-look-reuse-dialog" busy={busy} wide onClose={onClose}
    footer={<>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>取消</button>
      <button type="button" className="btn btn-primary" disabled={!selected.length || busy}
        onClick={() => void submit()}>{busy ? '复制中…' : '复制形象'}</button>
    </>}>
    {error ? <p role="alert">{error}</p> : data === null ? <p role="status">正在读取可复用形象…</p>
      : data.length === 0 ? <p className="muted">同系列角色和关联个人 IP 暂无可复用形象。</p>
      : <>
        <input type="search" className="input" aria-label="搜索可复用形象" placeholder="搜索作品或形象"
          value={search} onChange={(event) => setSearch(event.target.value)} />
        <div className="character-ip-targets">
          {[...groups].map(([title, options]) => <fieldset key={title} className="character-ip-fieldset" disabled={busy}>
            <legend>{title}</legend>
            {options.map((option) => {
              const key = optionKey(option);
              const alreadyCopied = copied.has(key);
              return <label className="item" key={key}>
                <input type="checkbox" name="look-reuse-source" disabled={alreadyCopied}
                  checked={alreadyCopied || selected.some((item) => optionKey(item) === key)}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked;
                    setSelected((current) => checked ? [...current, option] : current.filter((item) => optionKey(item) !== key));
                  }} />
                <span className="t"><b>{option.stateName}</b><small>{[option.characterName, option.preview].filter(Boolean).join(' · ')}</small></span>
                {alreadyCopied && <span className="tag ok">已复制</span>}
              </label>;
            })}
          </fieldset>)}
          {!groups.size && <p className="muted">没有匹配的形象</p>}
        </div>
      </>}
    {problems.length > 0 && <ul className="pstate bad" role="alert">
      {problems.map((message, index) => <li key={index}>{message}</li>)}
    </ul>}
  </Dialog>;
}
