/**
 * Outline state and operations. The Story Engine is the source of truth: structural operations
 * (create, delete, move) are written and the outline is re-read; text edits are written by the
 * autosave fields and merged locally so typing is never interrupted by a reload.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { StoryScene } from '@hairuibo/shared-types';
import { describeIpcError } from '../../shell/ipc-error';
import { emitStructureChanged, onStructureChanged } from '../../shell/structure-events';
import { planUnitMove } from '../../shell/unit-order';
import { useWritingDesk } from '../WritingDeskProvider';
import { actFromResponse, sceneFromResponse, sequenceFromResponse } from '../legacy-story-shapes';
import { loadOutline } from './outline-loader';
import type { Outline, OutlineScene, OutlineUnit } from './outline-model';

export interface NewSceneInput {
  readonly unitId: string;
  /** Insert after this scene; null = at the end of the unit. */
  readonly afterSceneId: string | null;
  readonly title: string;
  readonly location: string;
  readonly timeOfDay: string;
}

export type ScenePatch = Partial<Pick<StoryScene, 'title' | 'location' | 'timeOfDay' | 'summary'>>;

export interface OutlineApi {
  readonly phase: 'loading' | 'ready' | 'failed';
  readonly message: string | null;
  readonly outline: Outline;
  readonly reload: () => Promise<void>;
  readonly createUnit: (title: string, summary: string) => Promise<string>;
  readonly updateUnit: (
    actId: string,
    patch: { title?: string; summary?: string | null; metadata?: string | null },
  ) => Promise<void>;
  readonly deleteUnit: (actId: string) => Promise<void>;
  /** Moves one place among the work's 幕 / 集; false when it is already first / last. */
  readonly moveUnit: (actId: string, direction: -1 | 1) => Promise<boolean>;
  readonly createScene: (input: NewSceneInput) => Promise<string>;
  readonly updateScene: (sceneId: string, patch: ScenePatch) => Promise<void>;
  readonly deleteScene: (sceneId: string) => Promise<void>;
  /** Moves one place inside the scene's sequence; false when it is already first / last. */
  readonly moveScene: (sceneId: string, direction: -1 | 1) => Promise<boolean>;
  /** Puts `dragId` before / after `targetId` (same sequence only; the caller checks). */
  readonly reorderScene: (dragId: string, targetId: string, after: boolean) => Promise<void>;
  readonly addCast: (sceneId: string, characterId: string) => Promise<void>;
  readonly removeCast: (refId: string) => Promise<void>;
}

const EMPTY: Outline = { units: [] };

function findScene(
  outline: Outline,
  sceneId: string,
): { unit: OutlineUnit; item: OutlineScene } | null {
  for (const unit of outline.units) {
    const item = unit.scenes.find((candidate) => candidate.scene.id === sceneId);
    if (item) return { unit, item };
  }
  return null;
}

