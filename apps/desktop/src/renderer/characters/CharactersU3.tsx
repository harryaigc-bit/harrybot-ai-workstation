/**
 * U3 of the 角色库. Before a 角色 is chosen it explains the next step (and, for a 合集, shows its
 * 作品 binding); with a 角色 chosen it shows the header, the five tabs and the tab body.
 */
import { useEffect, useRef } from 'react';
import { useAvoidZoneRef } from '../codex/assistant-dock';
import {
  characterTagMetaFromMetadata,
  readCharacterIpOrigin,
  readCharacterIpAppearances,
  resolveCharacterTags,
} from '@hairuibo/shared-types';
import { useFeedback } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { CharacterAvatar } from './CharacterAvatar';
import { describeIpcError } from '../shell/ipc-error';
import { CharacterDialogs } from './CharacterDialogs';
import { GeneralLibraryOverview } from './GeneralLibraryOverview';
import { SaveBadge } from './SaveBadge';
import { PLATFORM_LABELS, useCharacters } from './CharactersProvider';
import { AssetsTab } from './tabs/AssetsTab';
import { BaseTab } from './tabs/BaseTab';
import { BehaviorTab } from './tabs/BehaviorTab';
import { TimelineTab } from './tabs/TimelineTab';
import { CHARACTER_SECTIONS } from './selection-store';
import type { CharacterSection } from './selection-store';
import './characters.css';

const SECTION_LABELS: Readonly<Record<CharacterSection, string>> = {
  base: '基础资料',
  assets: '角色资产',
  behavior: '特征行为',
  tl: '角色时间线',
};

function Placeholder({
  title,
  icon,
  heading,
  text,
}: {
  readonly title: string;
  readonly icon: 'user' | 'folder';
  readonly heading: string;
  readonly text: string;
}): React.ReactElement {
  return (
    <>
      <div className="u3-top">
        <h1 style={{ fontSize: 17 }}>{title}</h1>
      </div>
      <div className="u3-body">
        <div className="col">
          <div className="pending" style={{ marginTop: 40 }}>
            <Icon name={icon} size={30} />
            <b>{heading}</b>
            <span>{text}</span>
          </div>
        </div>
      </div>
    </>
  );
}

function SectionBody({ section }: { readonly section: CharacterSection }): React.ReactElement {
  switch (section) {
    case 'base':
      return <BaseTab />;
    case 'assets':
      return <AssetsTab />;
    case 'behavior':
      return <BehaviorTab />;
    case 'tl':
      return <TimelineTab />;
  }
}

