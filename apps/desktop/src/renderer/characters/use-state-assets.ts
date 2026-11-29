/**
 * The assets referenced by a character state. View slots replace; related assets can append. Picking a file uses
 * the main process' own dialog (the Renderer never sees a path), imports it as a project Asset and
 * attaches it; replacing attaches the new one before the old reference is released.
 */
import { useCallback, useEffect, useMemo } from 'react';
import { useLoaded } from '../writing-desk/tabs/use-loaded';
import { referencesFrom } from './character-shapes';
import type { CharacterReference } from './character-shapes';
import { CHARACTER_DOMAIN, CHARACTER_STATE_TARGET } from './asset-slots';
import { emitCharacterAssetsChanged, onCharacterAssetsChanged } from './asset-events';

export type DuplicateChoice = 'SKIP' | 'KEEP_BOTH';

export interface DuplicateQuestion {
  readonly originalName: string;
  readonly existingAssetName: string;
}

export interface SlotAsset {
  readonly referenceId: string;
  readonly assetId: string;
  readonly name: string;
  readonly role: string;
  readonly versionId: string | null;
  readonly mimeType: string | null;
}

export interface AssetAttachment {
  readonly assetId: string;
  readonly referenceId: string;
}

export interface StateAssetsApi {
  readonly loaded: boolean;
  readonly error: string | null;
  readonly items: readonly SlotAsset[];
  readonly bySlot: (role: string) => SlotAsset | null;
  /** Resolves false when the author cancelled (dialog closed or duplicate question dismissed). */
  readonly attach: (
    role: string,
    decide: (question: DuplicateQuestion) => Promise<DuplicateChoice | null>,
    replace?: boolean,
  ) => Promise<AssetAttachment | false>;
  readonly detach: (role: string, referenceId?: string) => Promise<void>;
  readonly assign: (role: string, assetId: string, replace?: boolean) => Promise<AssetAttachment>;
}

interface Loaded {
  readonly references: readonly CharacterReference[];
  readonly files: Readonly<
    Record<string, { name: string; versionId: string | null; mimeType: string | null }>
  >;
}

const UNAVAILABLE = '（文件不可用）';

export function useStateAssets(
  projectId: string,
  stateId: string,
  trackSave: <T>(write: Promise<T>) => Promise<T>,
): StateAssetsApi {
  const { data, error, reload } = useLoaded<Loaded>(async () => {
    const api = window.hairuiboAPI;
    const references = referencesFrom(
      await api.queryCharacterStateReferences({ projectId, stateId }),
    );
    const files: Record<
      string,
      { name: string; versionId: string | null; mimeType: string | null }
    > = {};
    await Promise.all(
      [...new Set(references.map((reference) => reference.assetId))].map(async (assetId) => {
        try {
          const asset = await api.getAsset({ projectId, assetId });
          files[assetId] = {
            name: asset.name,
            versionId: asset.currentVersionId,
            mimeType: asset.mimeType,
          };
        } catch {
          files[assetId] = { name: UNAVAILABLE, versionId: null, mimeType: null };
        }
      }),
    );
    return { references, files };
  }, `${projectId}:${stateId}`);
  useEffect(
    () =>
      window.hairuiboAgent?.onAssetsChanged(() => {
        void reload();
      }),
    [reload],
  );
  useEffect(
    () =>
      onCharacterAssetsChanged(projectId, stateId, () => {
        void reload();
      }),
    [projectId, stateId, reload],
  );

  const items = useMemo<readonly SlotAsset[]>(
    () =>
      (data?.references ?? []).map((reference) => ({
        ...reference,
        name: data?.files[reference.assetId]?.name ?? UNAVAILABLE,
        versionId: data?.files[reference.assetId]?.versionId ?? null,
        mimeType: data?.files[reference.assetId]?.mimeType ?? null,
      })),
    [data],
  );
  const bySlot = useCallback(
    (role: string): SlotAsset | null => items.find((item) => item.role === role) ?? null,
    [items],
  );

  const assign = useCallback(
    async (role: string, assetId: string, replace = true): Promise<AssetAttachment> => {
      const api = window.hairuiboAPI;
      const previous = replace ? (data?.references.filter((item) => item.role === role) ?? []) : [];
      const existing = previous.find((item) => item.assetId === assetId);
      const attached =
        existing ??
        (await trackSave(
          api.attachAssetReference({
            projectId,
            assetId,
            domainType: CHARACTER_DOMAIN,
            targetType: CHARACTER_STATE_TARGET,
            targetId: stateId,
            role,
          }),
        ));
      for (const old of previous) {
        if (old.referenceId !== existing?.referenceId)
          await trackSave(api.detachAssetReference({ projectId, referenceId: old.referenceId }));
      }
      await reload();
      emitCharacterAssetsChanged(projectId, stateId);
      return { assetId, referenceId: attached.referenceId };
    },
    [projectId, stateId, data, trackSave, reload],
  );

  const attach = useCallback<StateAssetsApi['attach']>(
    async (role, decide, replace = true) => {
      const api = window.hairuiboAPI;
      let result = await api.importAsset({
        projectId,
        ...(!['VOICE_SAMPLE', 'VIDEO_REFERENCE'].includes(role)
          ? { accept: 'IMAGE' as const }
          : {}),
      });
      if (result.status === 'DUPLICATE_DECISION_REQUIRED') {
        const choice = await decide({
          originalName: result.originalName,
          existingAssetName: result.duplicateInfo.existingAssetName,
        });
        if (choice === null) return false;
        result = await api.importAsset({
          projectId,
          stagingId: result.stagingId,
          duplicateDecision: choice,
        });
      }
      if (result.status === 'CANCELLED' || result.status === 'DUPLICATE_DECISION_REQUIRED') {
        return false;
      }
      return assign(role, result.assetId, replace);
    },
    [projectId, assign],
  );

  const detach = useCallback(
    async (role: string, referenceId?: string): Promise<void> => {
      const api = window.hairuiboAPI;
      for (const old of data?.references.filter(
        (item) =>
          item.role === role && (referenceId === undefined || item.referenceId === referenceId),
      ) ?? []) {
        await trackSave(api.detachAssetReference({ projectId, referenceId: old.referenceId }));
      }
      await reload();
      emitCharacterAssetsChanged(projectId, stateId);
    },
    [projectId, data, trackSave, reload],
  );

  return useMemo(
    () => ({ loaded: data !== null, error, items, bySlot, attach, detach, assign }),
    [data, error, items, bySlot, attach, detach, assign],
  );
}