export function useOutline(storyId: string): OutlineApi {
  const { projectId, trackSave } = useWritingDesk();
  const [phase, setPhase] = useState<OutlineApi['phase']>('loading');
  const [message, setMessage] = useState<string | null>(null);
  const [outline, setOutline] = useState<Outline>(EMPTY);
  const latest = useRef<Outline>(EMPTY);
  latest.current = outline;
  const api = window.hairuiboAPI;

  const reload = useCallback(async (): Promise<void> => {
    try {
      setOutline(await loadOutline(projectId, storyId));
      setPhase('ready');
      setMessage(null);
    } catch (error) {
      setPhase('failed');
      setMessage(describeIpcError(error));
    }
  }, [projectId, storyId]);

  useEffect(() => {
    setPhase('loading');
    setOutline(EMPTY);
    void reload();
  }, [reload]);

  // a unit created / renamed / removed in another module (the 作品集) shows here at once
  useEffect(
    () =>
      onStructureChanged((change) => {
        if (
          change.source !== 'writing' &&
          change.projectId === projectId &&
          (change.storyId ?? storyId) === storyId
        )
          void reload();
      }),
    [projectId, storyId, reload],
  );

  /** Runs a structural write, then re-reads the outline so the board shows what is stored. */
  const write = useCallback(
    async <T>(task: Promise<T>): Promise<T> => {
      try {
        return await trackSave(task);
      } finally {
        await reload();
        // the other modules that show this work's structure re-read it
        emitStructureChanged({ projectId, storyId, source: 'writing' });
      }
    },
    [projectId, reload, storyId, trackSave],
  );

  const createUnit = useCallback(
    async (title: string, summary: string): Promise<string> => {
      const created = await write(
        api.createAct({
          projectId,
          storyId,
          title,
          ...(summary ? { summary } : {}),
          sortOrder: latest.current.units.length,
        }),
      );
      return actFromResponse(created).id;
    },
    [api, projectId, storyId, write],
  );

  const updateUnit: OutlineApi['updateUnit'] = useCallback(
    async (actId, patch) => {
      await trackSave(api.updateAct({ projectId, actId, ...patch }));
      emitStructureChanged({ projectId, storyId, source: 'writing' });
      setOutline((current) => ({
        units: current.units.map((unit) =>
          unit.act.id === actId
            ? {
                ...unit,
                act: {
                  ...unit.act,
                  ...(patch.title !== undefined ? { title: patch.title } : {}),
                  ...(patch.summary !== undefined ? { summary: patch.summary } : {}),
                  ...(patch.metadata !== undefined ? { metadata: patch.metadata } : {}),
                },
              }
            : unit,
        ),
      }));
    },
    [api, projectId, storyId, trackSave],
  );

  const deleteUnit = useCallback(
    async (actId: string): Promise<void> => {
      // the user confirmed the impact listed by the removal dialog (the main process enforces it)
      await write(api.deleteAct({ projectId, actId, acknowledgeImpact: true }));
    },
    [api, projectId, write],
  );

  const moveUnit = useCallback(
    async (actId: string, direction: -1 | 1): Promise<boolean> => {
      const plan = planUnitMove(
        latest.current.units.map((unit) => ({ id: unit.act.id, sortOrder: unit.act.sortOrder })),
        actId,
        direction,
      );
      if (plan === null) return false;
      await write(
        Promise.all(
          plan.map((entry) =>
            api.updateAct({ projectId, actId: entry.id, sortOrder: entry.sortOrder }),
          ),
        ),
      );
      return true;
    },
    [api, projectId, write],
  );

  const createScene = useCallback(
    async (input: NewSceneInput): Promise<string> => {
      const unit = latest.current.units.find((candidate) => candidate.act.id === input.unitId);
      if (!unit) throw new Error('没有找到所选的位置，未做任何更改。');
      const after = input.afterSceneId
        ? unit.scenes.findIndex((item) => item.scene.id === input.afterSceneId)
        : -1;
      if (input.afterSceneId && after < 0) throw new Error('没有找到所选的位置，未做任何更改。');
      // The Sequence layer is kept: a scene goes into the sequence it follows, else the unit's last one.
      const anchor = after >= 0 ? unit.scenes[after] : null;
      let sequenceId = anchor?.sequence.id ?? unit.sequences[unit.sequences.length - 1]?.id ?? null;
      if (!sequenceId) {
        const made = await trackSave(
          api.createSequence({
            projectId,
            actId: input.unitId,
            title: `序列 ${unit.sequences.length + 1}`,
            sortOrder: 0,
          }),
        );
        sequenceId = sequenceFromResponse(made).id;
      }
      const siblings = unit.scenes.filter((item) => item.sequence.id === sequenceId);
      const index = anchor
        ? siblings.findIndex((item) => item.scene.id === anchor.scene.id) + 1
        : siblings.length;
      const created = await trackSave(
        api.createScene({
          projectId,
          sequenceId,
          title: input.title,
          ...(input.location ? { location: input.location } : {}),
          ...(input.timeOfDay ? { timeOfDay: input.timeOfDay } : {}),
          sortOrder: index,
        }),
      );
      // Scenes after the insertion point move one place down.
      const shifted = siblings.slice(index);
      await Promise.all(
        shifted.map((item, offset) =>
          trackSave(
            api.updateScene({ projectId, sceneId: item.scene.id, sortOrder: index + 1 + offset }),
          ),
        ),
      );
      await reload();
      return sceneFromResponse(created).id;
    },
    [api, projectId, reload, trackSave],
  );

  const updateScene = useCallback(
    async (sceneId: string, patch: ScenePatch): Promise<void> => {
      await trackSave(api.updateScene({ projectId, sceneId, ...patch }));
      setOutline((current) => ({
        units: current.units.map((unit) => ({
          ...unit,
          scenes: unit.scenes.map((item) =>
            item.scene.id === sceneId ? { ...item, scene: { ...item.scene, ...patch } } : item,
          ),
        })),
      }));
    },
    [api, projectId, trackSave],
  );

  const deleteScene = useCallback(
    async (sceneId: string): Promise<void> => {
      await write(api.deleteScene({ projectId, sceneId }));
    },
    [api, projectId, write],
  );

  const reorder = useCallback(
    async (sceneIds: readonly string[], sequenceScenes: readonly OutlineScene[]): Promise<void> => {
      const updates = sceneIds
        .map((id, order) => ({ id, order }))
        .filter(
          ({ id, order }) =>
            sequenceScenes.find((item) => item.scene.id === id)?.scene.sortOrder !== order,
        );
      await write(
        Promise.all(
          updates.map(({ id, order }) =>
            api.updateScene({ projectId, sceneId: id, sortOrder: order }),
          ),
        ),
      );
    },
    [api, projectId, write],
  );

  const moveScene = useCallback(
    async (sceneId: string, direction: -1 | 1): Promise<boolean> => {
      const found = findScene(latest.current, sceneId);
      if (!found) return false;
      const siblings = found.unit.scenes.filter(
        (item) => item.sequence.id === found.item.sequence.id,
      );
      const at = siblings.findIndex((item) => item.scene.id === sceneId);
      const to = at + direction;
      if (to < 0 || to >= siblings.length) return false;
      const ids = siblings.map((item) => item.scene.id);
      [ids[at], ids[to]] = [ids[to] ?? '', ids[at] ?? ''];
      await reorder(ids, siblings);
      return true;
    },
    [reorder],
  );

  const reorderScene = useCallback(
    async (dragId: string, targetId: string, after: boolean): Promise<void> => {
      const found = findScene(latest.current, dragId);
      if (!found) return;
      const siblings = found.unit.scenes.filter(
        (item) => item.sequence.id === found.item.sequence.id,
      );
      const ids = siblings.map((item) => item.scene.id).filter((id) => id !== dragId);
      const target = ids.indexOf(targetId);
      if (target < 0) return;
      ids.splice(target + (after ? 1 : 0), 0, dragId);
      await reorder(ids, siblings);
    },
    [reorder],
  );

  const addCast = useCallback(
    async (sceneId: string, characterId: string): Promise<void> => {
      await write(api.addCharacterToScene({ projectId, sceneId, characterId }));
    },
    [api, projectId, write],
  );

  const removeCast = useCallback(
    async (refId: string): Promise<void> => {
      await write(api.removeCharacterFromScene({ projectId, refId }));
    },
    [api, projectId, write],
  );

  return {
    phase,
    message,
    outline,
    reload,
    createUnit,
    updateUnit,
    deleteUnit,
    moveUnit,
    createScene,
    updateScene,
    deleteScene,
    moveScene,
    reorderScene,
    addCast,
    removeCast,
  };
}
