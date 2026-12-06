import { useState } from 'react';
import { formatCharacterTagSummary, readCharacterIpAppearances, resolveCharacterTags, type Character } from '@hairuibo/shared-types';
import { useLoaded } from '../writing-desk/tabs/use-loaded';
import { CharacterAvatar } from './CharacterAvatar';
import { statesFrom } from './character-shapes';
import { useCharacters } from './CharactersProvider';
import { SaveBadge } from './SaveBadge';

function IpActorCard({ actor, canImport }: { readonly actor: Character; readonly canImport: boolean }): React.ReactElement {
  const { projectId, syncVersion, selectCharacter, openDialog } = useCharacters();
  const { data: count, error } = useLoaded(async () => {
    const states = statesFrom(await window.hairuiboAPI.getCharacterWithStates({ projectId, characterId: actor.id }));
    return readCharacterIpAppearances(states.find(({ id }) => id === actor.defaultStateId)?.metadata).length;
  }, JSON.stringify([projectId, actor.id, actor.defaultStateId, syncVersion]));
  const tags = formatCharacterTagSummary(resolveCharacterTags({
    roleLabel: actor.roleLabel, identity: actor.identity ?? null, tagMeta: actor.tagMeta,
  }));
  return <article className="character-ip-card">
    <div className="character-ip-card-info">
      <CharacterAvatar projectId={projectId} id={actor.id} stateId={actor.defaultStateId} name={actor.name} size="lg" />
      <div><h2>{actor.name}</h2>{tags && <p>{tags}</p>}
        <span className="tag">{error ? '履历暂不可用' : count === null ? '读取履历…' : '参演 ' + count + ' 部'}</span>
      </div>
    </div>
    <footer>
      <button type="button" className="btn btn-primary sm" onClick={() => selectCharacter(actor.id)}>编辑母版</button>
      <button type="button" className="btn btn-secondary sm" disabled={!canImport}
        title={!canImport ? '请先打开可编辑的项目' : undefined}
        onClick={() => openDialog({ kind: 'import-character', id: actor.id })}>派演到作品…</button>
    </footer>
  </article>;
}

export function GeneralLibraryOverview({ canImport }: { readonly canImport: boolean }): React.ReactElement {
  const characters = useCharacters();
  const [search, setSearch] = useState('');
  const query = search.trim().toLocaleLowerCase();
  const actors = characters.collection ? characters.charactersOf(characters.collection.id) : [];
  const visible = actors.filter((actor) => !query ||
    [actor.name, actor.roleLabel, actor.identity, actor.tagMeta?.group, ...(actor.tagMeta?.traits ?? [])]
      .some((value) => value?.toLocaleLowerCase().includes(query)));

  return <>
    <div className="u3-top"><h1>个人 IP 演员库</h1><SaveBadge status={characters.saveStatus} /></div>
    <div className="u3-body character-ip-overview" data-od-id="general-library-overview">
      <div className="character-ip-toolbar">
        <input className="input" type="search" aria-label="搜索个人 IP" placeholder="搜索姓名或角色标签"
          value={search} onChange={(event) => setSearch(event.target.value)} />
        <button type="button" className="btn btn-primary" disabled={!characters.collection}
          onClick={() => characters.openDialog({ kind: 'add-character' })}>+ 新建个人 IP</button>
      </div>
      <p className="muted" data-od-id="general-library-note">演员母版不属于任何作品，可跨项目派演。</p>
      {characters.phase === 'failed' ? <p role="alert">{characters.message}</p>
        : characters.phase === 'loading' ? <p role="status">正在读取演员库…</p>
        : visible.length ? <div className="character-ip-grid">{visible.map((actor) =>
          <IpActorCard actor={actor} key={actor.id} canImport={canImport} />)}</div>
        : <p className="muted">{query ? '没有匹配的演员' : '还没有个人 IP'}</p>}
    </div>
  </>;
}
