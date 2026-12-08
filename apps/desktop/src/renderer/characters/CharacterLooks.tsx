import { characterStateScope } from './character-state-scope';
import { useEffect, useState } from 'react';
import {
  characterLookScenes,
  withCharacterLookScenes,
  characterLookNotes,
  withCharacterLookNotes,
} from '@hairuibo/shared-types';
import type { CharacterLookScene, CharacterState } from '@hairuibo/shared-types';
import { useCharacters } from './CharactersProvider';
import { isNanoRefinedAssetName, stateFrom } from './character-shapes';
import { parseJsonRecord } from './character-visual-meta';
import { useStateAssets } from './use-state-assets';
import { useScriptScenes } from './use-script-scenes';
import type { ScriptScene } from './use-script-scenes';
import { AssetMedia } from './AssetMedia';
import { CharacterLookReuseDialog } from './CharacterLookReuseDialog';
import {
  composeCharacterWardrobePrompt,
  composeEnsembleWardrobePrompt,
  composeLookSheetPrompt,
  dispatchAssistantPrompt,
} from './wardrobe-prompts';
import { Dialog } from '../shell/Dialog';
import { describeIpcError } from '../shell/ipc-error';
import { lookColor, sceneLabel } from '../shell/look-color';
import './character-looks.css';
type SceneChoice = Pick<ScriptScene, 'scriptId' | 'headingBlockId' | 'title'>;
export type LookDialogRequest =
  | {
      kind: 'new';
      presetScene?: CharacterLookScene;
      presetAge?: string;
      presetName?: string;
    }
  | { kind: 'edit'; state: CharacterState };
type DialogEditing =
  | LookDialogRequest
  | { kind: 'copy'; from: CharacterState };
type FieldKey =
  | 'hairStyle'
  | 'hairColor'
  | 'face'
  | 'features'
  | 'bodyTraits'
  | 'topWear'
  | 'bottomWear'
  | 'shoes'
  | 'accessories'
  | 'props';
const GROUPS: readonly { title: string; fields: readonly (readonly [FieldKey, string])[] }[] = [
  {
    title: '发型与面部',
    fields: [
      ['hairStyle', '发型'],
      ['hairColor', '发色'],
      ['face', '面部'],
      ['features', '五官'],
      ['bodyTraits', '身体特征'],
    ],
  },
  {
    title: '服装',
    fields: [
      ['topWear', '上衣'],
      ['bottomWear', '裤 / 裙'],
      ['shoes', '鞋'],
      ['accessories', '饰品'],
      ['props', '道具'],
    ],
  },
];
export function assignments(state: CharacterState | null | undefined): CharacterLookScene[] {
  if (!state) return [];
  try {
    return characterLookScenes(state.metadata);
  } catch {
    return [];
  }
}
export const sameScene = (a: CharacterLookScene, b: CharacterLookScene): boolean =>
  a.scriptId === b.scriptId && a.headingBlockId === b.headingBlockId;