export function CharactersU3(): React.ReactElement {
  const characters = useCharacters();
  const { toast, showMenu } = useFeedback();
  const body = useRef<HTMLDivElement>(null);
  const syncAvoidRef = useAvoidZoneRef('characters-top-actions');
  const { platform, collection, character, section, readOnly, general } = characters;
  const canImport = general && characters.workProjectId !== '' && !characters.workReadOnly;
  const importHint = !general
    ? undefined
    : characters.workProjectId === ''
      ? '先打开一个作品，才能把角色导入到作品里。'
      : characters.workReadOnly
        ? '当前作品以只读方式打开，不能导入。'
        : undefined;
  const characterId = character?.id ?? null;
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [section, characterId]);

  /** 复制为独立副本: from a 作品 it is saved into the 通用角色库, inside the 通用角色库 it is a copy beside the original. */
  const copy = (id: string, title: string): void => {
    characters
      .copyCharacter(id)
      .then((name) =>
        toast(
          general
            ? `已创建独立副本「${name}」`
            : `已把「${title}」保存到通用角色库（名称：${name}）`,
        ),
      )
      .catch((error: unknown) => toast(describeIpcError(error)));
  };
  const sync = (): void => {
    characters
      .syncSelected()
      .then(toast)
      .catch((error: unknown) => toast(describeIpcError(error)));
  };

  let content: React.ReactElement;
  if (general && character === null) {
    content = <GeneralLibraryOverview canImport={canImport} />;
  } else if (platform === null) {
    content = (
      <Placeholder
        title="角色库"
        icon="user"
        heading="选择一个功能"
        text="在左侧选择电影台或短剧台，逐级进入合集与角色。"
      />
    );
  } else if (collection === null) {
    content = (
      <Placeholder
        title={PLATFORM_LABELS[platform]}
        icon="folder"
        heading="选择一个合集"
        text="合集与作品合集一对一绑定，进入合集后管理其中的角色。"
      />
    );
  } else if (character === null) {
    const work = characters.workOf(collection.id);
    content = (
      <>
        <div className="u3-top">
          <h1 style={{ fontSize: 17 }}>{collection.name}</h1>
          <SaveBadge status={characters.saveStatus} />
        </div>
        <div className="u3-body">
          <div className="col">
            <h1 className="h-page">{collection.name}</h1>
            <p className="lead">{characters.charactersOf(collection.id).length} 个角色</p>
            <div className="sect-head" />
            <div className="group">
              <div className="item">
                <span className="t">
                  <b>作品绑定</b>
                  <small>
                    {work ? `已与作品「${work.title}」一对一绑定，改名会同步` : '尚未绑定作品'}
                  </small>
                </span>
                <span className={work ? 'tag ok' : 'tag'}>{work ? '已绑定' : '未绑定'}</span>
              </div>
            </div>
            <p className="muted" style={{ marginTop: 16 }}>
              在左侧点击角色，在此处查看并编辑。
            </p>
          </div>
        </div>
      </>
    );
  } else {
    const openMore = (event: React.MouseEvent<HTMLButtonElement>): void => {
      const rect = event.currentTarget.getBoundingClientRect();
      showMenu(Math.round(rect.left - 140), Math.round(rect.bottom + 6), [
        {
          label: '设置头像',
          disabled: readOnly,
          run: () => characters.openDialog({ kind: 'avatar', id: character.id }),
        },
        {
          label: '编辑标签',
          disabled: readOnly,
          run: () => characters.openDialog({ kind: 'label', id: character.id }),
        },
        {
          label: '重命名',
          disabled: readOnly,
          run: () => characters.openDialog({ kind: 'rename-character', id: character.id }),
        },
        {
          label: general ? '复制为独立副本' : '复制为独立副本（保存到通用角色库）',
          disabled: readOnly,
          run: () => copy(character.id, character.name),
        },
        ...(general
          ? [
              {
                label: '导入到作品…',
                disabled: !canImport,
                run: () => characters.openDialog({ kind: 'import-character', id: character.id }),
              },
            ]
          : []),
        { label: '一键同步', disabled: readOnly, run: sync },
        { separator: true },
        {
          label: '删除角色',
          danger: true,
          disabled: readOnly,
          run: () => characters.openDialog({ kind: 'delete-character', id: character.id }),
        },
      ]);
    };
    const defaultState =
      characters.states.find((item) => item.id === character.defaultStateId) ??
      (characters.state?.id === character.defaultStateId ? characters.state : null);
    const origin = readCharacterIpOrigin(defaultState?.metadata);
    const appearances = general ? readCharacterIpAppearances(defaultState?.metadata) : [];
    const resolvedTags = resolveCharacterTags({
      roleLabel: character.roleLabel,
      identity: defaultState?.profileFields?.['identity'] ?? character.identity ?? null,
      tagMeta:
        character.tagMeta ?? characterTagMetaFromMetadata(defaultState?.metadata ?? null),
    });
    content = (
      <>
        <div className="chead">
          <div className="top">
            {general && <button type="button" className="btn btn-secondary sm character-ip-overview-back"
              onClick={characters.showGeneralOverview}>返回演员总览</button>}
            <button
              type="button"
              className="character-avatar-trigger"
              data-od-id="character-avatar"
              aria-label="设置角色头像"
              title="设置头像"
              disabled={readOnly}
              onClick={() => characters.openDialog({ kind: 'avatar', id: character.id })}
            >
              <CharacterAvatar
                projectId={characters.projectId}
                id={character.id}
                stateId={character.defaultStateId}
                name={character.name}
                size="lg"
              />
              <span className="character-avatar-edit">
                <Icon name="edit" size={12} />
              </span>
            </button>
            <div className="grow">
              <h1 style={{ fontSize: 28, lineHeight: 1.14 }}>{character.name}</h1>
              <div className="chead-meta">
                <button
                  type="button"
                  className="tag character-role-label"
                  data-od-id="character-label"
                  data-tier={resolvedTags.tier ?? undefined}
                  aria-label="编辑角色标签"
                  disabled={readOnly}
                  onClick={() => characters.openDialog({ kind: 'label', id: character.id })}
                >
                  <span title={resolvedTags.roleLabel ?? undefined}>
                    {resolvedTags.roleLabel ?? '添加标签'}
                  </span>
                  <Icon name="edit" size={11} />
                </button>
                {resolvedTags.identity && (
                  <button
                    type="button"
                    className="chead-identity"
                    disabled={readOnly}
                    title="点击编辑标签与身份"
                    onClick={() => characters.openDialog({ kind: 'label', id: character.id })}
                  >
                    {resolvedTags.identity}
                  </button>
                )}
                {resolvedTags.group && (
                  <span className="tag chead-group" title="所属阵营 / 故事线">
                    {resolvedTags.group}
                  </span>
                )}
                {resolvedTags.traits.map((trait) => (
                  <span key={trait} className="tag chead-trait">
                    {trait}
                  </span>
                ))}
              </div>
            </div>
            <SaveBadge status={characters.saveStatus} />
            <button
              type="button"
              className="btn btn-secondary sm"
              data-act="copy"
              disabled={readOnly}
              title={general ? undefined : '把这个角色作为独立副本保存到通用角色库'}
              onClick={() => copy(character.id, character.name)}
            >
              <Icon name="copy" size={15} />
              {general ? '复制为独立副本' : '设为个人 IP'}
            </button>
            {general && (
              <button
                type="button"
                className="btn btn-secondary sm"
                data-act="import"
                data-od-id="import-to-work"
                disabled={!canImport}
                title={importHint ?? '把这个角色作为独立副本导入到当前作品的一个合集'}
                onClick={() =>
                  characters.openDialog({ kind: 'import-character', id: character.id })
                }
              >
                <Icon name="upload" size={15} />
                导入到作品
              </button>
            )}
            <button
              ref={syncAvoidRef}
              type="button"
              className="btn btn-secondary sm"
              data-act="sync"
              disabled={readOnly}
              onClick={sync}
            >
              <Icon name="sync" size={15} />
              一键同步
            </button>
            <button type="button" className="icon-btn" aria-label="更多操作" onClick={openMore}>
              <Icon name="more" size={18} />
            </button>
          </div>
        </div>
        <div className="ctabs">
          <div className="tabs" role="tablist" aria-label="角色页签" data-od-id="character-tabs">
            {CHARACTER_SECTIONS.map((id) => (
              <button
                key={id}
                type="button"
                className="tab"
                role="tab"
                data-v={id}
                aria-selected={section === id}
                onClick={() => characters.setSection(id)}
              >
                {SECTION_LABELS[id]}
              </button>
            ))}
          </div>
        </div>
        <div className="u3-body" ref={body} data-od-id={`char-sec-${section}`}>
          {section === 'base' && (general || origin) && <div className="group character-ip-summary">
            {origin && <div className="item" data-od-id="character-ip-origin">
              <span className="t"><b>个人 IP · {origin.generalCharacterName}</b>
                <small>{origin.mode === 'full_copy' ? '独立副本 · 完整复制' : '独立副本 · 角色骨架'}</small></span>
            </div>}
            {general && <details className="item" data-od-id="character-ip-appearances">
              <summary>参演履历（{appearances.length}）</summary>
              {appearances.length > 0 ? <ul>{appearances.map((entry) =>
                <li key={JSON.stringify([entry.projectId, entry.storyId, entry.characterId])}>
                  {entry.projectId === characters.workProjectId
                    ? <button type="button" className="btn btn-secondary sm" onClick={() => characters.openIpAppearance(entry)}>
                      {entry.workTitle} · {entry.characterName}
                    </button>
                    : <><b>{entry.workTitle}</b><small>{entry.projectName || '其他项目'} · {entry.characterName}</small></>}
                </li>)}</ul> : <p className="muted">暂无参演记录</p>}
            </details>}
          </div>}
          <SectionBody key={JSON.stringify([characters.projectId, character.id])} section={section} />
        </div>
      </>
    );
  }

  return (
    <>
      {content}
      <CharacterDialogs />
    </>
  );
}
