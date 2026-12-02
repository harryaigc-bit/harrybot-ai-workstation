/**
 * The poster of a 作品, shown in the 作品简介. A poster is an ordinary project Asset (the Asset Engine owns the
 * file, its copy under the project and its hash) attached to the work's Story with the role POSTER — the same
 * attach / detach channels the 角色库 uses for character pictures, no second store. The picture is read back
 * through the exact-bytes channel and shown from a blob URL, so no file path ever reaches the page.
 *
 * Choosing a file opens the main process' own dialog (pictures only); replacing attaches the new poster before the
 * old reference is released, so a failure never leaves the work without its poster.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { describeIpcError } from '../shell/ipc-error';
import { emitIntroChanged, onIntroChanged } from './events';

export const POSTER_DOMAIN = 'STORY';
export const POSTER_TARGET = 'STORY';
export const POSTER_ROLE = 'POSTER';

export interface WorkPoster {
  /** Blob URL of the poster picture, or null when the work has none. */
  readonly url: string | null;
  readonly loading: boolean;
  readonly busy: boolean;
  /** Why the last action did not work (Chinese, ready to show), or null. */
  readonly problem: string | null;
  /** Opens the file dialog and sets the chosen picture; resolves false when the author cancelled. */
  readonly choose: () => Promise<boolean>;
}

interface Reference {
  readonly referenceId: string;
  readonly assetId: string;
}

async function referencesOf(projectId: string, storyId: string): Promise<Reference[]> {
  const listed = await window.hairuiboAPI.listAssetReferences({
    projectId,
    targetType: POSTER_TARGET,
    targetId: storyId,
    role: POSTER_ROLE,
  });
  // the declared answer type omits assetId although the handler returns it: read it through a guard
  return listed.references.flatMap((item) => {
    const assetId = (item as { readonly assetId?: unknown }).assetId;
    return typeof assetId === 'string' ? [{ referenceId: item.referenceId, assetId }] : [];
  });
}

/**
 * Pictures read so far, by Asset VERSION (a version never changes, so a cached read is always right). The main process
 * answers at most two version reads at once and refuses the rest, and a work list asks for every poster together: reads
 * therefore go through ONE queue, and a picture used by several works (the same image uploaded twice is one Asset) or
 * shown again is not read again. A failed read is forgotten so the next attempt tries again.
 */
const MAX_CACHED = 32;
const pictures = new Map<string, Promise<Blob>>();
let queue: Promise<unknown> = Promise.resolve();

function readPicture(projectId: string, assetId: string, versionId: string): Promise<Blob> {
  const key = `${projectId}:${assetId}:${versionId}`;
  const known = pictures.get(key);
  if (known !== undefined) return known;
  const job = queue.then(async () => {
    const read = await window.hairuiboAPI.readAssetVersionBytes({
      projectId,
      assetId,
      assetVersionId: versionId,
    });
    return new Blob([read.bytes as BlobPart], { type: read.mimeType });
  });
  queue = job.catch(() => undefined);
  pictures.set(key, job);
  job.catch(() => pictures.delete(key));
  while (pictures.size > MAX_CACHED) {
    const oldest = pictures.keys().next().value;
    if (oldest === undefined) break;
    pictures.delete(oldest);
  }
  return job;
}

/** Forgets every cached picture (tests start each case from a clean slate). */
export function clearPictureCache(): void {
  pictures.clear();
  queue = Promise.resolve();
}

/** The picture of one Asset as a blob URL (its current version, size and hash verified by the main process). */
async function pictureUrl(projectId: string, assetId: string): Promise<string> {
  const asset = await window.hairuiboAPI.getAsset({ projectId, assetId });
  if (asset.currentVersionId === null) throw new Error('海报文件不可用');
  return URL.createObjectURL(await readPicture(projectId, assetId, asset.currentVersionId));
}

