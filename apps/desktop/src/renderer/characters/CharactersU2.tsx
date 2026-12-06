/**
 * U2 of the 角色库: one column, three levels reached page by page — 功能 (电影台 / 短剧台) →
 * 合集 → 角色. Counts, names and the platform of each collection come from the Character Engine.
 * The 角色库 manages character assets only: the last level is the character page (添加角色 + the list) for a
 * bound and an unbound collection alike. A work's 幕 / 集 are managed in the work (写作台 / 作品集), never here;
 * the binding itself is shown as information on the U3 side (CharactersU3).
 */
import type { MouseEvent } from 'react';
import {
  formatCharacterTagSummary,
  type Character,
  type CharacterPlatform,
  type ResolvedCharacterTags,
} from '@hairuibo/shared-types';
import { useFeedback } from '../shell/FeedbackProvider';
import type { ContextMenuEntry } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import {
  CHARACTER_LIST_GROUP_LABELS,
  CHARACTER_LIST_GROUP_MODES,
  writeCharacterPrefs,
} from '../settings/settings-preferences';
import { WorkCover } from '../work-intro/WorkCover';
import { useWorkPackNavigation, WorkPackRows } from '../work-intro/work-pack-navigation';
import { useWorkMenu, WORK_MENU_LABELS } from '../work-menu/work-menu';
import { CharacterAvatar } from './CharacterAvatar';
import { buildCharacterSections, useCharacterListPreferences } from './character-list-order';
import { PLATFORM_LABELS, useCharacters } from './CharactersProvider';
import './characters.css';

const PLATFORMS: readonly CharacterPlatform[] = ['MOVIE', 'SHORT_DRAMA'];
const READ_ONLY_HINT = '当前项目以只读方式打开，无法修改角色库。';

