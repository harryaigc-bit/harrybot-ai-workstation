import type {
  TerrainSnapshot,
  WorldMapSaveAck,
  WorldMapSavedRevision,
} from '@hairuibo/shared-types';
import { WorldMapSaveController, type WorldMapPersistenceTransport } from './save-controller';
import { WorldMapExitGuard, type ExitReason, type ExitDecision } from './exit-guard';
import type { WorldMapDocumentSession } from './document-session';
import { mountSavedSelectivePanel } from './saved-selective-panel';
interface StandaloneStorage {
  connect(token: unknown): Promise<boolean>;
  request(input: unknown): Promise<unknown>;
  decideClose(allow: boolean): Promise<boolean>;
  onExit(fn: (reason: string) => void): () => void;
}
export function mountPersistencePanel(
  parent: HTMLElement,
  session: WorldMapDocumentSession,
  redraw: () => void,
): {
  dispose: () => void;
  leave: (reason: ExitReason) => Promise<boolean>;
  saved: () => WorldMapSaveController;
} {
  const host = (window as unknown as { worldMapV2Storage?: StandaloneStorage }).worldMapV2Storage,
    panel = document.createElement('details'),
    events = new AbortController();
  panel.innerHTML =
    '<summary>Manual Save / immutable history / exit protection</summary><button data-id="save">Save</button><button data-id="open">Open saved current</button><button data-id="list">List revisions</button><select data-id="revision"></select><button data-id="restore">Restore historical content into draft</button><output data-id="status"></output>';
  parent.append(panel);
  const el = <T extends HTMLElement>(id: string): T =>
    panel.querySelector(`[data-id="${id}"]`) as T;
  let connected: Promise<boolean> | null = null,
    closed = false;
  const request = async (input: Record<string, unknown>): Promise<unknown> => {
    if (!host) throw new Error('NOT_CONNECTED: launch isolated Electron workbench for SQLite Save');
    connected ??= host.connect(session.state().token);
    await connected;
    return host.request({ ...input, sessionEpoch: session.state().token.sessionEpoch });
  };
  const transport: WorldMapPersistenceTransport = {
    save: async (r) => (await request({ kind: 'SAVE', request: r })) as WorldMapSaveAck,
    load: async (revision) =>
      (await request({ kind: 'LOAD', ...(revision ? { revision } : {}) })) as TerrainSnapshot,
    list: async () => (await request({ kind: 'LIST' })) as WorldMapSavedRevision[],
  };
  const save = new WorldMapSaveController(session, transport);
  const detachSelective = mountSavedSelectivePanel(
    panel,
    session,
    async (revision) => transport.load(revision),
    redraw,
  );
  const message = (s: string): void => {
    el('status').textContent = s;
  };
  const decide = (reason: ExitReason): Promise<ExitDecision> =>
    new Promise((resolve) => {
      const dialog = document.createElement('dialog');
      dialog.innerHTML = `<p></p><button data-choice="SAVE">Save</button><button data-choice="DISCARD">Don't Save</button><button data-choice="CANCEL">Cancel</button>`;
      dialog.querySelector('p')!.textContent = `Unsaved map (${reason}).`;
      document.body.append(dialog);
      const finish = (decision: ExitDecision): void => {
        dialog.close();
        dialog.remove();
        resolve(decision);
      };
      dialog.addEventListener(
        'cancel',
        (e) => {
          e.preventDefault();
          finish('CANCEL');
        },
        { once: true },
      );
      for (const button of dialog.querySelectorAll<HTMLButtonElement>('button'))
        button.addEventListener('click', () => finish(button.dataset['choice'] as ExitDecision), {
          once: true,
        });
      dialog.showModal();
    });
  const guard = new WorldMapExitGuard(save, decide);
  const on = (id: string, fn: () => Promise<void>): void =>
    el(id).addEventListener(
      'click',
      () => {
        void fn().catch((e) => message(String(e)));
      },
      { signal: events.signal },
    );
  on('save', async () => {
    message(
      (await save.save())
        ? 'Saved immutable revision ' + session.savedRevision()
        : (save.error ?? 'Save failed'),
    );
  });
  on('list', async () => {
    const list = await transport.list();
    if (closed) return;
    el('revision').replaceChildren(...list.map(
      (r) => new Option(`Revision ${r.revision} ${r.contentHash.slice(0, 12)}`, String(r.revision)),
    ));
    message(`${list.length} retained immutable revisions`);
  });
  on('restore', async () => {
    const revision = Number(el<HTMLSelectElement>('revision').value);
    if (await save.restore(revision)) {
      redraw();
      message('Historical content restored as an unsaved undoable draft');
    } else message(save.error ?? 'Restore failed');
  });
  on('open', async () => {
    if (!(await guard.request('MAP_SWITCH'))) return;
    const token = session.state().token,
      list = await transport.list(),
      latest = list.at(-1);
    if (!latest) throw new Error('No saved revision');
    const snapshot = await transport.load(latest.revision);
    const result = session.restore(token, snapshot);
    if (!result.ok) throw new Error(result.error.message);
    if (!session.acknowledgeSave(snapshot, latest.revision))
      throw new Error('Stale open acknowledgment');
    redraw();
    message('Opened saved revision ' + latest.revision);
  });
  const timer = setInterval(() => {
    panel.dataset['dirty'] = String(save.state().needsSave);
    panel
      .querySelector('summary')
      ?.replaceChildren(
        document.createTextNode(
          `Manual Save / immutable history · ${save.state().needsSave ? 'UNSAVED' : 'SAVED'} · ${host ? 'Electron SQLite' : 'browser NOT_CONNECTED'}`,
        ),
      );
  }, 100);
  const detach = host?.onExit((reason) => {
    void guard.request(reason as ExitReason).then((allow) => host.decideClose(allow));
  });
  return {
    saved: () => save,
    leave: (reason) => guard.request(reason),
    dispose: () => {
      closed = true;
      events.abort();
      clearInterval(timer);
      detach?.();
      detachSelective();
      panel.remove();
    },
  };
}
