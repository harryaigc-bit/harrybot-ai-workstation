/**
 * FACS Knowledge IPC handlers (IMPLEMENT-E) — hairuibo:facsknowledge:*
 *
 * Read-only bridge. The runtime (pack loader → repository → services →
 * resolver) is created once per app run and initialized lazily on first use.
 * The pack location is decided here in Main; no channel accepts a path.
 *
 * Handlers register through `guardedIpcMain` (the G-01b sender / request boundary used by every
 * other project-aware domain), with removeHandler first so a repeated registration (tests, hot restart) never
 * throws "second handler".
 */

import { app } from 'electron';
import { FACS_KNOWLEDGE_CHANNELS } from '@hairuibo/ipc-contracts';
import type { FacsKnowledgeChannel } from '@hairuibo/ipc-contracts';
import { createDirectoryPackSource } from '@hairuibo/facs-knowledge-core';
import { getSharedGlobalDb } from './database-entry-handlers';
import { guardedIpcMain } from './legacy-ipc-boundary';
import { resolveFacsKnowledgeBundleDirectory } from '../facs-knowledge/pack-location';
import { FacsKnowledgeRuntime } from '../facs-knowledge/runtime';
import { FacsKnowledgeIpcService } from '../facs-knowledge/service';

let service: FacsKnowledgeIpcService | null = null;

function log(message: string, detail?: unknown): void {
  // Internal diagnostics only; the Renderer receives scrubbed error DTOs.
  console.error(`[FacsKnowledge] ${message}`, detail);
}

/** The app-wide service instance (created on first registration). */
export function getFacsKnowledgeService(): FacsKnowledgeIpcService {
  service ??= new FacsKnowledgeIpcService(
    new FacsKnowledgeRuntime({
      createPackSource: () =>
        createDirectoryPackSource(
          resolveFacsKnowledgeBundleDirectory({
            isPackaged: app.isPackaged,
            resourcesPath: process.resourcesPath,
            appPath: app.getAppPath(),
            env: process.env,
          }),
        ),
      getGlobalDb: getSharedGlobalDb,
      log,
    }),
    log,
  );
  return service;
}

/** Register every hairuibo:facsknowledge:* handler. Safe to call more than once. */
export function registerFacsKnowledgeHandlers(target = getFacsKnowledgeService()): void {
  for (const channel of Object.values(FACS_KNOWLEDGE_CHANNELS) as FacsKnowledgeChannel[]) {
    guardedIpcMain.removeHandler(channel);
    guardedIpcMain.handle(channel, (_event, request: unknown) => target.handle(channel, request));
  }
}
