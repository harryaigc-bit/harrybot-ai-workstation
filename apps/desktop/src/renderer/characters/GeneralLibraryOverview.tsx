import { useState } from 'react';
import { readCharacterIpAppearances, type Character } from '@hairuibo/shared-types';
import { useLoaded } from '../writing-desk/tabs/use-loaded';
import { CharacterAvatar } from './CharacterAvatar';
import { statesFrom } from './character-shapes';
import { useCharacters } from './CharactersProvider';
import { readIpCastingFit, summarizeIpAppearance } from './general-profile-meta';
import { SaveBadge } from './SaveBadge';

function IpActorCard({ actor, canImport }: { readonly actor: Character; readonly canImport: boolean }): React.ReactElement {
  const { projectId, syncVersion, selectCharacter, openDialog } = useCharacters();
  const { data: meta, error } = useLoaded(async () => {
    const states = statesFrom(await window.hairuiboAPI.getCharacterWithStates({ projectId, characterId: actor.id }));
    const def = states.find(({ id }) => id === actor.defaultStateId);
    return {
      count: readCharacterIpAppearances(def?.metadata).length,
      summary: summarizeIpAppearance(def),
      castingFit: readIpCastingFit(def?.metadata),
    };
  }, JSON.stringify([projectId, actor.id, actor.defaultStateId, syncVersion]));
  return <article className="character-ip-card">
    <div className="character-ip-card-info">
      <CharacterAvatar projectId={projectId} id={actor.id} stateId={actor.defaultStateId} name={actor.name} size="lg" />
      <div>
        <h2>{actor.name}</h2>
        {meta?.summary && <p>{meta.summary}</p>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
          {meta?.castingFit && <span className="tag general-casting-fit-pill">戏路：{meta.castingFit}</span>}
          <span className="tag">{error ? '履历暂不可用' : meta === null ? '读取履历…' : '关联 ' + meta.count + ' 部作品'}</span>
        </div>
      </div>
    </div>
    <footer>
      <button type="button" className="btn btn-primary sm" onClick={() => selectCharacter(actor.id)}>核对与编辑</button>
      <button type="button" className="btn btn-secondary sm" disabled={!canImport}
        title={!canImport ? '请先打开可编辑的项目' : undefined}
        onClick={() => openDialog({ kind: 'import-character', id: actor.id })}>导入到作品…</button>
    </footer>
  </article>;
}

export function GeneralLibraryOverview({ canImport }: { readonly canImport: boolean }): React.ReactElement {
  const characters = useCharacters();
  const [search, setSearch] = useState('');
  const query = search.trim().toLocaleLowerCase();
  const actors = characters.collection ? characters.charactersOf(characters.collection.id) : [];
  const visible = actors.filter((actor) => !query ||
    [actor.name, actor.aliases].some((value) => value?.toLocaleLowerCase().includes(query)));

  return <>
    <div className="u3-top"><h1>通用角色库</h1><SaveBadge status={characters.saveStatus} /></div>
    <div className="u3-body character-ip-overview" data-od-id="general-library-overview">
      <div className="character-ip-toolbar">
        <input className="input" type="search" aria-label="搜索通用人物" placeholder="搜索人物姓名或别名"
          value={search} onChange={(event) => setSearch(event.target.value)} />
        <div style={{ display: 'inline-flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary"
            data-od-id="general-collect-from-work"
            disabled={!characters.workProjectId}
            title={!characters.workProjectId ? '请先打开一个项目' : undefined}
            onClick={() => characters.openDialog({ kind: 'collect-from-work' })}>从作品收录…</button>
          <button type="button" className="btn btn-primary"
            data-od-id="general-add-character"
            disabled={!characters.collection}
            onClick={() => characters.openDialog({ kind: 'add-character' })}>+ 新建通用人物</button>
        </div>
      </div>
      <p className="muted" data-od-id="general-library-note">
        跨作品 IP 形象母版 · 维护脸部外貌、声音与适合出演题材，核对各部作品信息并跨部复用状态（不属于任何单一作品）。
      </p>
      {characters.phase === 'failed' ? <p role="alert">{characters.message}</p>
        : characters.phase === 'loading' ? <p role="status">正在读取通用角色库…</p>
        : visible.length ? <div className="character-ip-grid">{visible.map((actor) =>
          <IpActorCard actor={actor} key={actor.id} canImport={canImport} />)}</div>
        : <p className="muted">{query ? '没有匹配的通用人物' : '还没有通用人物，可新建或直接从作品收录。'}</p>}
    </div>
  </>;
}
