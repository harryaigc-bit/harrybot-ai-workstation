/**
 * U2 of the 角色库: flat switcher + work/pack list with zero multi-level drill-down.
 * - Top: full-width rectangular 通用角色库 card + same-row 电影台 / 短剧台 compact cards.
 * - Switching between 电影台 and 短剧台 updates only U2's list, leaving U3 untouched.
 * - Top-right `+` matches WritingU2 (portaled into `.u2-arc-bay-actions` when present) and opens CreateWorkDialog.
 */
import { useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import type { WorkCategoryDto } from '@hairuibo/ipc-contracts';
import type { CharacterPlatform } from '@hairuibo/shared-types';
import { useFeedback } from '../shell/FeedbackProvider';
import type { ContextMenuEntry } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { useU2ArcActionsSlot } from '../shell/u2-arc-slot';
import { WorkCover } from '../work-intro/WorkCover';
import { useWorkPackNavigation, WorkPackRows } from '../work-intro/work-pack-navigation';
import { useWorkMenu, WORK_MENU_LABELS } from '../work-menu/work-menu';
import { CreateWorkDialog } from '../writing-desk/CreateWorkDialog';
import { PLATFORM_LABELS, useCharacters } from './CharactersProvider';
import './characters.css';

const PLATFORMS: readonly CharacterPlatform[] = ['MOVIE', 'SHORT_DRAMA'];
const READ_ONLY_HINT = '当前项目以只读方式打开，无法修改角色库。';

export function CharactersU2(): React.ReactElement {
  const characters = useCharacters();
  const { showMenu, toast } = useFeedback();
  const arcActionsSlot = useU2ArcActionsSlot();
  const [createOpen, setCreateOpen] = useState(false);

  const { u2Platform, workReadOnly, workProjectId } = characters;
  const collections = characters.collectionsOf(u2Platform);
  const unboundWorks = characters.unboundWorksOf(u2Platform);
  const entries = [
    ...collections.map((item) => ({
      kind: 'collection' as const,
      item,
      title: characters.workOf(item.id)?.title ?? item.name,
    })),
    ...unboundWorks.map((item) => ({ kind: 'unbound' as const, item, title: item.title })),
  ];
  const packs = useWorkPackNavigation(
    `${workProjectId}:${u2Platform}`,
    entries,
    (entry) => entry.title,
  );

  // 右键 a work (a 合集 bound to one, or a work without a 合集 yet): the same menu and dialogs as the 写作台 and the 作品集
  const allWorkCollections = PLATFORMS.flatMap((which) => characters.collectionsOf(which));
  const collectionOfWork = (storyId: string): string | undefined =>
    allWorkCollections.find((item) => characters.workOf(item.id)?.storyId === storyId)?.id;
  const workMenu = useWorkMenu({
    projectId: workProjectId,
    source: 'characters',
    disabled: workReadOnly,
    titleOf: (storyId) =>
      characters.workOf(collectionOfWork(storyId) ?? '')?.title ??
      PLATFORMS.flatMap((item) => characters.unboundWorksOf(item)).find(
        (item) => item.storyId === storyId,
      )?.title ??
      '',
    open: (storyId) => {
      const id = collectionOfWork(storyId);
      if (id) characters.selectCollection(id, null);
    },
    onChanged: () => characters.reload(),
  });

  const collectionMenu = (event: MouseEvent, id: string): void => {
    const bound = characters.workOf(id);
    if (bound) {
      workMenu.menuFor(event, bound.storyId);
      return;
    }
    event.preventDefault();
    const entriesList: ContextMenuEntry[] = [
      { label: WORK_MENU_LABELS.open, run: () => characters.selectCollection(id, null) },
      {
        label: '重命名',
        disabled: workReadOnly,
        run: () => characters.openDialog({ kind: 'rename-collection', id }),
      },
      { separator: true },
      {
        label: '删除合集',
        danger: true,
        disabled: workReadOnly,
        run: () => characters.openDialog({ kind: 'delete-collection', id }),
      },
    ];
    showMenu(event.clientX, event.clientY, entriesList);
  };

  const addWorkButton = (
    <button
      type="button"
      className={
        arcActionsSlot ? 'u2-arc-chip is-icon writing-arc-add-btn' : 'writing-add-entry-btn'
      }
      data-od-id="add-collection"
      disabled={workReadOnly}
      aria-label={`新建${PLATFORM_LABELS[u2Platform]}作品或合集`}
      title={workReadOnly ? READ_ONLY_HINT : `新建${PLATFORM_LABELS[u2Platform]}作品 / 合集`}
      onClick={() => setCreateOpen(true)}
    >
      <Icon name="plus" size={14} />
    </button>
  );

  const renderWork = (entry: (typeof entries)[number], label: string): React.ReactElement => {
    if (entry.kind === 'collection') {
      const item = entry.item;
      const selected =
        characters.view === 'collection' &&
        characters.collection?.id === item.id &&
        characters.activePackName === null;
      return (
        <button
          key={item.id}
          type="button"
          className="nav-row work"
          data-od-id={`collection-${item.id}`}
          aria-selected={selected}
          onClick={() => characters.selectCollection(item.id, null)}
          onContextMenu={(event) => collectionMenu(event, item.id)}
        >
          <WorkCover
            projectId={workProjectId}
            storyId={characters.workOf(item.id)?.storyId ?? null}
            tintId={item.id}
            title={item.name}
          />
          <span className="grow">{label}</span>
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
        <WorkCover projectId={workProjectId} storyId={item.storyId} title={item.title} />
        <span className="grow">{label}</span>
        <button
          type="button"
          className="btn btn-secondary sm"
          data-od-id={`bind-${item.storyId}`}
          disabled={workReadOnly}
          title={workReadOnly ? READ_ONLY_HINT : '为这个作品创建同名角色合集，作品本身不变'}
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

  const isLoose = (row: (typeof packs.rootRows)[number]): boolean =>
    row.kind === 'work' && row.item.kind === 'unbound';
  const loose = packs.rootRows.filter(isLoose);
  const selectedPackName =
    (characters.view === 'pack' || characters.view === 'collection') &&
    characters.platform === u2Platform
      ? characters.activePackName
      : null;

  return (
    <>
      {arcActionsSlot && createPortal(addWorkButton, arcActionsSlot)}
      {!arcActionsSlot && (
        <div className="u2-head">
          <div className="u2-title">
            <span>角色库</span>
            {addWorkButton}
          </div>
        </div>
      )}

      <div className="char-u2-switcher" aria-label="角色库功能切换">
        <button
          type="button"
          className="char-u2-general-card"
          data-od-id="plat-general"
          aria-selected={characters.view === 'general'}
          onClick={characters.openGeneral}
        >
          <span className="char-u2-general-ico" aria-hidden="true">
            <Icon name="user" size={16} />
          </span>
          <span className="char-u2-general-text">
            <strong>通用角色库</strong>
            <small>个人 IP · 跨作品复用</small>
          </span>
          <span className="tag">全局</span>
        </button>

        <div className="char-u2-platform-row" role="tablist" aria-label="作品台切换">
          {PLATFORMS.map((which) => (
            <button
              key={which}
              type="button"
              role="tab"
              className="char-u2-platform-card"
              data-od-id={`plat-${which === 'MOVIE' ? 'film' : 'drama'}`}
              aria-selected={u2Platform === which}
              onClick={() => characters.setU2Platform(which)}
            >
              <Icon name={which === 'MOVIE' ? 'film' : 'video'} size={15} />
              <span className="char-u2-plat-name">{PLATFORM_LABELS[which]}</span>
              <span className="sub">{characters.platformCount(which)}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="u2-scroll" aria-label={PLATFORM_LABELS[u2Platform]}>
        <div className="char-u2-list-head">
          <span className="u2-label">{PLATFORM_LABELS[u2Platform]} · 作品与合集</span>
        </div>
        {characters.phase === 'failed' && (
          <div className="muted" role="alert" style={{ padding: '10px', fontSize: 13 }}>
            {characters.message}
          </div>
        )}
        <WorkPackRows
          rows={packs.rootRows.filter((row) => !isLoose(row))}
          open={(name) => characters.selectPack(u2Platform, name)}
          selectedPackName={selectedPackName}
          hideChevron
          renderWork={renderWork}
        />
        {loose.length > 0 && (
          <>
            <div className="u2-label" data-od-id="unbound-works">
              尚无角色合集的作品
            </div>
            <WorkPackRows
              rows={loose}
              open={(name) => characters.selectPack(u2Platform, name)}
              hideChevron
              renderWork={renderWork}
            />
          </>
        )}
        {characters.phase === 'ready' && entries.length === 0 && (
          <div className="muted" style={{ padding: '14px 10px', fontSize: 13 }}>
            还没有作品或合集。
          </div>
        )}
      </div>

      {workMenu.dialogs}
      {createOpen && (
        <CreateWorkDialog
          key={`chars-create-${u2Platform}`}
          projectId={workProjectId}
          defaultCategory={u2Platform}
          createWork={async (title, category?: WorkCategoryDto) => {
            const target: CharacterPlatform =
              category === 'MOVIE' || category === 'SHORT_DRAMA' ? category : u2Platform;
            const made = await characters.createWorkForPlatform(title, target);
            if (target !== u2Platform) {
              characters.setU2Platform(target);
            }
            return made;
          }}
          onClose={() => setCreateOpen(false)}
        />
      )}
    </>
  );
}
