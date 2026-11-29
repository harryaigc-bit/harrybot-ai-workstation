import type { TerrainSnapshot, ScenePoint } from '@hairuibo/shared-types';
import type { WorldMapDocumentSession } from './document-session';
import { exportSceneGeometry, type GeometryExportOptions } from './scene-export';
interface Host {
  connect(token: unknown): Promise<boolean>;
  portability(input: unknown): Promise<unknown>;
  onPortabilityProgress?(fn: (value: unknown) => void): () => void;
}
export function mountPortabilityPanel(
  parent: HTMLElement,
  session: Pick<WorldMapDocumentSession, 'state'> & {
    snapshot(): TerrainSnapshot | Promise<TerrainSnapshot>;
  },
  leave: () => Promise<boolean>,
  open: (snapshot: TerrainSnapshot, revision: number) => void | Promise<void>,
): () => void {
  const panel = document.createElement('details'),
    events = new AbortController();
  panel.innerHTML =
    '<summary>Portable V2 packages / independent templates / actual model export</summary><label><input data-id="current" type="checkbox"> Current saved revision only (omit history)</label><button data-id="package">Export saved V2 package</button><label>Import into NEW project <input data-id="import" type="file" accept=".wmv2"></label><input data-id="name" value="Fictional map template" maxlength="128"><button data-id="template-add">Save template from saved map</button><button data-id="template-list">List independent templates</button><select data-id="templates"></select><button data-id="template-copy">Insert as NEW project</button><hr><select data-id="format"><option>GLB</option><option>GLTF</option><option>OBJ</option></select><select data-id="coordinates"><option>LOCAL</option><option>GLOBAL</option></select><label><input data-id="merged" type="checkbox">Merge geometry (one basic material)</label><label><input data-id="plain" type="checkbox">Geometry only</label><label>Region polygon JSON; blank = world <input data-id="selection" placeholder="[{&quot;east&quot;:0,&quot;north&quot;:0},…]"></label><button data-id="geometry">Export current draft geometry</button><button data-id="cancel">Cancel export</button><output data-id="status"></output>';
  parent.append(panel);
  const el = <T extends HTMLElement>(id: string): T =>
    panel.querySelector(`[data-id="${id}"]`) as T;
  const host = (window as unknown as { worldMapV2Storage?: Host }).worldMapV2Storage;
  let controller: AbortController | null = null,
    disposed = false;
  const status = (s: string): void => {
    if (!disposed) el('status').textContent = s;
  };
  const detachProgress = host?.onPortabilityProgress?.((value) => {
    const message = value as {
      sessionEpoch: string;
      progress: { phase: string; completed: number; total: number };
    };
    if (message.sessionEpoch === session.state().token.sessionEpoch)
      status(
        `Package ${message.progress.phase}: ${message.progress.completed}/${message.progress.total}`,
      );
  });
  const request = async (kind: string, data: Record<string, unknown> = {}): Promise<unknown> => {
    if (!host)
      throw new Error('NOT_CONNECTED: use isolated Electron host for verified .tmp publication');
    await host.connect(session.state().token);
    if (disposed) throw new Error('DISPOSED');
    return host.portability({ kind, ...data, sessionEpoch: session.state().token.sessionEpoch });
  };
  const on = (id: string, fn: () => Promise<void>): void =>
    el(id).addEventListener(
      'click',
      () => {
        void fn().catch((e) => status(String(e)));
      },
      { signal: events.signal },
    );
  on('package', async () => {
    const bytes = (await request('PACKAGE_EXPORT', {
      currentOnly: el<HTMLInputElement>('current').checked,
    })) as Uint8Array;
    const result = await request('PUBLISH', { files: [{ name: 'map.wmv2', bytes }] });
    status('Verified package publication: ' + JSON.stringify(result));
  });
  on('template-add', async () =>
    status(
      'Independent template stored: ' +
        JSON.stringify(
          await request('TEMPLATE_ADD', {
            name: el<HTMLInputElement>('name').value,
            currentOnly: el<HTMLInputElement>('current').checked,
          }),
        ),
    ),
  );
  on('template-list', async () => {
    const records = (await request('TEMPLATE_LIST')) as { id: string; name: string }[];
    el('templates').replaceChildren(
      ...records.map((r) => {
        const o = document.createElement('option');
        o.value = r.id;
        o.textContent = r.name;
        return o;
      }),
    );
    status(`${records.length} immutable templates`);
  });
  const adopt = async (value: unknown): Promise<void> => {
    if (disposed) return;
    const result = value as { snapshot: TerrainSnapshot; revision: number };
    await open(result.snapshot, result.revision);
  };
  on('template-copy', async () => {
    if (await leave())
      await adopt(await request('TEMPLATE_COPY', { id: el<HTMLSelectElement>('templates').value }));
  });
  el('import').addEventListener(
    'change',
    () => {
      void (async () => {
        const file = el<HTMLInputElement>('import').files?.[0];
        if (!file) return;
        if (file.size > 64 * 1024 * 1024) throw new Error('Package archive budget64MiB');
        if (await leave())
          await adopt(
            await request('PACKAGE_IMPORT', { bytes: new Uint8Array(await file.arrayBuffer()) }),
          );
      })().catch((e) => status(String(e)));
    },
    { signal: events.signal },
  );
  on('geometry', async () => {
    controller?.abort();
    const job = new AbortController();
    controller = job;
    const raw = el<HTMLInputElement>('selection').value;
    const options: GeometryExportOptions = {
      format: el<HTMLSelectElement>('format').value as GeometryExportOptions['format'],
      coordinates: el<HTMLSelectElement>('coordinates')
        .value as GeometryExportOptions['coordinates'],
      merged: el<HTMLInputElement>('merged').checked,
      geometryOnly: el<HTMLInputElement>('plain').checked,
      selection: raw.trim() ? (JSON.parse(raw) as ScenePoint[]) : null,
      signal: job.signal,
      onProgress: (p) => status(`Export ${Math.round(p * 100)}% (not yet published)`),
    };
    const result = await exportSceneGeometry(await session.snapshot(), options);
    if (disposed || job.signal.aborted || controller !== job)
      throw new Error('CANCELLED: no publication');
    status(
      'Verified geometry publication: ' +
        JSON.stringify(
          await request('PUBLISH', {
            files: [...result.files].map(([name, bytes]) => ({ name, bytes })),
          }),
        ) +
        ' ' +
        result.warnings.join(' '),
    );
  });
  on('cancel', async () => {
    controller?.abort();
    await request('CANCEL');
    status(
      'Cancellation requested; staged native work checks the shared cancellation flag before publication/commit.',
    );
  });
  return () => {
    disposed = true;
    controller?.abort();
    detachProgress?.();
    events.abort();
    panel.remove();
  };
}
