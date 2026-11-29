/**
 * Story events of one Work (故事事件): a title, the in-story time as the author writes it, and links
 * to the scenes they happen in. The order is the author's chronological order; no date is invented.
 */
import { useCallback, useEffect, useMemo } from 'react';
import type { WritingEventDto } from '@hairuibo/ipc-contracts';
import { useWritingDesk } from '../WritingDeskProvider';
import { useLoaded } from './use-loaded';

export interface EventFields {
  readonly title: string;
  readonly timeLabel: string | null;
  readonly description: string | null;
  readonly consequences: string | null;
}

export type EventPatch = Partial<EventFields>;

export interface EventsApi {
  readonly events: readonly WritingEventDto[];
  readonly loaded: boolean;
  readonly error: string | null;
  readonly create: (title: string, fields?: Omit<EventFields, 'title'>) => Promise<WritingEventDto>;
  readonly update: (eventId: string, patch: EventPatch) => Promise<WritingEventDto>;
  readonly remove: (eventId: string) => Promise<void>;
  readonly addScene: (eventId: string, sceneId: string) => Promise<WritingEventDto>;
  readonly removeLink: (linkId: string) => Promise<WritingEventDto>;
}

export function useEvents(storyId: string): EventsApi {
  const { projectId, trackSave } = useWritingDesk();
  const { data, error, setData, reload } = useLoaded(async () => {
    const response = await window.hairuiboAPI.listWritingEvents({ projectId, storyId });
    return response.records;
  }, `${projectId}:${storyId}`);

  useEffect(
    () =>
      window.hairuiboAgent?.onCreativeChanged?.((change) => {
        if (
          change.projectId === projectId &&
          [
            'createWritingEvent',
            'updateWritingEvent',
            'deleteWritingEvent',
            'addWritingEventLink',
            'removeWritingEventLink',
          ].includes(change.action)
        )
          void reload();
      }),
    [projectId, reload],
  );

  const replace = useCallback(
    (event: WritingEventDto): WritingEventDto => {
      setData((current) =>
        (current ?? []).map((candidate) => (candidate.id === event.id ? event : candidate)),
      );
      return event;
    },
    [setData],
  );

  const create = useCallback(
    async (title: string, fields?: Omit<EventFields, 'title'>): Promise<WritingEventDto> => {
      const event = await trackSave(
        window.hairuiboAPI.createWritingEvent({ projectId, storyId, title, ...fields }),
      );
      setData((current) => [...(current ?? []), event]);
      return event;
    },
    [projectId, storyId, trackSave, setData],
  );

  const update = useCallback(
    async (eventId: string, patch: EventPatch): Promise<WritingEventDto> =>
      replace(
        await trackSave(window.hairuiboAPI.updateWritingEvent({ projectId, eventId, ...patch })),
      ),
    [projectId, trackSave, replace],
  );

  const remove = useCallback(
    async (eventId: string): Promise<void> => {
      await trackSave(window.hairuiboAPI.deleteWritingEvent({ projectId, eventId }));
      setData((current) => (current ?? []).filter((candidate) => candidate.id !== eventId));
    },
    [projectId, trackSave, setData],
  );

  const addScene = useCallback(
    async (eventId: string, sceneId: string): Promise<WritingEventDto> =>
      replace(
        await trackSave(window.hairuiboAPI.addWritingEventLink({ projectId, eventId, sceneId })),
      ),
    [projectId, trackSave, replace],
  );

  const removeLink = useCallback(
    async (linkId: string): Promise<WritingEventDto> =>
      replace(await trackSave(window.hairuiboAPI.removeWritingEventLink({ projectId, linkId }))),
    [projectId, trackSave, replace],
  );

  return useMemo(
    () => ({
      events: data ?? [],
      loaded: data !== null,
      error,
      create,
      update,
      remove,
      addScene,
      removeLink,
    }),
    [data, error, create, update, remove, addScene, removeLink],
  );
}
