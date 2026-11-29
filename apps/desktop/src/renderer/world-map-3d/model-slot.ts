import { loadModel, type ModelLoaderOptions } from './model-loader';
import type { LoadedModel } from './model-resource-adapter';
import { releaseDisplayGpu } from './scene-adapter';
import type { ModelInput, ModelLoadResult, ModelStatus } from './model-types';
export class ModelSlot {
  private current: LoadedModel | null = null;
  private pending: { abort: AbortController; settle: (result: ModelLoadResult) => void } | null =
    null;
  private status: ModelStatus = { state: 'idle', bounds: null, error: null };
  constructor(
    private readonly attach: (model: LoadedModel) => void,
    private readonly loader: typeof loadModel = loadModel,
  ) {}
  snapshot(): ModelStatus {
    return structuredClone(this.status);
  }
  load(
    input: ModelInput,
    options: Omit<ModelLoaderOptions, 'signal'> = {},
  ): Promise<ModelLoadResult> {
    this.cancel();
    this.status = { state: 'loading', bounds: this.current?.bounds ?? null, error: null };
    return new Promise((resolve) => {
      const request = { abort: new AbortController(), settle: resolve };
      this.pending = request;
      const failed = (error: unknown): void => {
        if (this.pending !== request) return;
        this.pending = null;
        const message = error instanceof Error ? error.message : String(error);
        this.status = { state: 'failed', bounds: this.current?.bounds ?? null, error: message };
        resolve({ state: 'failed', error: message });
      };
      try {
        void this.loader(input, { ...options, signal: request.abort.signal })
          .then((model) => {
            if (this.pending !== request) {
              model.dispose();
              return;
            }
            try {
              this.attach(model);
            } catch (error) {
              model.dispose();
              failed(error);
              return;
            }
            this.current?.dispose();
            this.current = model;
            this.pending = null;
            this.status = { state: 'ready', bounds: model.bounds, error: null };
            resolve({ state: 'ready', bounds: structuredClone(model.bounds) });
          }, failed)
          .catch(failed);
      } catch (error) {
        failed(error);
      }
    });
  }
  cancel(): void {
    const request = this.pending;
    if (!request) return;
    this.pending = null;
    request.abort.abort();
    this.status = { state: 'cancelled', bounds: this.current?.bounds ?? null, error: null };
    request.settle({ state: 'cancelled', error: 'CANCELLED: model load' });
  }
  /** GPU-side release only (context loss): the model stays attached; Three re-uploads it when drawn again. */
  releaseGpu(): void {
    if (this.current) releaseDisplayGpu(this.current);
  }
  unload(): void {
    this.cancel();
    this.current?.dispose();
    this.current = null;
    this.status = { state: 'idle', bounds: null, error: null };
  }
}
