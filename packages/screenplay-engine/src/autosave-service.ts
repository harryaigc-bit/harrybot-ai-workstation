/* global setTimeout, clearTimeout */
/**
 * Autosave Service (M07-16)
 *
 * Manages automatic saving of screenplay documents with debounce,
 * retry logic, and lifecycle management.
 *
 * State Machine: CLEAN → DIRTY → SAVING → CLEAN
 *                            ↓         ↓
 *                        (retry)   SAVE_FAILED → (retry) → SAVING
 *
 * Key Rules:
 * - Save failure does NOT clear dirty flag
 * - Maximum 3 retries with configurable delay
 * - Lifecycle flush contract: dispose() must flush pending changes
 * - contentVersion conflict detection
 * - Save transaction is atomic
 * - Does NOT create ScriptVersion on every keystroke
 */

import type { ILogger } from '@hairuibo/logger';
import { SCRIPT_ERROR_CODES } from '@hairuibo/error-codes';

// ============================================================================
// Types
// ============================================================================

/** Autosave state machine states */
export const AUTOSAVE_STATES = ['CLEAN', 'DIRTY', 'SAVING', 'SAVE_FAILED'] as const;
export type AutosaveState = (typeof AUTOSAVE_STATES)[number];

/** Configuration for AutosaveService */
export interface AutosaveConfig {
  /** Debounce delay in ms before triggering save (default: 1000) */
  readonly debounceMs?: number;
  /** Maximum retry attempts on save failure (default: 3) */
  readonly maxRetries?: number;
  /** Delay between retry attempts in ms (default: 2000) */
  readonly retryDelayMs?: number;
}

/** Callback for state changes */
export type AutosaveStateChangeCallback = (
  newState: AutosaveState,
  previousState: AutosaveState,
) => void;

/** Interface for the save target — typically ScriptService */
export interface AutosaveSaveTarget {
  /** Save the current document content. Must be atomic. */
  saveCurrent(documentId: string, projectId: string, contentVersion: number): Promise<void>;
}

// ============================================================================
// Service
// ============================================================================

export class AutosaveService {
  private readonly saveTarget: AutosaveSaveTarget;
  private readonly logger: ILogger | undefined;
  private readonly debounceMs: number;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;

  private state: AutosaveState = 'CLEAN';
  private dirty = false;
  private saving: Promise<void> | null = null;
  private documentSwitchSeq = 0;
  private retryCount = 0;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  private readonly stateChangeCallbacks: AutosaveStateChangeCallback[] = [];

  // Document tracking
  private documentId: string | null = null;
  private projectId: string | null = null;
  private contentVersion = 0;
  private savedContentVersion = 0;

  constructor(saveTarget: AutosaveSaveTarget, logger?: ILogger, config?: AutosaveConfig) {
    this.saveTarget = saveTarget;
    this.logger = logger;
    this.debounceMs = config?.debounceMs ?? 1000;
    this.maxRetries = config?.maxRetries ?? 3;
    this.retryDelayMs = config?.retryDelayMs ?? 2000;
  }

  // ========================================================================
  // Public API
  // ========================================================================

  /**
   * Set the current document context for autosave.
   * Called when the user switches documents.
   */
  async setDocument(documentId: string, projectId: string, contentVersion: number): Promise<void> {
    const switchSeq = ++this.documentSwitchSeq;
    if (this.dirty || this.saving) await this.flush();
    if (this.disposed || switchSeq !== this.documentSwitchSeq) return;
    this.documentId = documentId;
    this.projectId = projectId;
    this.contentVersion = contentVersion;
    this.savedContentVersion = contentVersion;
    this.dirty = false;
    this.retryCount = 0;
    this.clearTimers();
    this.setState('CLEAN');
  }

