import { useMemo, useState } from 'react';
import { readCharacterIpOrigin, type Character } from '@hairuibo/shared-types';
import type { WorkDto } from '@hairuibo/ipc-contracts';
import { Dialog } from '../shell/Dialog';
import { useFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import { useLoaded } from '../writing-desk/tabs/use-loaded';
import { CharacterAvatar } from './CharacterAvatar';
import { charactersFrom, statesFrom } from './character-shapes';
import { useCharacters } from './CharactersProvider';

interface WorkCharacterCandidate {
  readonly character: Character;
  readonly workTitle: string;
  readonly linkedMasterName: string | null;
  readonly matchedMasterName: string | null;
}

function normalizeName(value: string): string {
  return value.replace(/[\s·・()（）【】[\]_-]/gu, '').toLocaleLowerCase();
}

export function CollectFromWorkDialog({
  onClose,
}: {
  readonly onClose: () => void;
}): React.ReactElement {
  const characters = useCharacters();
  const { toast } = useFeedback();
  const workProjectId = characters.workProjectId;
  const masterByNormalized = useMemo(() => {
    const map = new Map<string, string>();
    for (const actor of characters.characters) {
      if (actor.archivedAt) continue;
      const key = normalizeName(actor.name);
      if (key && !map.has(key)) map.set(key, actor.name);
    }
    return map;
  }, [characters.characters]);

  const { data: candidates, error } = useLoaded(async (): Promise<readonly WorkCharacterCandidate[]> => {
    if (!workProjectId) return [];
    const api = window.hairuiboAPI;
    const [workAnswer, charAnswer] = await Promise.all([
      api.listWorks({ projectId: workProjectId }),
      api.listCharactersByProject({ projectId: workProjectId }),
    ]);
    const worksByCollection = new Map<string, WorkDto>(
      workAnswer.records
        .filter((work) => Boolean(work.collectionId))
        .map((work) => [work.collectionId!, work]),
    );
    const active = charactersFrom(charAnswer).filter(
      (item) => !item.archivedAt && worksByCollection.has(item.collectionId),
    );
    const rows = await Promise.all(
      active.map(async (item): Promise<WorkCharacterCandidate> => {
        const work = worksByCollection.get(item.collectionId);
        let linkedMasterName: string | null = null;
        try {
          const detail = await api.getCharacterWithStates({
            projectId: workProjectId,
            characterId: item.id,
          });
          const defaultState = statesFrom(detail).find((s) => s.id === item.defaultStateId);
          const origin = readCharacterIpOrigin(defaultState?.metadata);
          if (origin) linkedMasterName = origin.generalCharacterName;
        } catch {
          // Ignore individual fetch failure; still allow collection.
        }
        return {
          character: item,
          workTitle: work?.title ?? '未绑定作品',
          linkedMasterName,
          matchedMasterName: masterByNormalized.get(normalizeName(item.name)) ?? null,
        };
      }),
    );
    return rows.sort((a, b) =>
      a.workTitle.localeCompare(b.workTitle, 'zh-CN', { numeric: true }) ||
      a.character.name.localeCompare(b.character.name, 'zh-CN'),
    );
  }, `${workProjectId}:${characters.characters.length}`);

  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [failures, setFailures] = useState<string[]>([]);
  const [collected, setCollected] = useState<string[]>([]);

  const visible = useMemo(() => {
    if (!candidates) return null;
    const q = search.trim().toLocaleLowerCase();
    if (!q) return candidates;
    return candidates.filter((entry) =>
      [entry.character.name, entry.workTitle, entry.linkedMasterName, entry.matchedMasterName].some(
        (v) => v?.toLocaleLowerCase().includes(q),
      ),
    );
  }, [candidates, search]);

  const submit = async (): Promise<void> => {
    if (!chosen.length || busy) return;
    setBusy(true);
    setFailures([]);
    const errors: string[] = [];
    let count = 0;
    for (const id of chosen) {
      try {
        await characters.collectFromWork(id);
        count += 1;
        setCollected((prev) => [...prev, id]);
        setChosen((prev) => prev.filter((item) => item !== id));
      } catch (failure: unknown) {
        const name = candidates?.find((c) => c.character.id === id)?.character.name ?? '角色';
        errors.push(`${name}：${describeIpcError(failure)}`);
      }
    }
    if (errors.length === 0) {
      toast(`已收录并整合 ${collected.length + count} 个人物到通用角色库`);
      onClose();
    } else {
      setFailures(errors);
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="从作品收录人物到通用角色库"
      lead="仅抽取姓名、脸部外貌与声线信息进入通用 IP 母版（不带入剧情、性格和作品标签）；同名人物会自动整合，不重复建副本。"
      wide
      busy={busy}
      onClose={onClose}
      dataOdId="collect-from-work-dialog"
      footer={
        <>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            data-od-id="collect-from-work-submit"
            disabled={busy || !chosen.length || !workProjectId}
            onClick={() => void submit()}
          >
            {busy ? '收录整合中…' : chosen.length > 0 ? `收录并整合（${chosen.length}）` : '收录并整合'}
          </button>
        </>
      }
    >
      {!workProjectId ? (
        <p className="muted">请先打开一个项目，再从作品中收录人物。</p>
      ) : (
        <>
          <div className="field" style={{ marginBottom: 10 }}>
            <input
              type="search"
              className="input"
              aria-label="筛选作品人物"
              placeholder="搜索角色姓名或所属作品…"
              disabled={busy}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          {error ? (
            <p role="alert">{error}</p>
          ) : visible === null ? (
            <p className="muted" role="status">
              正在读取作品中的角色列表……
            </p>
          ) : visible.length === 0 ? (
            <p className="muted">{search.trim() ? '没有匹配的作品人物。' : '当前项目中还没有角色。'}</p>
          ) : (
            <div className="group character-ip-targets char-import-targets" role="group" aria-label="选择要收录的作品人物">
              {visible.map(({ character, workTitle, linkedMasterName, matchedMasterName }) => {
                const done = collected.includes(character.id);
                return (
                  <label key={character.id} className="item" data-od-id={`collect-work-char-${character.id}`}>
                    <input
                      type="checkbox"
                      checked={chosen.includes(character.id)}
                      disabled={busy || done}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        setChosen((prev) =>
                          checked ? [...prev, character.id] : prev.filter((id) => id !== character.id),
                        );
                      }}
                    />
                    <CharacterAvatar
                      projectId={workProjectId}
                      id={character.id}
                      stateId={character.defaultStateId}
                      name={character.name}
                    />
                    <span className="t">
                      <b>{character.name}</b>
                      <small>{workTitle}</small>
                    </span>
                    {done ? (
                      <span className="tag ok">已整合</span>
                    ) : linkedMasterName ? (
                      <span className="tag">已关联 · {linkedMasterName}</span>
                    ) : matchedMasterName ? (
                      <span className="tag">将合并到 {matchedMasterName}</span>
                    ) : (
                      <span className="tag">新建 IP</span>
                    )}
                  </label>
                );
              })}
            </div>
          )}
          {failures.length > 0 && (
            <ul role="alert" className="pstate bad" style={{ marginTop: 10 }}>
              {failures.map((msg, idx) => (
                <li key={idx}>{msg}</li>
              ))}
            </ul>
          )}
        </>
      )}
    </Dialog>
  );
}
