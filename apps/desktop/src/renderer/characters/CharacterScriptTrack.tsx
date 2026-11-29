/**
 * 剧本形象轨: horizontal scene cards showing which look the character wears in each scene (and when
 * 作品集 segments inside a scene override the look, the intra-scene switch e.g. A → B).
 */
import { Fragment, useState } from 'react';
import { withCharacterLookScenes } from '@hairuibo/shared-types';
import type { Character, CharacterLookScene, CharacterState } from '@hairuibo/shared-types';
import { useFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import { lookColor, sceneLabel } from '../shell/look-color';
import { assignments, sameScene } from './CharacterLooks';
import { useCharacters } from './CharactersProvider';
import type { CastDivision } from './use-portfolio-cast';
import type { ScriptScene } from './use-script-scenes';

export interface ScriptTrackCell {
  scene: ScriptScene;
  number: string;
  title: string;
  shortTitle: string;
  sceneLook: string;
  appears: boolean;
  /** Distinct look steps in order of use inside the scene (empty when the character does not appear). */
  sequence: { stateId: string; order: number | null }[];
  distinctLooks: number;
  incomingChange: boolean;
}

export interface ScriptTrackChange {
  cell: ScriptTrackCell;
  from: string;
  to: string;
  within: boolean;
  order: number | null;
}

export interface ScriptTrackData {
  cells: ScriptTrackCell[];
  changes: ScriptTrackChange[];
  appearing: number;
  appearingCountByState: Map<string, number>;
}

const sceneNumber = (title: string): string | null => /第\s*(\d+)\s*场/u.exec(title)?.[1] ?? null;

function matchDivision(
  scene: ScriptScene,
  number: string,
  divisions: readonly CastDivision[],
): CastDivision | undefined {
  if (scene.sceneId) {
    const exact = divisions.find((item) => item.id === scene.sceneId);
    if (exact) return exact;
  }
  const byNumber = divisions.filter((item) => sceneNumber(item.title) === number);
  return byNumber.length === 1 ? byNumber[0] : undefined;
}

export function computeScriptTrackData(
  character: Character,
  states: readonly CharacterState[],
  scenes: readonly ScriptScene[],
  castDivisions: readonly CastDivision[],
): ScriptTrackData {
  const defaultId = character.defaultStateId;
  const names = [
    character.name,
    ...(character.aliases ?? '').split(/[,，、;；/|\s]+/u).filter((item) => item.length >= 2),
  ].filter(Boolean);

  const cells: ScriptTrackCell[] = scenes.map((scene, index) => {
    const label = sceneLabel(scene.title, index);
    const owner = states.find(
      (state) => state.id !== defaultId && assignments(state).some((link) => sameScene(link, scene)),
    );
    const sceneLook = owner?.id ?? defaultId;
    const inScript = names.some((name) => scene.text.includes(name));
    const division = matchDivision(scene, label.number, castDivisions);
    const bound = division?.segments.some((part) => part.bound) ?? false;
    const sequence: ScriptTrackCell['sequence'] = [];
    if (division && division.segments.length && bound) {
      for (const part of division.segments) {
        if (!part.bound) continue;
        const stateId = part.stateId ?? sceneLook;
        if (sequence.at(-1)?.stateId !== stateId) sequence.push({ stateId, order: part.order });
      }
    } else if (inScript) {
      sequence.push({ stateId: sceneLook, order: null });
    }
    return {
      scene,
      number: label.number,
      title: label.title,
      shortTitle: label.short,
      sceneLook,
      appears: inScript || bound,
      sequence,
      distinctLooks: new Set(sequence.map((step) => step.stateId)).size,
      incomingChange: false,
    };
  });

  const changes: ScriptTrackChange[] = [];
  let previous: string | null = null;
  for (const cell of cells) {
    cell.sequence.forEach((step, index) => {
      if (previous && previous !== step.stateId) {
        changes.push({
          cell,
          from: previous,
          to: step.stateId,
          within: index > 0,
          order: step.order,
        });
        if (index === 0) cell.incomingChange = true;
      }
      previous = step.stateId;
    });
  }

  const appearingCountByState = new Map<string, number>();
  for (const cell of cells) {
    if (!cell.appears) continue;
    const used = cell.sequence.length
      ? new Set(cell.sequence.map((step) => step.stateId))
      : new Set([cell.sceneLook]);
    for (const id of used)
      appearingCountByState.set(id, (appearingCountByState.get(id) ?? 0) + 1);
  }

  return {
    cells,
    changes,
    appearing: cells.filter((cell) => cell.appears).length,
    appearingCountByState,
  };
}

export function CharacterScriptTrack({
  scenes,
  loaded,
  error,
  track,
  onCreateLookForScene,
  onPlanWardrobe,
}: {
  scenes: readonly ScriptScene[];
  loaded: boolean;
  error: string;
  track: ScriptTrackData;
  onCreateLookForScene: (scene: CharacterLookScene) => void;
  onPlanWardrobe?: () => void;
}): React.ReactElement | null {
  const c = useCharacters();
  const { toast, showMenu } = useFeedback();
  const [filterMode, setFilterMode] = useState<'auto' | 'appearing' | 'all'>('auto');
  const character = c.character;
  if (!character) return null;

  const defaultId = character.defaultStateId;
  const byId = new Map(c.states.map((item) => [item.id, item]));
  const nameOf = (id: string): string => byId.get(id)?.name ?? '已移除的形象';
  const colorOf = (id: string): string => lookColor(id, id === defaultId);
  const { cells, changes, appearing, appearingCountByState } = track;
  const unassignedLooks = c.states.filter(
    (state) => state.id !== defaultId && assignments(state).length === 0,
  );
  const showAll = filterMode === 'all' || (filterMode === 'auto' && appearing === 0);
  const visibleCells = showAll ? cells : cells.filter((cell) => cell.appears);

  const assign = async (scene: CharacterLookScene, targetId: string): Promise<void> => {
    try {
      for (const state of c.states) {
        if (state.id === targetId) continue;
        const links = assignments(state);
        if (!links.some((link) => sameScene(link, scene))) continue;
        await c.trackSave(
          window.hairuiboAPI.updateCharacterState({
            projectId: c.projectId,
            stateId: state.id,
            metadata: withCharacterLookScenes(
              state.metadata,
              links.filter((link) => !sameScene(link, scene)),
            ),
          }),
        );
      }
      const target = byId.get(targetId);
      if (target && targetId !== defaultId)
        await c.trackSave(
          window.hairuiboAPI.updateCharacterState({
            projectId: c.projectId,
            stateId: target.id,
            metadata: withCharacterLookScenes(target.metadata, [
              ...assignments(target),
              { scriptId: scene.scriptId, headingBlockId: scene.headingBlockId },
            ]),
          }),
        );
    } catch (e) {
      toast(describeIpcError(e));
    } finally {
      c.refreshStates();
    }
  };

  const openMenu = (event: React.MouseEvent<HTMLButtonElement>, cell: ScriptTrackCell): void => {
    const rect = event.currentTarget.getBoundingClientRect();
    const others: CharacterState[] = c.states.filter((state) => state.id !== cell.sceneLook);
    showMenu(Math.round(rect.left), Math.round(rect.bottom + 6), [
      { label: `第${cell.number}场 · ${nameOf(cell.sceneLook)}`, disabled: true, run: () => {} },
      ...(cell.distinctLooks > 1
        ? [
            {
              label: `场内：${cell.sequence.map((step) => nameOf(step.stateId)).join(' → ')}`,
              disabled: true,
              run: () => {},
            },
          ]
        : []),
      ...(others.length > 0
        ? [
            { separator: true as const },
            ...others.map((state) => ({
              label: `本场改用「${state.name}」`,
              disabled: c.readOnly,
              run: () => void assign(cell.scene, state.id),
            })),
          ]
        : []),
      { separator: true as const },
      {
        label: '＋ 新建形象并指定本场',
        disabled: c.readOnly,
        run: () => onCreateLookForScene({ scriptId: cell.scene.scriptId, headingBlockId: cell.scene.headingBlockId }),
      },
    ]);
  };

  return (
    <section className="script-track" aria-label="剧本形象">
      <div className="look-heading">
        <div className="script-heading-left">
          <h2>
            剧本形象
            <span>{scenes.length ? `${appearing} / ${scenes.length} 场出场` : ''}</span>
          </h2>
          {scenes.length > 0 && (
            <div className="seg script-filter" role="group" aria-label="场次筛选">
              <button
                type="button"
                aria-pressed={!showAll}
                disabled={appearing === 0}
                onClick={() => setFilterMode('appearing')}
              >
                仅看出场
              </button>
              <button
                type="button"
                aria-pressed={showAll}
                onClick={() => setFilterMode('all')}
              >
                全部
              </button>
            </div>
          )}
        </div>
        <div className="script-legend">
          {[...c.states]
            .sort(
              (a, b) =>
                Number(b.id === defaultId) - Number(a.id === defaultId) ||
                a.createdAt.localeCompare(b.createdAt),
            )
            .map((state) => (
              <span key={state.id} className="script-legend-item">
                <i style={{ background: colorOf(state.id) }} />
                {state.name}
                <small>{appearingCountByState.get(state.id) ?? 0}</small>
              </span>
            ))}
        </div>
      </div>
      {error && (
        <div role="alert" className="pstate bad">
          {error}
        </div>
      )}
      {loaded && scenes.length === 0 && !error ? (
        <div className="script-track-empty">当前作品还没有剧本场次</div>
      ) : (
        <div className="script-track-scroll">
          <div className="script-cards-row">
            {visibleCells.map((cell, index) => {
              const singleLook = cell.sequence[0]?.stateId ?? cell.sceneLook;
              const bands =
                cell.distinctLooks > 1
                  ? cell.sequence.map((step) => step.stateId)
                  : [singleLook];
              const tip = [
                cell.title,
                cell.appears
                  ? `形象：${cell.sequence.map((s) => nameOf(s.stateId)).join(' → ') || nameOf(cell.sceneLook)}`
                  : '未出场',
              ].join('\n');
              return (
                <Fragment key={`${cell.scene.scriptId}:${cell.scene.headingBlockId}`}>
                  {index > 0 && cell.incomingChange && (
                    <span className="script-card-arrow" aria-hidden="true" title="形象切换">
                      →
                    </span>
                  )}
                  <button
                    type="button"
                    className={`script-scene-card${cell.appears ? '' : ' is-off'}${cell.incomingChange || cell.distinctLooks > 1 ? ' is-changed' : ''}`}
                    title={tip}
                    aria-label={`第${cell.number}场 ${cell.appears ? nameOf(singleLook) : '未出场'}`}
                    onClick={(event) => openMenu(event, cell)}
                  >
                    <span className="script-card-bar" aria-hidden="true">
                      {cell.appears ? (
                        bands.map((stateId, bandIndex) => (
                          <i key={bandIndex} style={{ background: colorOf(stateId) }} />
                        ))
                      ) : (
                        <i className="is-empty" />
                      )}
                    </span>
                    <span className="script-card-head">
                      <strong>第{cell.number}场</strong>
                      {cell.distinctLooks > 1 ? (
                        <span className="script-card-badge is-multi">场内{cell.distinctLooks}套</span>
                      ) : cell.incomingChange ? (
                        <span className="script-card-badge is-change">换装</span>
                      ) : !cell.appears ? (
                        <span className="script-card-badge is-off">未出场</span>
                      ) : null}
                    </span>
                    <span className="script-card-title">{cell.shortTitle}</span>
                    <span className="script-card-looks">
                      {!cell.appears ? (
                        <span className="script-card-look is-off">未出场</span>
                      ) : cell.distinctLooks > 1 ? (
                        cell.sequence.map((step, stepIndex) => (
                          <Fragment key={`${step.stateId}:${stepIndex}`}>
                            {stepIndex > 0 && <em className="script-card-step-arrow">→</em>}
                            <span className="script-card-look">
                              <i style={{ background: colorOf(step.stateId) }} />
                              <span>{nameOf(step.stateId)}</span>
                            </span>
                          </Fragment>
                        ))
                      ) : (
                        <span className="script-card-look">
                          <i style={{ background: colorOf(singleLook) }} />
                          <span>{nameOf(singleLook)}</span>
                        </span>
                      )}
                    </span>
                  </button>
                </Fragment>
              );
            })}
          </div>
        </div>
      )}
      {changes.length > 0 ? (
        <div className="script-changes">
          <h4>形象变化</h4>
          <ol>
            {changes.map((item, index) => (
              <li key={index}>
                <b>第{item.cell.number}场</b>
                {item.within && (
                  <em>场内{item.order !== null ? ` · 第${item.order + 1}段起` : ''}</em>
                )}
                <span className="script-change-look">
                  <i style={{ background: colorOf(item.from) }} />
                  {nameOf(item.from)}
                </span>
                <span aria-hidden="true">→</span>
                <span className="script-change-look">
                  <i style={{ background: colorOf(item.to) }} />
                  {nameOf(item.to)}
                </span>
                <small title={item.cell.title}>{item.cell.shortTitle}</small>
              </li>
            ))}
          </ol>
          {unassignedLooks.length > 0 && (
            <p className="script-changes-unassigned">
              另有 {unassignedLooks.length} 套形象未指定场次：
              {unassignedLooks.map((state) => state.name).join('、')}
            </p>
          )}
        </div>
      ) : appearing > 0 ? (
        <div className="script-changes-hint">
          <p className="script-changes-same">
            {unassignedLooks.length > 0
              ? `当前 ${appearing} 场出场暂均用「${nameOf(defaultId)}」，另有 ${unassignedLooks.length} 套形象未指定场次（点击上方场次卡片可切换，或在下方形象卡勾选适用场次）`
              : `当前 ${appearing} 场出场暂均用「${nameOf(defaultId)}」— 点击上方场次卡片可按天/天气/场合换装，或由助手按真实生活节奏规划多套服装`}
          </p>
          {onPlanWardrobe && (
            <button
              type="button"
              className="btn btn-secondary sm"
              disabled={c.readOnly}
              onClick={onPlanWardrobe}
            >
              助手规划换装
            </button>
          )}
        </div>
      ) : null}
    </section>
  );
}