export function CharactersU2(): React.ReactElement {
  const characters = useCharacters();
  const { showMenu, toast } = useFeedback();
  const { platform, collection, readOnly } = characters;
  const prefs = useCharacterListPreferences();
  const collections = platform ? characters.collectionsOf(platform) : [];
  const unboundWorks = platform ? characters.unboundWorksOf(platform) : [];
  const entries = [
    ...collections.map((item) => ({
      kind: 'collection' as const,
      item,
      title: characters.workOf(item.id)?.title ?? item.name,
    })),
    ...unboundWorks.map((item) => ({ kind: 'unbound' as const, item, title: item.title })),
  ];
  const packs = useWorkPackNavigation(
    `${characters.workProjectId}:${platform}`,
    entries,
    (entry) => entry.title,
  );

  const effectiveGroupMode = prefs.listGroupMode;
  // 右键 a work (a 合集 bound to one, or a work without a 合集 yet): the same menu and dialogs as the 写作台 and the
  // 作品集 — 打开 · 重命名 · 删除作品…; the Story, the 作品集 entry and this 合集 are deleted together, after a warning.
  const collectionOfWork = (storyId: string): string | undefined =>
    characters.collections.find((item) => characters.workOf(item.id)?.storyId === storyId)?.id;
  const workMenu = useWorkMenu({
    projectId: characters.workProjectId,
    source: 'characters',
    disabled: readOnly,
    titleOf: (storyId) =>
      characters.workOf(collectionOfWork(storyId) ?? '')?.title ??
      PLATFORMS.flatMap((item) => characters.unboundWorksOf(item)).find(
        (item) => item.storyId === storyId,
      )?.title ??
      '',
    open: (storyId) => {
      const id = collectionOfWork(storyId);
      if (id) characters.selectCollection(id);
    },
    onChanged: () => characters.reload(),
  });

  const back = (label: string, onClick = characters.goUp): React.ReactElement => (
    <button
      type="button"
      className="u2-back"
      aria-label={`返回上一级：${label}`}
      onClick={onClick}
    >
      <Icon name="chevL" size={15} />
      {label}
    </button>
  );

  const collectionMenu = (event: MouseEvent, id: string): void => {
    const bound = characters.workOf(id);
    if (bound) {
      workMenu.menuFor(event, bound.storyId);
      return;
    }
    event.preventDefault();
    const entries: ContextMenuEntry[] = [
      { label: WORK_MENU_LABELS.open, run: () => characters.selectCollection(id) },
      {
        label: '重命名',
        disabled: readOnly,
        run: () => characters.openDialog({ kind: 'rename-collection', id }),
      },
      { separator: true },
      {
        label: '删除合集',
        danger: true,
        disabled: readOnly,
        run: () => characters.openDialog({ kind: 'delete-collection', id }),
      },
    ];
    showMenu(event.clientX, event.clientY, entries);
  };

  const characterMenu = (event: MouseEvent, id: string): void => {
    event.preventDefault();
    const entries: ContextMenuEntry[] = [
      {
        label: '设置头像',
        disabled: readOnly,
        run: () => characters.openDialog({ kind: 'avatar', id }),
      },
      {
        label: '编辑标签',
        disabled: readOnly,
        run: () => characters.openDialog({ kind: 'label', id }),
      },
      {
        label: '重命名',
        disabled: readOnly,
        run: () => characters.openDialog({ kind: 'rename-character', id }),
      },
      { label: '复制为独立副本', disabled: readOnly, run: () => void characters.copyCharacter(id) },
      { separator: true },
      {
        label: '删除角色',
        danger: true,
        disabled: readOnly,
        run: () => characters.openDialog({ kind: 'delete-character', id }),
      },
    ];
    showMenu(event.clientX, event.clientY, entries);
  };

  /** The character page: 添加角色 and the characters of one 合集 — what a 作品's 合集 and the 通用角色库 both show. */
  const characterPage = (
    collectionId: string,
    backButton: React.ReactElement,
    title: string,
  ): React.ReactElement => {
    const inCollection = characters.charactersOf(collectionId);
    const sections = buildCharacterSections(inCollection, effectiveGroupMode);
    const renderCharacterRow = ({ item, resolved }: { item: Character; resolved: ResolvedCharacterTags }): React.ReactElement => {
      const subParts: string[] = [];
      if (resolved.identity) subParts.push(resolved.identity);
      if (effectiveGroupMode !== 'group' && resolved.group) subParts.push(resolved.group);
      if (subParts.length === 0 && resolved.traits.length > 0) subParts.push(resolved.traits[0] ?? '');
      const subtitle = subParts.join(' · ') || null;
      const twoLine = prefs.listDensity === 'two-line';
      return (
        <div
          key={item.id}
          role="button"
          tabIndex={0}
          className={`nav-row char ${twoLine ? 'is-two-line' : 'is-compact'}`}
          data-od-id={`character-${item.id}`}
          aria-selected={characters.character?.id === item.id}
          style={{ paddingRight: 4, gap: 8 }}
          onClick={() => characters.selectCharacter(item.id)}
          onKeyDown={(event) => {
            if (
              event.target === event.currentTarget &&
              (event.key === 'Enter' || event.key === ' ')
            ) {
              event.preventDefault();
              characters.selectCharacter(item.id);
            }
          }}
          onContextMenu={(event) => characterMenu(event, item.id)}
        >
          <CharacterAvatar
            projectId={characters.projectId}
            id={item.id}
            stateId={item.defaultStateId}
            name={item.name}
          />
          <div className="grow character-list-meta">
            <div className="character-list-top">
              <span className="character-list-name" title={item.name}>
                {item.name}
              </span>
              <button
                type="button"
                className="tag character-list-label"
                data-tier={resolved.tier ?? undefined}
                aria-label={`编辑${item.name}的标签`}
                title={formatCharacterTagSummary(resolved) || '设置标签'}
                disabled={readOnly}
                onClick={(event) => {
                  event.stopPropagation();
                  characters.openDialog({ kind: 'label', id: item.id });
                }}
              >
                {resolved.roleLabel ?? '标签'}
              </button>
            </div>
            {twoLine && subtitle && (
              <div className="character-list-sub" title={subtitle}>
                {subtitle}
              </div>
            )}
          </div>
          <button
            type="button"
            className="row-act danger"
            aria-label={`删除角色 ${item.name}`}
            disabled={readOnly}
            title={readOnly ? READ_ONLY_HINT : undefined}
            onClick={(event) => {
              event.stopPropagation();
              characters.openDialog({ kind: 'delete-character', id: item.id });
            }}
          >
            <Icon name="trash" size={15} />
          </button>
        </div>
      );
    };

    return (
      <>
        <div className="u2-head">
          {backButton}
          <div className="u2-title" style={{ fontSize: 15 }}>
            {title}
          </div>
          {inCollection.length > 0 && (
            <div className="u2-char-toolbar" role="group" aria-label="角色列表分组方式">
              {CHARACTER_LIST_GROUP_MODES.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className="u2-char-mode-btn"
                  data-group-mode={mode}
                  aria-pressed={effectiveGroupMode === mode}
                  onClick={() => writeCharacterPrefs({ listGroupMode: mode })}
                >
                  {CHARACTER_LIST_GROUP_LABELS[mode]}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="u2-scroll" aria-label="角色">
          <button
            type="button"
            className="nav-row add"
            data-od-id="add-character"
            disabled={readOnly}
            title={readOnly ? READ_ONLY_HINT : undefined}
            onClick={() => characters.openDialog({ kind: 'add-character' })}
          >
            <Icon name="plus" size={16} />
            <span className="grow">添加角色</span>
          </button>
          {!characters.general && Boolean(window.hairuiboAPI.transferCharacterBetweenProjects) && (
            <button type="button" className="nav-row add" data-od-id="import-ip-from-library" disabled={readOnly}
              onClick={() => characters.openDialog({ kind: 'import-ip-to-collection', id: collectionId })}>
              <Icon name="plus" size={16} />
              <span className="grow">从通用角色库引入 IP</span>
            </button>
          )}
          {sections.map((section) => (
            <div key={section.key} className="u2-char-section">
              {section.title && (
                <div className="u2-char-group-hdr" data-tier={section.tier ?? undefined}>
                  <span className="u2-char-group-title">{section.title}</span>
                  <span className="u2-char-group-cnt">{section.rows.length}</span>
                </div>
              )}
              {section.rows.map(renderCharacterRow)}
            </div>
          ))}
          {inCollection.length === 0 && (
            <div className="muted" style={{ padding: '14px 10px', fontSize: 13 }}>
              合集内还没有角色。
            </div>
          )}
        </div>
      </>
    );
  };

  if (characters.general) {
    const only = characters.collections[0];
    const closeBack = (
      <button
        type="button"
        className="u2-back"
        aria-label="返回上一级：角色库"
        onClick={characters.closeGeneral}
      >
        <Icon name="chevL" size={15} />
        角色库
      </button>
    );
    if (only === undefined)
      return (
        <>
          <div className="u2-head">
            {closeBack}
            <div className="u2-title" style={{ fontSize: 15 }}>
              通用角色库
            </div>
          </div>
          <div className="u2-scroll" aria-label="角色">
            <div
              className="muted"
              role={characters.phase === 'failed' ? 'alert' : undefined}
              style={{ padding: '14px 10px', fontSize: 13 }}
            >
              {characters.phase === 'failed' ? characters.message : '正在读取通用角色库……'}
            </div>
          </div>
        </>
      );
    return characterPage(only.id, closeBack, '通用角色库');
  }

  if (platform === null) {
    return (
      <>
        <div className="u2-head">
          <div className="u2-title">角色库</div>
        </div>
        <div className="u2-scroll" aria-label="功能">
          <div className="u2-label">功能</div>
          {/* the 通用角色库 leads the list; 电影台 and 短剧台 follow */}
          <button
            type="button"
            className="nav-row"
            data-od-id="plat-general"
            onClick={characters.openGeneral}
          >
            <Icon name="user" size={16} />
            <span className="grow">通用角色库</span>
            <span className="tag">全局</span>
            <Icon name="chevR" size={14} />
          </button>
          {PLATFORMS.map((which) => (
            <button
              key={which}
              type="button"
              className="nav-row"
              data-od-id={`plat-${which === 'MOVIE' ? 'film' : 'drama'}`}
              onClick={() => characters.selectPlatform(which)}
            >
              <Icon name={which === 'MOVIE' ? 'film' : 'video'} size={16} />
              <span className="grow">{PLATFORM_LABELS[which]}</span>
              <span className="sub">{characters.collectionsOf(which).length}</span>
              <Icon name="chevR" size={14} />
            </button>
          ))}
        </div>
      </>
    );
  }

  if (collection === null) {
    const renderWork = (entry: (typeof entries)[number], label: string): React.ReactElement => {
      if (entry.kind === 'collection') {
        const item = entry.item;
        return (
          <button
            key={item.id}
            type="button"
            className="nav-row work"
            data-od-id={`collection-${item.id}`}
            onClick={() => characters.selectCollection(item.id)}
            onContextMenu={(event) => collectionMenu(event, item.id)}
          >
            <WorkCover
              projectId={characters.workProjectId}
              storyId={characters.workOf(item.id)?.storyId ?? null}
              tintId={item.id}
              title={item.name}
            />
            <span className="grow">{packs.pack ? label : item.name}</span>
          </button>
        );
      }
      const item = entry.item;
      return (
        <div
          key={item.storyId}
          className="nav-row work"
          role="group"
          data-od-id={`unbound-${item.storyId}`}
          onContextMenu={(event) => workMenu.menuFor(event, item.storyId, false)}
          style={{ paddingRight: 4, gap: 8 }}
        >
          <WorkCover projectId={characters.workProjectId} storyId={item.storyId} title={item.title} />
          <span className="grow">{label}</span>
          <button
            type="button"
            className="btn btn-secondary sm"
            data-od-id={`bind-${item.storyId}`}
            disabled={readOnly}
            title={readOnly ? READ_ONLY_HINT : '为这个作品创建同名角色合集，作品本身不变'}
            onClick={() =>
              void characters
                .bindWork(item.storyId)
                .then(() => toast(`已为《${item.title}》创建角色合集`))
                .catch((error: unknown) =>
                  toast(error instanceof Error ? error.message : '没有创建成功，请重试。'),
                )
            }
          >
            创建合集
          </button>
        </div>
      );
    };
    const isLoose = (row: (typeof packs.rows)[number]): boolean =>
      !packs.pack && row.kind === 'work' && row.item.kind === 'unbound';
    const loose = packs.rows.filter(isLoose);
    return (
      <>
        <div className="u2-head">
          {packs.pack ? back(PLATFORM_LABELS[platform], packs.close) : back('角色库')}
          <div className="u2-title">{packs.pack?.name ?? PLATFORM_LABELS[platform]}</div>
        </div>
        <div className="u2-scroll" aria-label="合集">
          {!packs.pack && <button
            type="button"
            className="nav-row add"
            data-od-id="add-collection"
            disabled={readOnly}
            title={readOnly ? READ_ONLY_HINT : undefined}
            onClick={() => characters.openDialog({ kind: 'add-collection' })}
          >
            <Icon name="plus" size={16} />
            <span className="grow">添加合集</span>
          </button>}
          {characters.phase === 'failed' && (
            <div className="muted" role="alert" style={{ padding: '10px', fontSize: 13 }}>
              {characters.message}
            </div>
          )}
          <WorkPackRows rows={packs.rows.filter((row) => !isLoose(row))} open={packs.open} renderWork={renderWork} />
          {loose.length > 0 && (
            <>
              <div className="u2-label" data-od-id="unbound-works">
                尚无角色合集的作品
              </div>
              <WorkPackRows rows={loose} open={packs.open} renderWork={renderWork} />
            </>
          )}
          {characters.phase === 'ready' &&
            entries.length === 0 && (
              <div className="muted" style={{ padding: '14px 10px', fontSize: 13 }}>
                还没有合集。
              </div>
            )}
        </div>
        {workMenu.dialogs}
      </>
    );
  }

  const packMember = packs.pack?.members.find(
    ({ item }) => item.kind === 'collection' && item.item.id === collection.id,
  );
  return characterPage(
    collection.id,
    back(packs.pack?.name ?? PLATFORM_LABELS[platform]),
    packMember?.label ?? collection.name,
  );
}