export function CharacterLooks({
  scenes: passedScenes,
  scenesError: passedError,
  appearingCountByState,
  appearingSceneKeys,
  dialogRequest,
  onClearDialogRequest,
}: {
  scenes?: readonly ScriptScene[];
  scenesError?: string;
  appearingCountByState?: ReadonlyMap<string, number>;
  appearingSceneKeys?: ReadonlySet<string>;
  dialogRequest?: LookDialogRequest | null;
  onClearDialogRequest?: () => void;
} = {}): React.ReactElement {
  const c = useCharacters(),
    [editing, setEditing] = useState<DialogEditing | null>(null),
    [reusing, setReusing] = useState(false),
    fetched = useScriptScenes(passedScenes === undefined),
    scenes = passedScenes ?? fetched.scenes,
    error = passedError ?? fetched.error;
  useEffect(() => {
    if (!dialogRequest) return;
    setEditing(dialogRequest);
    onClearDialogRequest?.();
  }, [dialogRequest, onClearDialogRequest]);
  const work = c.collection ? c.workOf(c.collection.id) : null;
  const request = (state?: CharacterState): void => {
    if (!c.character) return;
    if (state) c.selectState(state.id);
    dispatchAssistantPrompt(
      c.projectId,
      state
        ? composeLookSheetPrompt(c.character.name, c.character.id, state.name, state.id)
        : composeCharacterWardrobePrompt(c.character.name, c.character.id),
      state ? 'codex' : undefined,
    );
  };
  const planEnsemble = (): void => {
    dispatchAssistantPrompt(c.projectId, composeEnsembleWardrobePrompt(work?.title ?? '当前作品'));
  };
  const assignedElsewhere = (state: CharacterState): number =>
    c.states
      .filter((other) => other.id !== state.id)
      .reduce((sum, other) => sum + assignments(other).length, 0);
  return (
    <section className="character-looks">
      <div className="look-heading">
        <h2>
          形象状态 <span>{c.states.length}</span>
        </h2>
        <div>
          {scenes.length > 0 && (
            <button
              type="button"
              className="btn btn-secondary sm"
              disabled={c.readOnly}
              onClick={planEnsemble}
            >
              全组换装
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary sm"
            disabled={c.readOnly}
            onClick={() => request()}
          >
            助手规划换装
          </button>
          {c.character && c.workProjectId && window.hairuiboAPI.listCharacterLookReuseOptions && window.hairuiboAPI.reuseCharacterLook && (
            <button type="button" className="btn btn-secondary sm" disabled={c.readOnly}
              onClick={() => setReusing(true)}>复用形象</button>
          )}
          <button
            type="button"
            className="btn btn-primary sm"
            disabled={c.readOnly}
            onClick={() => setEditing({ kind: 'new' })}
          >
            ＋ 新增形象
          </button>
        </div>
      </div>
      {error && (
        <div role="alert" className="pstate bad">
          {error}
        </div>
      )}
      <div className="look-list">
        {[...c.states]
          .sort(
            (a, b) =>
              Number(b.id === c.character?.defaultStateId) -
                Number(a.id === c.character?.defaultStateId) ||
              a.createdAt.localeCompare(b.createdAt),
          )
          .map((item) => (
            <LookCard
              key={item.id}
              item={item}
              scenes={scenes}
              appearingCount={appearingCountByState?.get(item.id)}
              remaining={Math.max(0, scenes.length - assignedElsewhere(item))}
              onEdit={() => setEditing({ kind: 'edit', state: item })}
              onDuplicate={() => setEditing({ kind: 'copy', from: item })}
              onGenerate={() => request(item)}
            />
          ))}
      </div>
      {editing && (
        <LookDialog
          key={
            editing.kind === 'edit'
              ? editing.state.id
              : editing.kind === 'copy'
                ? `copy:${editing.from.id}`
                : `new:${editing.presetScene?.headingBlockId ?? ''}:${editing.presetAge ?? ''}:${editing.presetName ?? ''}`
          }
          initial={editing.kind === 'edit' ? editing.state : null}
          seed={editing.kind === 'copy' ? editing.from : null}
          presetScene={editing.kind === 'new' ? editing.presetScene : undefined}
          presetAge={editing.kind === 'new' ? editing.presetAge : undefined}
          presetName={editing.kind === 'new' ? editing.presetName : undefined}
          scenes={scenes}
          appearingSceneKeys={appearingSceneKeys}
          onClose={() => setEditing(null)}
        />
      )}
      {reusing && c.character && <CharacterLookReuseDialog key={c.projectId + ':' + c.character.id}
        characterId={c.character.id} onClose={() => setReusing(false)} />}
    </section>
  );
}
function LookCard({
  item,
  scenes,
  appearingCount,
  remaining,
  onEdit,
  onDuplicate,
  onGenerate,
}: {
  item: CharacterState;
  scenes: readonly SceneChoice[];
  appearingCount?: number;
  remaining: number;
  onEdit: () => void;
  onDuplicate: () => void;
  onGenerate: () => void;
}): React.ReactElement {
  const c = useCharacters(),
    [expanded, setExpanded] = useState(false),
    assets = useStateAssets(c.projectId, item.id, c.trackSave),
    sheet = assets.bySlot('TURNAROUND'),
    face = assets.bySlot('FACE_CLOSEUP'),
    links = assignments(item),
    isDefault = item.id === c.character?.defaultStateId,
    base = c.states.find((s) => s.id === c.character?.defaultStateId),
    color = lookColor(item.id, isDefault);
  const own = (key: FieldKey): string => item.profileFields?.[key]?.trim() ?? '';
  const inherited = (key: FieldKey): string =>
    isDefault ? '' : (base?.profileFields?.[key]?.trim() ?? '');
  const ownNotes = characterLookNotes(item.metadata) ?? '';
  const baseNotes = isDefault ? '' : (characterLookNotes(base?.metadata ?? null) ?? '');
  const reused = parseJsonRecord(item.metadata)?.['lookReuseOrigin'];
  const sourceTitle = reused && typeof reused === 'object' && 'workTitle' in reused && typeof reused.workTitle === 'string'
    ? reused.workTitle : null;
  const costume =
    [own('topWear') || inherited('topWear'), own('bottomWear') || inherited('bottomWear')]
      .filter(Boolean)
      .join(' / ') ||
    ownNotes ||
    baseNotes ||
    '服装未填写';
  const sceneTag = isDefault
    ? scenes.length > 0
      ? appearingCount !== undefined
        ? `${appearingCount} 场`
        : `其余 ${remaining} 场`
      : '其余场次'
    : links.length
      ? `${links.length} 场`
      : '未指定场次';
  const openAssets = (): void => {
    c.selectState(item.id);
    c.setSection('assets');
  };
  const value = (label: string, mine: string, theirs: string): React.ReactElement => (
    <div key={label} className={!mine && theirs ? 'is-inherited' : undefined}>
      <span>
        {label}
        {!mine && theirs && <em>继承</em>}
      </span>
      <p>{mine || theirs || '—'}</p>
    </div>
  );
  return (
    <details
      className={`look-card${c.state?.id === item.id ? ' is-current' : ''}`}
      style={{ '--look-color': color } as React.CSSProperties}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>
        <span className="look-thumb" aria-hidden="true">
          {face || sheet ? (
            <AssetMedia projectId={c.projectId} asset={face ?? sheet} label={item.name} />
          ) : (
            <b>{item.name.slice(0, 1)}</b>
          )}
        </span>
        <strong>{item.name}</strong>
        {isDefault && <span className="tag">默认</span>}
        <span className="look-costume">{costume}</span>
        <span className={`tag look-scenes-tag${!links.length && !isDefault ? ' warn' : ''}`}>
          <i />
          {sceneTag}
        </span>
        <span className={`tag${sheet ? ' ok' : ' warn'}`}>
          {sheet ? '✓ 四视图' : '待补四视图'}
        </span>
        {sheet && (
          <span className={`tag${isNanoRefinedAssetName(sheet.name) ? ' ok' : ' warn'}`}>
            {isNanoRefinedAssetName(sheet.name) ? '✓ 已去噪' : '待去噪'}
          </span>
        )}
      </summary>
      {expanded && (
        <div className="look-card-body">
          <div className="look-media">
            <button
              className="look-preview"
              aria-label={`查看形象资产 ${item.name}`}
              onClick={openAssets}
            >
              <AssetMedia projectId={c.projectId} asset={sheet ?? face} label={item.name} />
            </button>
          </div>
          <div className="look-info">
            {sourceTitle && <p className="muted">来源 · {sourceTitle}</p>}
            <div className="look-group">
              <h4>外貌</h4>
              <div className="look-detail-grid">
                {value('年龄', item.ageLabel?.trim() ?? '', isDefault ? '' : (base?.ageLabel ?? ''))}
                {GROUPS[0]?.fields.map(([key, label]) => value(label, own(key), inherited(key)))}
              </div>
            </div>
            <div className="look-group">
              <h4>服装</h4>
              <div className="look-detail-grid">
                {GROUPS[1]?.fields.map(([key, label]) => value(label, own(key), inherited(key)))}
              </div>
            </div>
            <div className="look-group">
              <div className="look-detail-grid one">
                {value('妆容 / 身体状态', ownNotes, baseNotes)}
              </div>
            </div>
            {links.length > 0 && (
              <div className="look-group">
                <h4>适用场次</h4>
                <div className="look-scene-chips">
                  {links.map((link, index) => {
                    const found = scenes.find((s) => sameScene(s, link));
                    const label = found
                      ? sceneLabel(found.title, scenes.indexOf(found))
                      : { number: '?', title: '原场次已变更' };
                    return (
                      <span
                        className={`look-scene-chip${found ? '' : ' missing'}`}
                        key={`${link.scriptId}:${link.headingBlockId}:${index}`}
                        title={label.title}
                      >
                        {found ? label.number : '已变更'}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}
            <div className="look-actions">
              <button className="btn btn-secondary sm" disabled={c.readOnly} onClick={onEdit}>
                编辑形象
              </button>
              <button className="btn btn-secondary sm" disabled={c.readOnly} onClick={onDuplicate}>
                复制为新形象
              </button>
              <button
                className={`btn sm ${sheet ? 'btn-secondary' : 'btn-primary'}`}
                disabled={c.readOnly}
                onClick={onGenerate}
              >
                {sheet ? 'Codex 重新生成四视图' : 'Codex 生成四视图'}
              </button>
            </div>
          </div>
        </div>
      )}
    </details>
  );
}
function LookDialog({
  initial,
  seed,
  presetScene,
  presetAge,
  presetName,
  scenes,
  appearingSceneKeys,
  onClose,
}: {
  initial: CharacterState | null;
  seed: CharacterState | null;
  presetScene?: CharacterLookScene;
  presetAge?: string;
  presetName?: string;
  scenes: readonly SceneChoice[];
  appearingSceneKeys?: ReadonlySet<string>;
  onClose: () => void;
}): React.ReactElement {
  const c = useCharacters(),
    source = initial ?? seed,
    isDefault = initial?.id === c.character?.defaultStateId,
    base = c.states.find((s) => s.id === c.character?.defaultStateId),
    [name, setName] = useState(initial?.name ?? (seed ? `${seed.name} 副本` : (presetName ?? ''))),
    [age, setAge] = useState(source?.ageLabel ?? presetAge ?? ''),
    [notes, setNotes] = useState(characterLookNotes(source?.metadata ?? null) ?? ''),
    [fields, setFields] = useState<Record<string, string>>({ ...source?.profileFields }),
    [selected, setSelected] = useState(() => {
      if (initial) return assignments(initial);
      if (
        presetScene &&
        !c.states.some((state) => assignments(state).some((link) => sameScene(link, presetScene)))
      )
        return [presetScene];
      return [];
    }),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [showAllScenes, setShowAllScenes] = useState(false);
  const hint = (value: string | null | undefined): string | undefined =>
    !isDefault && value?.trim() ? value.trim() : undefined;
  const save = async (): Promise<void> => {
    if (busy || c.readOnly || !c.character) return;
    setBusy(true);
    setError('');
    try {
      if (!name.trim()) throw Error('请填写形象名称。');
      const metadata = withCharacterLookNotes(
        withCharacterLookScenes(initial?.metadata ?? null, selected),
        notes,
      );
      let state = initial;
      if (!state)
        state = stateFrom(
          await c.trackSave(
            window.hairuiboAPI.createCharacterState({
              storyId: await characterStateScope(c.projectId, { characterId: c.character.id }),
              projectId: c.projectId,
              characterId:c.character.id,
              name: name.trim(),
              ageLabel: age.trim() || undefined,
              profileFields: fields,
              metadata,
            }),
          ),
        );
      try {
        if (initial)
          await c.trackSave(
            window.hairuiboAPI.updateCharacterState({
              storyId: await characterStateScope(c.projectId, { stateId: state.id }),
              projectId: c.projectId,
              stateId:state.id,
              name: name.trim(),
              ageLabel: age.trim() || null,
              profileFields: fields,
              metadata,
            }),
          );
      } catch (e) {
        if (!initial) {
          c.refreshStates();
          c.selectState(state.id);
        }
        throw e;
      }
      c.refreshStates();
      c.selectState(state.id);
      onClose();
    } catch (e) {
      setError(describeIpcError(e));
    } finally {
      setBusy(false);
    }
  };
  const sceneKey = (scene: CharacterLookScene): string =>
    `${scene.scriptId}:${scene.headingBlockId}`;
  const hasAppearFilter =
    appearingSceneKeys !== undefined &&
    appearingSceneKeys.size > 0 &&
    appearingSceneKeys.size < scenes.length;
  const indexedScenes: {
    scene: SceneChoice;
    index: number;
    appears: boolean;
    stale: boolean;
  }[] = [
    ...scenes.map((scene, index) => ({
      scene,
      index,
      appears: !appearingSceneKeys || appearingSceneKeys.has(sceneKey(scene)),
      stale: false,
    })),
    ...selected
      .filter((link) => !scenes.some((scene) => sameScene(scene, link)))
      .map((link, i) => ({
        scene: { ...link, title: '原场次已变更' },
        index: scenes.length + i,
        appears: true,
        stale: true,
      })),
  ];
  const visibleScenes =
    hasAppearFilter && !showAllScenes
      ? indexedScenes.filter(
          (item) => item.appears || selected.some((link) => sameScene(link, item.scene)),
        )
      : indexedScenes;
  const owner = (scene: CharacterLookScene): CharacterState | undefined =>
    c.states.find(
      (state) =>
        state.id !== initial?.id && assignments(state).some((link) => sameScene(link, scene)),
    );
  const toggle = (scene: CharacterLookScene, on: boolean): void =>
    setSelected(
      on
        ? [...selected, { scriptId: scene.scriptId, headingBlockId: scene.headingBlockId }]
        : selected.filter((link) => !sameScene(link, scene)),
    );
  const selectableVisible = visibleScenes.filter((item) => !item.stale && !owner(item.scene));
  const canSelectMore = selectableVisible.some(
    (item) => !selected.some((link) => sameScene(link, item.scene)),
  );
  const selectAllUnassigned = (): void => {
    const next = [...selected];
    for (const item of selectableVisible) {
      if (!next.some((link) => sameScene(link, item.scene))) {
        next.push({
          scriptId: item.scene.scriptId,
          headingBlockId: item.scene.headingBlockId,
        });
      }
    }
    setSelected(next);
  };
  return (
    <Dialog
      title={initial ? '编辑形象' : '新增形象'}
      wide
      busy={busy}
      onClose={onClose}
      boxClass="look-dialog"
      footer={
        <>
          <button className="btn btn-secondary" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button
            className="btn btn-primary"
            disabled={busy || c.readOnly}
            onClick={() => void save()}
          >
            {busy ? '保存中…' : '保存形象'}
          </button>
        </>
      }
    >
      <div className="look-dialog-grid">
        <div className="look-form-col">
          <div className="look-form-group">
            <h4>基本</h4>
            <div className="look-form">
              <label>
                形象名称
                <input
                  className="input"
                  aria-label="形象名称"
                  value={name}
                  maxLength={200}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label>
                年龄
                <input
                  className="input"
                  aria-label="形象年龄"
                  value={age}
                  placeholder={hint(base?.ageLabel)}
                  onChange={(e) => setAge(e.target.value)}
                />
              </label>
            </div>
          </div>
          {GROUPS.map((group) => (
            <div className="look-form-group" key={group.title}>
              <h4>{group.title}</h4>
              <div className="look-form">
                {group.fields.map(([key, label]) => (
                  <label key={key}>
                    {label}
                    <input
                      className="input"
                      aria-label={`形象${label}`}
                      maxLength={500}
                      value={fields[key] ?? ''}
                      placeholder={hint(base?.profileFields?.[key])}
                      onChange={(e) => setFields({ ...fields, [key]: e.target.value })}
                    />
                  </label>
                ))}
              </div>
            </div>
          ))}
          <div className="look-form-group">
            <h4>妆容 / 身体状态</h4>
            <textarea
              className="input"
              aria-label="妆容 / 身体状态"
              value={notes}
              maxLength={4000}
              placeholder={hint(characterLookNotes(base?.metadata ?? null))}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>
        <div className="look-scene-col" role="group" aria-label="适用场次">
          <div className="look-scene-head">
            <h4>适用场次</h4>
            <span>已选 {selected.length} 场</span>
            <div className="look-scene-actions">
              {canSelectMore && (
                <button
                  type="button"
                  className="look-link-btn"
                  disabled={busy}
                  onClick={selectAllUnassigned}
                >
                  全选未分配
                </button>
              )}
              {selected.length > 0 && (
                <button
                  type="button"
                  className="look-link-btn"
                  disabled={busy}
                  onClick={() => setSelected([])}
                >
                  清空
                </button>
              )}
            </div>
          </div>
          {hasAppearFilter && appearingSceneKeys && (
            <div className="look-scene-filter" role="group" aria-label="场次筛选">
              <button
                type="button"
                aria-pressed={!showAllScenes}
                onClick={() => setShowAllScenes(false)}
              >
                仅看出场 {appearingSceneKeys.size}
              </button>
              <button
                type="button"
                aria-pressed={showAllScenes}
                onClick={() => setShowAllScenes(true)}
              >
                全部 {scenes.length}
              </button>
            </div>
          )}
          {indexedScenes.length === 0 ? (
            <p className="look-scene-empty">当前作品还没有剧本场次</p>
          ) : (
            <div className="look-scene-list">
              {visibleScenes.map(({ scene, index, appears, stale }) => {
                const other = owner(scene),
                  checked = selected.some((link) => sameScene(link, scene)),
                  label = sceneLabel(scene.title, index),
                  unappeared = hasAppearFilter && !appears && !stale;
                return (
                  <label
                    key={`${scene.scriptId}:${scene.headingBlockId}`}
                    className={`look-scene-row${checked ? ' is-on' : ''}${other ? ' is-taken' : ''}${unappeared ? ' is-unappeared' : ''}`}
                    title={
                      other
                        ? `${label.title} · 已用于：${other.name}`
                        : unappeared
                          ? `${label.title} · 剧本未检索到该角色出场（仍可指定）`
                          : label.title
                    }
                  >
                    <input
                      type="checkbox"
                      aria-label={scene.title}
                      checked={checked}
                      disabled={!!other || busy}
                      onChange={(e) => toggle(scene, e.target.checked)}
                    />
                    <span className="look-scene-num">
                      {stale ? '?' : `第${label.number}场`}
                    </span>
                    <span className="look-scene-title">{label.short || label.title}</span>
                    {other ? (
                      <span className="look-scene-owner">
                        <i
                          style={{
                            background: lookColor(other.id, other.id === c.character?.defaultStateId),
                          }}
                        />
                        {other.name}
                      </span>
                    ) : unappeared ? (
                      <span className="look-scene-badge">未出场</span>
                    ) : null}
                  </label>
                );
              })}
            </div>
          )}
        </div>
      </div>
      {error && (
        <div role="alert" className="pstate bad">
          {error}
        </div>
      )}
    </Dialog>
  );
}
