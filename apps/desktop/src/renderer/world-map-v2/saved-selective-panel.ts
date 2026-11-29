import { previewSelectiveRestore, type SelectiveRestoreSelection } from '@hairuibo/world-map-core';
import type { TerrainSnapshot, TerrainSessionToken } from '@hairuibo/shared-types';
import type { WorldMapDocumentSession } from './document-session';
/** Saved immutable source is loaded explicitly; accepted content is a new unsaved draft. */
export function mountSavedSelectivePanel(
  parent: HTMLElement,
  session: WorldMapDocumentSession,
  load: (revision: number) => Promise<TerrainSnapshot>,
  redraw: () => void,
): () => void {
  const panel = document.createElement('details'),
    events = new AbortController();
  panel.innerHTML =
    '<summary>Selective restore from saved history</summary><input data-id="revision" type="number" min="1" value="1"><label>Selection JSON<input data-id="selection" value=\'{"kind":"TERRAIN_REGION","region":{"minX":-4,"minY":-4,"maxX":4,"maxY":4}}\'></label><button data-id="preview">Preview dependencies</button><button data-id="accept">Accept into draft</button><button data-id="reject">Reject</button><output data-id="status"></output>';
  parent.append(panel);
  const el = <T extends HTMLElement>(id: string): T =>
    panel.querySelector(`[data-id="${id}"]`) as T;
  let pending: { snapshot: TerrainSnapshot; token: TerrainSessionToken } | null = null,
    sequence = 0,
    disposed = false;
  const message = (s: string): void => {
    if (!disposed) el('status').textContent = s;
  };
  el('preview').addEventListener(
    'click',
    () => {
      void (async () => {
        const job = ++sequence,
          token = session.state().token,
          selection = JSON.parse(
            el<HTMLInputElement>('selection').value,
          ) as SelectiveRestoreSelection,
          revision = Number(el<HTMLInputElement>('revision').value);
        pending = null;
        const historical = await load(revision);
        if (
          disposed ||
          job !== sequence ||
          JSON.stringify(token) !== JSON.stringify(session.state().token)
        )
          throw new Error('STALE_SELECTIVE_HISTORY');
        const result = previewSelectiveRestore(session.snapshot(), historical, selection);
        if (!result.ok) throw new Error(result.error.message);
        pending = { snapshot: result.value.snapshot, token };
        message('Preview only · dependencies ' + JSON.stringify(result.value.dependencies));
      })().catch((e) => message(String(e)));
    },
    { signal: events.signal },
  );
  el('accept').addEventListener(
    'click',
    () => {
      if (!pending) return;
      const result = session.restore(pending.token, pending.snapshot);
      if (result.ok) {
        redraw();
        pending = null;
        message('Accepted as one unsaved undoable operation');
      } else message(result.error.message);
    },
    { signal: events.signal },
  );
  el('reject').addEventListener(
    'click',
    () => {
      sequence++;
      pending = null;
      message('Rejected; draft unchanged');
    },
    { signal: events.signal },
  );
  return () => {
    disposed = true;
    sequence++;
    events.abort();
    panel.remove();
  };
}