export function useWorkPoster(projectId: string, storyId: string): WorkPoster {
  const [poster, setPoster] = useState<{ projectId: string; storyId: string; url: string | null } | null>(null);
  const url = poster?.projectId === projectId && poster.storyId === storyId ? poster.url : null;
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // another entrance (or a cover) changed the poster: read it again
  const [tick, setTick] = useState(0);
  const self = useRef({});
  useEffect(
    () =>
      window.hairuiboAgent?.onCreativeChanged?.((change) => {
        if (
          change.action === 'save_work_poster' &&
          change.projectId === projectId &&
          change.storyId === storyId
        )
          setTick((value) => value + 1);
      }),
    [projectId, storyId],
  );
  useEffect(
    () =>
      onIntroChanged((change) => {
        if (
          change.kind === 'poster' &&
          change.projectId === projectId &&
          change.storyId === storyId &&
          change.source !== self.current
        )
          setTick((value) => value + 1);
      }),
    [projectId, storyId],
  );

  const visibleUrl = useRef<string | null>(null);
  const scope = useRef(0);
  const show = useCallback((next: string | null): void => {
    if (visibleUrl.current) URL.revokeObjectURL(visibleUrl.current);
    visibleUrl.current = next;
    setPoster({ projectId, storyId, url: next });
  }, [projectId, storyId]);

  useEffect(() => {
    const alive = { current: true };
    setLoading(true);
    setProblem(null);
    void (async () => {
      try {
        const [first] = await referencesOf(projectId, storyId);
        const next = first === undefined ? null : await pictureUrl(projectId, first.assetId);
        if (!alive.current) {
          if (next !== null) URL.revokeObjectURL(next);
          return;
        }
        show(next);
      } catch (error) {
        if (alive.current) {
          show(null);
          setProblem(describeIpcError(error));
        }
      } finally {
        if (alive.current) setLoading(false);
      }
    })();
    return () => {
      alive.current = false;
    };
  }, [projectId, storyId, show, tick]);

  useEffect(() => () => {
    scope.current++;
    if (visibleUrl.current) URL.revokeObjectURL(visibleUrl.current);
    visibleUrl.current = null;
  }, [projectId, storyId]);

  const choose = useCallback(async (): Promise<boolean> => {
    const token = scope.current;
    const api = window.hairuiboAPI;
    setBusy(true);
    setProblem(null);
    try {
      let result = await api.importAsset({ projectId, accept: 'IMAGE', tags: ['kind:poster'] });
      if (result.status === 'DUPLICATE_DECISION_REQUIRED') {
        // the same picture is already a project Asset: use that one instead of storing it twice
        result = await api.importAsset({
          projectId,
          stagingId: result.stagingId,
          duplicateDecision: 'SKIP',
        });
      }
      if (result.status === 'CANCELLED' || result.status === 'DUPLICATE_DECISION_REQUIRED') {
        return false;
      }
      if (result.type !== 'IMAGE') {
        setProblem('海报需要是图片文件（PNG、JPG 等）');
        return false;
      }
      const previous = await referencesOf(projectId, storyId);
      // choosing the picture that already is the poster only re-reads it
      if (!previous.some((old) => old.assetId === result.assetId)) {
        await api.attachAssetReference({
          projectId,
          assetId: result.assetId,
          domainType: POSTER_DOMAIN,
          targetType: POSTER_TARGET,
          targetId: storyId,
          role: POSTER_ROLE,
        });
      }
      for (const old of previous) {
        if (old.assetId === result.assetId) continue;
        await api.detachAssetReference({ projectId, referenceId: old.referenceId });
      }
      const next = await pictureUrl(projectId, result.assetId);
      if (token !== scope.current) {
        if (next) URL.revokeObjectURL(next);
        return false;
      }
      show(next);
      emitIntroChanged({ kind: 'poster', projectId, storyId, source: self.current });
      return true;
    } catch (error) {
      setProblem(describeIpcError(error));
      return false;
    } finally {
      setBusy(false);
    }
  }, [projectId, storyId, show]);

  return { url, loading, busy, problem, choose };
}