  /**
   * Mark the document as dirty and start the debounce timer.
   * Called after each editor transaction.
   */
  markDirty(): void {
    if (this.disposed) {
      this.logger?.warn('AutosaveService: markDirty called after dispose', {});
      return;
    }

    this.dirty = true;
    this.contentVersion++;
    this.logger?.debug('AutosaveService: markDirty', {
      contentVersion: this.contentVersion,
    });

    // If currently in SAVE_FAILED, allow retry by transitioning to DIRTY
    if (this.state === 'SAVE_FAILED' || this.state === 'CLEAN' || this.state === 'SAVING') {
      this.setState('DIRTY');
    }

    // Reset debounce timer
    this.clearDebounceTimer();
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.save();
    }, this.debounceMs);
  }

  /**
   * Mark the document as clean (e.g., after a successful manual save).
   */
  markClean(): void {
    this.dirty = false;
    this.retryCount = 0;
    this.clearDebounceTimer();
    this.setState('CLEAN');
  }

  /**
   * Execute the save operation.
   * DIRTY → SAVING → CLEAN (on success) or SAVE_FAILED (on failure).
   * Failure does NOT clear the dirty flag.
   */
  async save(): Promise<void> {
    if (this.saving) return this.saving;
    if (this.disposed || !this.dirty || !this.documentId || !this.projectId) return;
    this.saving = this.drain(this.documentId, this.projectId);
    return this.saving;
  }

  private async drain(documentId: string, projectId: string): Promise<void> {
    try {
      while (this.dirty) {
        const version = this.contentVersion;
        this.setState('SAVING');
        await this.saveTarget.saveCurrent(documentId, projectId, version);
        this.savedContentVersion = version;
        this.dirty = this.contentVersion !== version;
        this.retryCount = 0;
        if (!this.dirty) this.setState('CLEAN');
      }
    } catch (error) {
      // Save failure does NOT clear dirty
      this.logger?.error(
        'AutosaveService: save failed',
        SCRIPT_ERROR_CODES.SCRIPT_AUTOSAVE_FAILED,
        {
          documentId: this.documentId,
          retryCount: this.retryCount,
          error: error instanceof Error ? error.message : String(error),
        },
      );

      if (this.retryCount < this.maxRetries) {
        this.retryCount++;
        this.logger?.info('AutosaveService: scheduling retry', {
          retryCount: this.retryCount,
          maxRetries: this.maxRetries,
        });
        this.setState('SAVE_FAILED');
        this.scheduleRetry();
      } else {
        this.logger?.error(
          'AutosaveService: max retries exceeded',
          SCRIPT_ERROR_CODES.SCRIPT_AUTOSAVE_FAILED,
          {
            documentId: this.documentId,
            retryCount: this.retryCount,
          },
        );
        this.setState('SAVE_FAILED');
        // Stay in SAVE_FAILED — dirty flag remains set
      }
    } finally {
      this.saving = null;
    }
  }

  /**
   * Lifecycle flush: immediately save any pending changes.
   * Called before component disposal to ensure no data loss.
   */
  async flush(): Promise<void> {
    if (this.disposed) {
      return;
    }

    this.clearDebounceTimer();
    this.clearRetryTimer();

    if (this.dirty || this.saving) {
      // Reset retry count for flush to ensure it goes through
      this.retryCount = 0;
      await this.save();
      if (this.dirty) {
        if (this.state === 'SAVE_FAILED') {
          this.clearTimers();
          throw new Error(SCRIPT_ERROR_CODES.SCRIPT_AUTOSAVE_FAILED);
        }
        if (this.documentId && this.projectId) await this.flush();
      }
    }
  }

  /**
   * Dispose the service. Flushes pending changes first.
   * After disposal, markDirty() and save() are no-ops.
   */
  async dispose(): Promise<void> {
    if (this.disposed) {
      return;
    }

    // Lifecycle flush contract: flush before disposal
    try {
      await this.flush();
    } finally {
      this.disposed = true;
      this.clearTimers();
      this.stateChangeCallbacks.length = 0;
      this.logger?.debug('AutosaveService: disposed', {});
    }
  }

  /**
   * Get the current autosave state.
   */
  getState(): AutosaveState {
    return this.state;
  }

  /**
   * Check if the document has unsaved changes.
   */
  isDirty(): boolean {
    return this.dirty;
  }

  /**
   * Register a callback for state changes.
   */
  onStateChange(callback: AutosaveStateChangeCallback): void {
    this.stateChangeCallbacks.push(callback);
  }

  /**
   * Remove a state change callback.
   */
  offStateChange(callback: AutosaveStateChangeCallback): void {
    const index = this.stateChangeCallbacks.indexOf(callback);
    if (index >= 0) {
      this.stateChangeCallbacks.splice(index, 1);
    }
  }

  /**
   * Get the current content version.
   */
  getContentVersion(): number {
    return this.contentVersion;
  }

  /**
   * Get the saved content version.
   */
  getSavedContentVersion(): number {
    return this.savedContentVersion;
  }

  // ========================================================================
  // Private Helpers
  // ========================================================================

  private setState(newState: AutosaveState): void {
    const previous = this.state;
    if (previous === newState) {
      return;
    }
    this.state = newState;
    this.logger?.debug('AutosaveService: state change', {
      from: previous,
      to: newState,
    });
    for (const callback of this.stateChangeCallbacks) {
      try {
        callback(newState, previous);
      } catch {
        // Swallow callback errors
      }
    }
  }

  private scheduleRetry(): void {
    this.clearRetryTimer();
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.save();
    }, this.retryDelayMs);
  }

  private clearDebounceTimer(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  private clearRetryTimer(): void {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearDebounceTimer();
    this.clearRetryTimer();
  }
}
