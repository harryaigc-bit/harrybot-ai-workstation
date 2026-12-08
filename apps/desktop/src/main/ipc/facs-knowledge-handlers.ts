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
  console.error(`[FacsKnowledge] ${message}`, detail);
}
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
export function registerFacsKnowledgeHandlers(target = getFacsKnowledgeService()): void {
  for (const channel of Object.values(FACS_KNOWLEDGE_CHANNELS) as FacsKnowledgeChannel[]) {
    guardedIpcMain.removeHandler(channel);
    guardedIpcMain.handle(channel, (_event, request: unknown) => target.handle(channel, request));
  }
}
