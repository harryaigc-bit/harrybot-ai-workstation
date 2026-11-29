import type { UnifiedWorldSession } from './unified-world-session';
import type { UnifiedWorkbenchOperations } from './unified-workbench-api';
import type { PagingHost } from './paging-adapter';
import type { WorldMapSavedRevision } from '@hairuibo/shared-types';

export function mountUnifiedControls(
  session: UnifiedWorldSession,
  operations: UnifiedWorkbenchOperations,
  host: PagingHost,
  signal: AbortSignal,
  message: (message: string) => void,
) {
  const panel = document.createElement('details');
  panel.open = true;
  panel.innerHTML = `<summary>Unified world · explicit Save / history / temporary recovery</summary>
    <button data-id="save">Save</button><button data-id="open">Restore saved current into draft</button>
    <button data-id="list">List revisions</button><select data-id="revision"></select><button data-id="restore">Restore historical content</button>
    <button data-id="flush">Flush temporary recovery</button><button data-id="release">Release resident pages</button><button data-id="cleanup">Clean unreachable temporary pages (saved history retained)</button><output data-id="status"></output>`;
  document.getElementById('persistence-controls')?.append(panel);
  const el = <T extends HTMLElement>(id: string): T =>
    panel.querySelector(`[data-id="${id}"]`) as T;
  const on = (id: string, operation: () => Promise<unknown>): void =>
    el(id).addEventListener(
      'click',
      () => {
        void operation().catch((error) => message(String(error)));
      },
      { signal },
    );
  on('save', async () => {
    message(`Saved immutable revision ${await operations.save()}`);
  });
  on('open', async () => operations.restore(await operations.loadSaved()));
  on('restore', () => operations.restoreHistory(Number(el<HTMLSelectElement>('revision').value)));
  on('flush', () => operations.flush());
  on('release', () => operations.release());
  on('cleanup', async () => {
    message(JSON.stringify(await operations.cleanupTemporary()));
  });
  on('list', async () => {
    const token = session.token();
    await host.connect(token);
    const revisions = (await host.request({
      kind: 'LIST',
      sessionEpoch: token.sessionEpoch,
    })) as WorldMapSavedRevision[];
    el('revision').replaceChildren(
      ...revisions.map((revision) => {
        const option = document.createElement('option');
        option.value = String(revision.revision);
        option.textContent = `Revision ${revision.revision}`;
        return option;
      }),
    );
  });
  const timer = setInterval(() => {
    const state = session.state();
    panel.dataset['dirty'] = String(state.dirty);
    el('status').textContent =
      ` ${state.dirty ? 'UNSAVED' : 'SAVED'} · head ${state.savedRevision} · undo ${state.undoDepth} / redo ${state.redoDepth} · ${state.residentPages} resident pages`;
  }, 100);
  let pending: Promise<boolean> | null = null;
  const leave = (): Promise<boolean> => {
    pending ??= (async () => {
      if (session.state().busy || session.state().retryPending) return false;
      if (session.state().dirty) {
        const decision = await decide();
        if (decision === 'CANCEL') return false;
        if (decision === 'SAVE') await operations.save();
      }
      await operations.flush();
      return true;
    })().finally(() => {
      pending = null;
    });
    return pending;
  };
  const detachExit = host.onExit?.(() => {
    void leave()
      .then((allow) => host.decideClose?.(allow))
      .catch((error) => message(String(error)));
  });
  return {
    leave,
    dispose: () => {
      clearInterval(timer);
      detachExit?.();
      panel.remove();
    },
  };
}

function decide(): Promise<'SAVE' | 'DISCARD' | 'CANCEL'> {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.innerHTML = `<p>Unsaved unified world.</p><button data-choice="SAVE">Save</button><button data-choice="DISCARD">Don't Save (keep temporary recovery)</button><button data-choice="CANCEL">Cancel</button>`;
    const finish = (choice: 'SAVE' | 'DISCARD' | 'CANCEL'): void => {
      dialog.close();
      dialog.remove();
      resolve(choice);
    };
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      finish('CANCEL');
    });
    for (const button of dialog.querySelectorAll<HTMLButtonElement>('button'))
      button.addEventListener(
        'click',
        () => finish(button.dataset['choice'] as 'SAVE' | 'DISCARD' | 'CANCEL'),
        { once: true },
      );
    document.body.append(dialog);
    dialog.showModal();
  });
}
