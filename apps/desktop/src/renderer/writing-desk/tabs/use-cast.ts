/**
 * The characters a Work uses (人物): library characters with the author's 故事定位 and 在故事中的目标.
 * Name and 身份标签 stay in the 角色库; 关联场次 is derived by the service from the scenes' character
 * references. Every write goes through the Writing Desk save indicator.
 */
import { useCallback, useEffect, useMemo } from 'react';
import type { CastMemberDto } from '@hairuibo/ipc-contracts';
import { onStructureChanged } from '../../shell/structure-events';
import { useWritingDesk } from '../WritingDeskProvider';
import { useLoaded } from './use-loaded';

export interface CastFields {
  readonly positioning?: string | null;
  readonly goal?: string | null;
}

export interface CastApi {
  readonly members: readonly CastMemberDto[];
  readonly loaded: boolean;
  readonly error: string | null;
  readonly add: (characterId: string) => Promise<CastMemberDto>;
  readonly update: (castId: string, fields: CastFields) => Promise<CastMemberDto>;
  readonly remove: (castId: string) => Promise<void>;
}

export function useCast(storyId: string): CastApi {
  const { projectId, trackSave } = useWritingDesk();
  const { data, error, reload, setData } = useLoaded(async () => {
    const response = await window.hairuiboAPI.listStoryCast({ projectId, storyId });
    return response.records;
  }, `${projectId}:${storyId}`);

  useEffect(
    () =>
      window.hairuiboAgent?.onCreativeChanged?.((change) => {
        if (
          change.projectId === projectId &&
          ['characters', 'writing'].includes(change.module)
        ) {
          void reload();
        }
      }),
    [projectId, reload],
  );
  useEffect(
    () =>
      onStructureChanged((change) => {
        if (change.scope === 'work' && change.projectId === projectId) {
          void reload();
        }
      }),
    [projectId, reload],
  );

  const add = useCallback(
    async (characterId: string): Promise<CastMemberDto> => {
      const member = await trackSave(
        window.hairuiboAPI.addStoryCastMember({ projectId, storyId, characterId }),
      );
      setData((current) => [...(current ?? []), member]);
      return member;
    },
    [projectId, storyId, trackSave, setData],
  );

  const update = useCallback(
    async (castId: string, fields: CastFields): Promise<CastMemberDto> => {
      const member = await trackSave(
        window.hairuiboAPI.updateStoryCastMember({ projectId, castId, ...fields }),
      );
      setData((current) =>
        (current ?? []).map((candidate) => (candidate.id === castId ? member : candidate)),
      );
      return member;
    },
    [projectId, trackSave, setData],
  );

  const remove = useCallback(
    async (castId: string): Promise<void> => {
      await trackSave(window.hairuiboAPI.removeStoryCastMember({ projectId, castId }));
      setData((current) => (current ?? []).filter((candidate) => candidate.id !== castId));
    },
    [projectId, trackSave, setData],
  );

  return useMemo(
    () => ({ members: data ?? [], loaded: data !== null, error, add, update, remove }),
    [data, error, add, update, remove],
  );
}
