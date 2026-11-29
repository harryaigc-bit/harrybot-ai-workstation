/**
 * Character state changes of one Work (角色状态变化): per character a lane of state nodes
 * (a dramatic change such as 信任 → 怀疑), optionally tied to the event that caused it. These are not
 * the library's character states and have nothing to do with FACS.
 */
import { useCallback, useEffect, useMemo } from 'react';
import type { ArcDimensionDto, ArcPointDto } from '@hairuibo/ipc-contracts';
import { useWritingDesk } from '../WritingDeskProvider';
import { useLoaded } from './use-loaded';

export interface ArcFields {
  readonly label: string;
  readonly dimension: ArcDimensionDto;
  readonly description: string | null;
  readonly eventId: string | null;
}

export interface ArcsApi {
  readonly arcs: readonly ArcPointDto[];
  readonly loaded: boolean;
  readonly error: string | null;
  readonly create: (characterId: string, fields: ArcFields) => Promise<ArcPointDto>;
  readonly update: (arcId: string, fields: ArcFields) => Promise<ArcPointDto>;
  readonly remove: (arcId: string) => Promise<void>;
  /** Re-reads the lanes (an event that was deleted detaches its state nodes in the engine). */
  readonly reload: () => Promise<void>;
}

export function useArcs(storyId: string): ArcsApi {
  const { projectId, trackSave } = useWritingDesk();
  const { data, error, setData, reload } = useLoaded(async () => {
    const response = await window.hairuiboAPI.listWritingArcPoints({ projectId, storyId });
    return response.records;
  }, `${projectId}:${storyId}`);

  useEffect(
    () =>
      window.hairuiboAgent?.onCreativeChanged?.((change) => {
        if (
          change.projectId === projectId &&
          [
            'createWritingArcPoint',
            'updateWritingArcPoint',
            'deleteWritingArcPoint',
            'updateWritingEvent',
            'deleteWritingEvent',
          ].includes(change.action)
        )
          void reload();
      }),
    [projectId, reload],
  );

  const create = useCallback(
    async (characterId: string, fields: ArcFields): Promise<ArcPointDto> => {
      const arc = await trackSave(
        window.hairuiboAPI.createWritingArcPoint({ projectId, storyId, characterId, ...fields }),
      );
      setData((current) => [...(current ?? []), arc]);
      return arc;
    },
    [projectId, storyId, trackSave, setData],
  );

  const update = useCallback(
    async (arcId: string, fields: ArcFields): Promise<ArcPointDto> => {
      const arc = await trackSave(
        window.hairuiboAPI.updateWritingArcPoint({ projectId, arcId, ...fields }),
      );
      setData((current) => (current ?? []).map((item) => (item.id === arcId ? arc : item)));
      return arc;
    },
    [projectId, trackSave, setData],
  );

  const remove = useCallback(
    async (arcId: string): Promise<void> => {
      await trackSave(window.hairuiboAPI.deleteWritingArcPoint({ projectId, arcId }));
      setData((current) => (current ?? []).filter((item) => item.id !== arcId));
    },
    [projectId, trackSave, setData],
  );

  return useMemo(
    () => ({ arcs: data ?? [], loaded: data !== null, error, create, update, remove, reload }),
    [data, error, create, update, remove, reload],
  );
}
