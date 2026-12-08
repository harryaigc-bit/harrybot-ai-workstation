import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { formatCharacterTagSummary, type CharacterCollection } from '@hairuibo/shared-types';
import { readWorkPackPart } from '../../shared/work-pack';
import {
  CHARACTER_LIST_GROUP_LABELS,
  CHARACTER_LIST_GROUP_MODES,
  writeCharacterPrefs,
} from '../settings/settings-preferences';
import { useFeedback, type ContextMenuEntry } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { useCharacterListPreferences, buildCharacterSections } from './character-list-order';
import { statesFrom } from './character-shapes';
import { CharacterAvatar } from './CharacterAvatar';
import { PLATFORM_LABELS, useCharacters } from './CharactersProvider';
import { normalizeCharacterGenderZh } from './character-gender';
import { SaveBadge } from './SaveBadge';
interface CharacterWallSummary {
  readonly ageLabel: string;
  readonly gender: string;
  readonly identity: string;
  readonly biography: string;
  readonly personality: string;
}
const wallScrollMemory = new Map<string, number>();
function useCharacterWallSummaries(
  projectId: string,
  targets: readonly { readonly id: string; readonly defaultStateId: string }[],
  syncVersion: number,
): ReadonlyMap<string, CharacterWallSummary> | undefined {
  const [saved, setSaved] = useState<{
    key: string;
    values: Map<string, CharacterWallSummary>;
  }>();
  const loadKey = `${projectId}:${syncVersion}:${targets.map((t) => `${t.id}@${t.defaultStateId}`).join(',')}`;
  const targetsRef = useRef(targets);
  targetsRef.current = targets;
  useEffect(() => {
    const api = window.hairuiboAPI;
    const currentTargets = targetsRef.current;
    if (!projectId || !currentTargets.length || typeof api.getCharacterWithStates !== 'function') {
      return;
    }
    let active = true;
    const accumulated = new Map<string, CharacterWallSummary>();
    let pendingFlush = 0;
    const flush = (): void => {
      if (!active) return;
      pendingFlush = 0;
      setSaved({ key: loadKey, values: new Map(accumulated) });
    };
    const queue = currentTargets.values();
    const worker = async (): Promise<void> => {
      for (const target of queue) {
        try {
          const answer = await api.getCharacterWithStates({ projectId, characterId: target.id });
          if (!active) return;
          const allStates = statesFrom(answer);
          const def = allStates.find((item) => item.id === target.defaultStateId) ?? allStates[0];
          accumulated.set(target.id, {
            ageLabel: def?.ageLabel?.trim() ?? '',
            gender: normalizeCharacterGenderZh(def?.profileFields?.['gender']),
            identity: def?.profileFields?.['identity']?.trim() ?? '',
            biography: def?.coreBiographyOverride?.trim() ?? '',
            personality: def?.corePersonalityOverride?.trim() ?? '',
          });
          pendingFlush += 1;
          if (pendingFlush >= 12) flush();
        } catch {
          if (!active) return;
        }
      }
    };
    void Promise.all(Array.from({ length: Math.min(4, currentTargets.length) }, worker)).then(() => {
      if (accumulated.size > 0 && pendingFlush > 0) flush();
    });
    return () => {
      active = false;
    };
  }, [projectId, loadKey]);
  return saved?.key === loadKey ? saved.values : undefined;
}
export function CharacterCollectionWall({
  collection,
}: {
  readonly collection: CharacterCollection;
}): React.ReactElement {
  const characters = useCharacters();
  const { showMenu } = useFeedback();
  const { projectId, platform, readOnly, syncVersion, activePackName } = characters;
  const prefs = useCharacterListPreferences();
  const [search, setSearch] = useState('');
  const wallRef = useRef<HTMLDivElement>(null);
  const scopeKey = `${projectId}:${collection.id}`;
  const workTitle = characters.workOf(collection.id)?.title ?? collection.name;
  const packPart = readWorkPackPart(workTitle);
  const effectivePackName =
    activePackName && packPart?.name === activePackName ? activePackName : null;
  const openCardContextMenu = (event: MouseEvent, characterId: string): void => {
    event.preventDefault();
    const entries: ContextMenuEntry[] = [
      {
        label: '设置头像',
        disabled: readOnly,
        run: () => characters.openDialog({ kind: 'avatar', id: characterId }),
      },
      {
        label: '编辑标签',
        disabled: readOnly,
        run: () => characters.openDialog({ kind: 'label', id: characterId }),
      },
      {
        label: '重命名',
        disabled: readOnly,
        run: () => characters.openDialog({ kind: 'rename-character', id: characterId }),
      },
      {
        label: '设为个人 IP（保存到通用角色库）',
        disabled: readOnly,
        run: () => void characters.copyCharacter(characterId),
      },
      { separator: true },
      {
        label: '删除角色',
        danger: true,
        disabled: readOnly,
        run: () => characters.openDialog({ kind: 'delete-character', id: characterId }),
      },
    ];
    showMenu(event.clientX, event.clientY, entries);
  };
  const inCollection = useMemo(
    () => characters.characters.filter((item) => item.collectionId === collection.id),
    [characters.characters, collection.id],
  );
  const orderedRows = useMemo(() => {
    const sections = buildCharacterSections(inCollection, prefs.listGroupMode);
    return sections.flatMap((section) => section.rows);
  }, [inCollection, prefs.listGroupMode]);
  const summaryTargets = useMemo(
    () => orderedRows.map((row) => ({ id: row.item.id, defaultStateId: row.item.defaultStateId })),
    [orderedRows],
  );
  const summaries = useCharacterWallSummaries(projectId, summaryTargets, syncVersion);
  const query = search.trim().toLocaleLowerCase();
  const visibleRows = orderedRows.filter(({ item, resolved }) => {
    if (!query) return true;
    const summary = summaries?.get(item.id);
    return [
      item.name,
      resolved.roleLabel,
      resolved.identity,
      resolved.group,
      ...resolved.traits,
      summary?.ageLabel,
      summary?.gender,
      summary?.identity,
      summary?.biography,
      summary?.personality,
    ].some((value) => value?.toLocaleLowerCase().includes(query));
  });
  useLayoutEffect(() => {
    const restore = (): void => {
      const el = wallRef.current;
      if (!el) return;
      const savedTop = wallScrollMemory.get(scopeKey) ?? 0;
      if (savedTop > 0) el.scrollTop = savedTop;
    };
    restore();
    const frame = window.requestAnimationFrame(restore);
    return () => window.cancelAnimationFrame(frame);
  }, [scopeKey, visibleRows.length]);
  const addButton = (
    <button
      type="button"
      className="btn btn-primary char-wall-add-btn"
      data-od-id="char-wall-add"
      disabled={readOnly}
      title={readOnly ? '当前项目以只读方式打开，无法修改角色库。' : '新建角色或从通用角色库导入'}
      onClick={() => characters.openDialog({ kind: 'add-character' })}
    >
      <Icon name="plus" size={15} />
      <span>添加角色</span>
    </button>
  );
  return (
    <>
      <div className="u3-top char-wall-topbar">
        <div className="char-wall-top-title">
          {effectivePackName && platform && (
            <button
              type="button"
              className="u3-back-btn"
              data-od-id="char-wall-back-pack"
              aria-label={`返回 ${effectivePackName}`}
              title={`返回 ${effectivePackName}`}
              onClick={() => characters.selectPack(platform, effectivePackName)}
            >
              <Icon name="chevL" size={18} />
            </button>
          )}
          <h1 style={{ fontSize: 17 }}>{collection.name}</h1>
          <span className="tag">共 {inCollection.length} 个角色</span>
          {platform && <span className="tag">{PLATFORM_LABELS[platform]}</span>}
        </div>
        <div className="char-wall-top-actions">
          <SaveBadge status={characters.saveStatus} />
          {addButton}
        </div>
      </div>
      <div
        className="u3-body char-wall"
        ref={wallRef}
        data-od-id="character-collection-wall"
        onScroll={(event) => wallScrollMemory.set(scopeKey, event.currentTarget.scrollTop)}
      >
        <div className="char-wall-toolbar">
          <label className="char-wall-search">
            <input
              type="search"
              className="input"
              aria-label="搜索角色"
              placeholder="搜索姓名、标签、身份或简介"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          {inCollection.length > 0 && (
            <div
              className="u2-char-toolbar char-wall-group-seg"
              role="group"
              aria-label="角色分组方式"
            >
              {CHARACTER_LIST_GROUP_MODES.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className="u2-char-mode-btn"
                  data-group-mode={mode}
                  aria-pressed={prefs.listGroupMode === mode}
                  onClick={() => writeCharacterPrefs({ listGroupMode: mode })}
                >
                  {CHARACTER_LIST_GROUP_LABELS[mode]}
                </button>
              ))}
            </div>
          )}
        </div>
        {visibleRows.length > 0 ? (
          <div className="char-wall-grid">
            {visibleRows.map(({ item, resolved }) => {
              const summary = summaries?.get(item.id);
              const effectiveIdentity = resolved.identity ?? (summary?.identity || null);
              const tagSummary = formatCharacterTagSummary(resolved);
              const compactSubline =
                [effectiveIdentity, resolved.group].filter(Boolean).slice(0, 2).join(' · ') ||
                summary?.ageLabel ||
                summary?.biography ||
                summary?.personality ||
                tagSummary ||
                '查看档案';
              return (
                <article
                  key={item.id}
                  className="char-wall-card"
                  data-od-id={`char-wall-card-${item.id}`}
                  onContextMenu={(event) => openCardContextMenu(event, item.id)}
                >
                  <button
                    type="button"
                    className="char-wall-card-open"
                    aria-label={item.name}
                    onClick={() => {
                      wallScrollMemory.set(scopeKey, wallRef.current?.scrollTop ?? 0);
                      characters.selectCharacter(item.id);
                    }}
                  >
                    <span className="char-wall-art">
                      <CharacterAvatar
                        projectId={projectId}
                        id={item.id}
                        stateId={item.defaultStateId}
                        name={item.name}
                        size="lg"
                      />
                      {resolved.roleLabel && (
                        <span className="char-wall-badge" data-tier={resolved.tier ?? undefined}>
                          {resolved.roleLabel}
                        </span>
                      )}
                    </span>
                    <span className="char-wall-overlay">
                      <strong className="char-wall-title">{item.name}</strong>
                      <span className="char-wall-bio">{compactSubline}</span>
                    </span>
                  </button>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="pending">
            <b>{inCollection.length ? '没有符合条件的角色' : '合集内还没有角色'}</b>
            {!inCollection.length && addButton}
          </div>
        )}
      </div>
    </>
  );
}
