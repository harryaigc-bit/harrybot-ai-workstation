/**
 * Session-scoped ComfyUI connection state (M12). Never persisted.
 *
 * `revision` changes whenever the endpoint changes or the mirror starts a new top-level load, so an
 * import captured against one revision can detect that its target page is no longer the same.
 */
import { COMFY_CONNECTION_MESSAGES } from '@hairuibo/workflow-domain';
import type {
  ComfyConnectionStatus,
  ComfyConnectionView,
  ComfyEndpoint,
  ComfyEndpointSource,
} from '@hairuibo/workflow-domain';

type Listener = (view: ComfyConnectionView) => void;

export class ComfyConnection {
  private endpointValue: ComfyEndpoint | null = null;
  private source: ComfyEndpointSource | null = null;
  private status: ComfyConnectionStatus = 'UNCONFIGURED';
  private revisionValue = 0;
  private frontendVersion: string | null = null;
  private frontendReady = false;
  private message: string | null = COMFY_CONNECTION_MESSAGES.UNCONFIGURED;
  private readonly listeners = new Set<Listener>();

  get endpoint(): ComfyEndpoint | null {
    return this.endpointValue;
  }
  get revision(): number {
    return this.revisionValue;
  }

  /** Unconfigured with an explanatory Chinese message (for example an invalid environment value). */
  markUnconfigured(message: string = COMFY_CONNECTION_MESSAGES.UNCONFIGURED): void {
    this.endpointValue = null;
    this.source = null;
    this.revisionValue += 1;
    this.set('UNCONFIGURED', message);
  }

  /** Select an endpoint and enter CONNECTING; returns the new revision. */
  setEndpoint(endpoint: ComfyEndpoint, source: ComfyEndpointSource): number {
    this.endpointValue = endpoint;
    this.source = source;
    return this.beginLoad();
  }

  /** A new top-level load of the same endpoint (reconnect, reload or navigation). */
  beginLoad(): number {
    this.revisionValue += 1;
    this.set('CONNECTING', COMFY_CONNECTION_MESSAGES.CONNECTING);
    return this.revisionValue;
  }

  markConnected(revision: number): void {
    if (revision !== this.revisionValue || !this.endpointValue) return;
    this.set('CONNECTED', null, false);
  }

  markFailed(revision: number, status: 'UNREACHABLE' | 'ACCESS_DENIED', message?: string): void {
    if (revision !== this.revisionValue || !this.endpointValue) return;
    this.set(status, message ?? COMFY_CONNECTION_MESSAGES[status]);
  }

  markFrontend(revision: number, version: string | null): void {
    if (revision !== this.revisionValue || this.status !== 'CONNECTED') return;
    if (this.frontendReady && this.frontendVersion === version) return;
    this.frontendReady = true;
    this.frontendVersion = version;
    this.emit();
  }

  view(): ComfyConnectionView {
    return {
      status: this.status,
      endpoint: this.endpointValue?.display ?? null,
      source: this.source,
      revision: this.revisionValue,
      frontendReady: this.frontendReady,
      frontendVersion: this.frontendVersion,
      message: this.message,
    };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private set(status: ComfyConnectionStatus, message: string | null, resetFrontend = true): void {
    this.status = status;
    this.message = message;
    if (resetFrontend) {
      this.frontendReady = false;
      this.frontendVersion = null;
    }
    this.emit();
  }

  private emit(): void {
    const view = this.view();
    for (const listener of this.listeners) {
      try {
        listener(view);
      } catch (error) {
        console.error('[ComfyUI] 状态通知失败', error instanceof Error ? error.name : 'unknown');
      }
    }
  }
}
