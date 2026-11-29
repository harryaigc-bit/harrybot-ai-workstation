import type {
  GenerateSceneRequest,
  ScenePlan,
  TerrainSnapshot,
  TerrainSessionToken,
  TerrainEditReceipt,
  TerrainV2Result,
} from '@hairuibo/shared-types';
import { validateGenerateSceneRequest, validateScenePlan } from '@hairuibo/world-map-core';
import type { WorldMapDocumentSession } from './document-session';
export type ScenePlanExecutor = (
  snapshot: TerrainSnapshot,
  request: GenerateSceneRequest,
  signal: AbortSignal,
) => Promise<unknown>;
export class SceneGenerationController {
  #sequence = 0;
  #abort: AbortController | null = null;
  #preview: { request: GenerateSceneRequest; plan: ScenePlan } | null = null;
  #disposed = false;
  status: 'IDLE' | 'GENERATING' | 'PREVIEW' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED' | 'ERROR' =
    'IDLE';
  error: string | null = null;
  constructor(
    readonly session: WorldMapDocumentSession,
    private readonly execute: ScenePlanExecutor,
    private readonly changed: (receipt: TerrainEditReceipt) => void,
    private readonly timeoutMs = 30000,
  ) {}
  preview(): ScenePlan | null {
    return this.#preview ? structuredClone(this.#preview.plan) : null;
  }
  private current(token: TerrainSessionToken): boolean {
    return (
      !this.#disposed &&
      !this.session.state().closed &&
      JSON.stringify(this.session.state().token) === JSON.stringify(token)
    );
  }
  cancel(): void {
    this.#sequence++;
    this.#abort?.abort();
    this.#abort = null;
    this.#preview = null;
    this.status = 'CANCELLED';
  }
  reject(): void {
    this.cancel();
    this.status = 'REJECTED';
  }
  async generate(input: unknown, provider: 'OFFLINE' | 'LIVE' = 'OFFLINE'): Promise<boolean> {
    this.cancel();
    this.error = null;
    if (this.#disposed) return false;
    if (provider !== 'OFFLINE') {
      this.status = 'ERROR';
      this.error = 'NOT_CONFIGURED: no authorized live ScenePlan provider route';
      return false;
    }
    const token = this.session.state().token,
      snapshot = this.session.snapshot(),
      valid = validateGenerateSceneRequest(input, token, snapshot);
    if (!valid.ok) {
      this.status = 'ERROR';
      this.error = valid.error.message;
      return false;
    }
    const sequence = this.#sequence,
      abort = new AbortController();
    this.#abort = abort;
    this.status = 'GENERATING';
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timed = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error('GENERATION_TIMEOUT'));
          abort.abort();
        }, this.timeoutMs);
        abort.signal.addEventListener('abort', () => reject(new Error('GENERATION_CANCELLED')), {
          once: true,
        });
      });
      const result = await Promise.race([this.execute(snapshot, valid.value, abort.signal), timed]);
      if (sequence !== this.#sequence || abort.signal.aborted) return false;
      if (!this.current(token)) throw new Error('STALE_GENERATION: session/revision changed');
      const plan = validateScenePlan(result, valid.value, token, this.session.snapshot());
      if (!plan.ok) throw new Error(plan.error.message);
      this.#preview = { request: valid.value, plan: plan.value };
      this.status = 'PREVIEW';
      return true;
    } catch (error) {
      if (sequence === this.#sequence) {
        this.error = String(error);
        this.status = 'ERROR';
      }
      return false;
    } finally {
      if (timer) clearTimeout(timer);
      if (this.#abort === abort) this.#abort = null;
    }
  }
  accept(): TerrainV2Result<TerrainEditReceipt> {
    const preview = this.#preview;
    if (!preview || !this.current(preview.plan.scope))
      return {
        ok: false,
        error: { code: 'REVISION_CONFLICT', message: 'No current generation preview' },
      };
    const valid = validateScenePlan(
      preview.plan,
      preview.request,
      this.session.state().token,
      this.session.snapshot(),
    );
    if (!valid.ok) return valid;
    const source = valid.value.snapshot,
      scene = source.scene;
    if (!scene)
      return { ok: false, error: { code: 'INVALID_CONTRACT', message: 'Generated scene missing' } };
    const result = this.session.restore(preview.plan.scope, {
      ...source,
      scene: {
        ...scene,
        generation: [
          ...(scene.generation ?? []),
          {
            schemaVersion: '2.5.0',
            requestId: preview.request.requestId,
            ...preview.plan.provenance,
          },
        ],
      },
    });
    if (result.ok) {
      this.#preview = null;
      this.status = 'ACCEPTED';
      this.changed(result.value);
    }
    return result;
  }
  dispose(): void {
    this.cancel();
    this.#disposed = true;
  }
}
export const offlineSceneWorkerExecutor =
  (createWorker: () => Worker): ScenePlanExecutor =>
  (snapshot, request, signal) =>
    new Promise((resolve, reject) => {
      const worker = createWorker();
      const abort = (): void => {
        worker.terminate();
        reject(new Error('CANCELLED'));
      };
      signal.addEventListener('abort', abort, { once: true });
      const finish = (): void => {
        signal.removeEventListener('abort', abort);
        worker.terminate();
      };
      worker.onmessage = (event: MessageEvent<unknown>) => {
        finish();
        const value = event.data;
        if (typeof value === 'object' && value !== null && 'error' in value)
          reject(new Error(String(value.error)));
        else resolve(value);
      };
      worker.onerror = (event) => {
        finish();
        reject(new Error(event.message));
      };
      if (signal.aborted) {
        abort();
        return;
      }
      worker.postMessage({ snapshot, request });
    });
