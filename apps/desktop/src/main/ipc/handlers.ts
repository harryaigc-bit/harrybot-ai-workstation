/**
 * IPC Handlers
 *
 * Registers all ipcMain.handle handlers for the application.
 * Each handler corresponds to a channel defined in @hairuibo/ipc-contracts.
 * Only whitelisted channels are handled — unregistered channels are rejected.
 */

import { ipcMain, app, BrowserWindow } from 'electron';
import {
  ASSET_CHANNELS,
  STORY_CHANNELS,
  LOCATION_CHANNELS,
  DATABASE_ENTRY_CHANNELS,
  CHARACTER_WRITE_CHANNELS,
  FILM_PRODUCTION_WRITE_CHANNELS,
  IPC_CHANNELS,
  isAllowedChannel,
} from '@hairuibo/ipc-contracts';
import type { IpcChannel } from '@hairuibo/ipc-contracts';
import type { AppVersionInfo } from '@hairuibo/shared-types';
import { registerProjectHandlers } from './project-handlers';
import { registerModelAssetHandler } from './model-asset-handler';
import { registerAssetHandlers } from './asset-handlers';
import { registerCharacterHandlers } from './character-handlers';
import { registerStoryHandlers } from './story-handlers';
import { closeGeneralLibrary, configureGeneralLibraryRoot } from './general-library';
import { registerDatabaseEntryHandlers } from './database-entry-handlers';
import { registerWorldMapHandlers } from './world-map-handlers';
import { join } from 'node:path';
import { defaultHostDeps, registerWorldMapV2Host } from '../world-map-v2-host/handlers';
import { registerPromptHandlers } from './prompt-handlers';
import { registerPortfolioHandlers } from './portfolio-handlers';
import { registerFilmProductionHandlers } from './film-production-handlers';
import { registerWorkflowHandlers } from './workflow-handlers';
import { registerSettingsHandlers } from './settings-handlers';
import { registerScreenplayHandlers } from './screenplay-handlers';
import { registerCharacterRelationHandlers } from './character-relation-handlers';
import { registerStoryProfileHandlers } from './story-profile-handlers';
import { registerWorkHandlers } from './work-handlers';
import { registerWorkEntryHandlers } from './work-entry-handlers';
import { registerWritingHandlers } from './writing-handlers';
import { registerWorkspaceHandlers } from './workspace-handlers';
import { registerAssetVersionBytesHandlers } from './asset-version-bytes-handlers';
import { registerLibraryHandlers } from './library-handlers';
import { registerReferenceLibraryHandlers } from './reference-library-handlers';
import { configureLegacyIpcGuard } from './legacy-ipc-boundary';
import { configureProjectPathBoundary } from './project-path-boundary';
import { getActiveProjectRef, getSharedProjectSession } from './project-session-access';
import { registerFacsKnowledgeHandlers } from './facs-knowledge-handlers';
import { registerExpressionAuthoringHandlers } from './expression-authoring-handlers';
import { registerGeminiExchange } from '../exchange/exchange-ipc';

// The channel constants are the source of truth for legacy CRUD actions.
const projectWrites = new Set<string>(CHARACTER_WRITE_CHANNELS);
for (const channels of [ASSET_CHANNELS, STORY_CHANNELS, LOCATION_CHANNELS, DATABASE_ENTRY_CHANNELS]) {
  for (const [key, channel] of Object.entries(channels)) {
    if (/(?:^|_)(CREATE|UPDATE|DELETE|ADD|REMOVE|SET|BIND|UNBIND|ATTACH|DETACH|REPLACE|RESTORE|RECYCLE|PURGE|IMPORT|FORK|COMMIT|APPLY|CHECKPOINT|REORDER|SAVE|CONFIGURE|REJECT|RELINK|PROMOTE|COPY)(?:_|$)/u.test(key) && !key.endsWith('_GUARD')) projectWrites.add(channel);
  }
}

projectWrites.add(ASSET_CHANNELS.CLEANUP_EXPIRED);
projectWrites.add(ASSET_CHANNELS.DISCONNECT_LINK);
for (const channel of FILM_PRODUCTION_WRITE_CHANNELS) projectWrites.add(channel);
projectWrites.delete(LOCATION_CHANNELS.LOCATION_GLOBAL_COPY_TO_GLOBAL);
projectWrites.delete(DATABASE_ENTRY_CHANNELS.DB_ENTRY_SAVE_AS_GLOBAL);

/**
 * Register all IPC handlers.
 * Called once during app initialization.
 */
export function registerIpcHandlers(): void {
  // ---- Pre-M14 G-01b: sender + open-project check in front of every legacy handler ----
  configureLegacyIpcGuard({
    isTrustedSender: (sender) =>
      BrowserWindow.getAllWindows().some(
        (window) => !window.isDestroyed() && window.webContents === sender,
      ),
    getActiveProjectId: () => getActiveProjectRef()?.projectId ?? null,
    isActiveProjectReadOnly: () => getActiveProjectRef()?.readOnly ?? false,
    isWriteChannel: (channel) => projectWrites.has(channel),
  });

  // ---- Pre-M14 G-02: the application refuses raw destination paths and unregistered roots ----
  configureProjectPathBoundary({ strict: true });
  registerGeminiExchange();

  // ---- app:get-version ----
  ipcMain.handle(IPC_CHANNELS.GET_VERSION, (): AppVersionInfo => {
    return {
      version: app.getVersion(),
      electronVersion: process.versions.electron,
      chromeVersion: process.versions.chrome,
      nodeVersion: process.versions.node,
    };
  });

  // ---- M03: Project Core handlers ----
  registerProjectHandlers();

  // ---- M04: Asset Engine handlers ----
  registerAssetHandlers();
  registerModelAssetHandler(getSharedProjectSession());

  // ---- M05: Character Engine handlers ----
  registerCharacterHandlers();

  // ---- M06: Story Engine handlers ----
  registerStoryHandlers();

  // ---- M14: 通用角色库 — a global character store beside the Global database, answered through the character and
  // asset channels when a request names GENERAL_LIBRARY_PROJECT_ID (it never is a 作品 and never in a project list)
  configureGeneralLibraryRoot(() => join(app.getPath('userData'), 'general-library'));
  app.on('before-quit', closeGeneralLibrary);

  // ---- M08: Database Entry handlers ----
  registerDatabaseEntryHandlers();

  // ---- M08-B16: World Map handlers ----
  // The returned teardown disposes the cached per-session World Map runtime on app shutdown
  // (project close disposes it separately via the project-close hook).
  const disposeWorldMapRuntime = registerWorldMapHandlers();
  app.on('before-quit', disposeWorldMapRuntime);

  // ---- WorldMap V2: project-owned history, paging, portability and the unsaved-map guard ----
  app.on(
    'before-quit',
    registerWorldMapV2Host(
      defaultHostDeps({ workerFile: join(__dirname, 'world-map-v2-worker.cjs') }),
    ),
  );
  app.on('before-quit', registerPromptHandlers());
  app.on('before-quit', registerPortfolioHandlers());
  app.on('before-quit', registerFilmProductionHandlers());
  app.on('before-quit', registerWorkflowHandlers());

  // ---- Pre-M14 G-03: AI provider / model / credential settings ----
  app.on('before-quit', registerSettingsHandlers());

  // ---- Pre-M14 G-06: Screenplay (writing desk) handlers ----
  app.on('before-quit', registerScreenplayHandlers());

  // ---- Pre-M14 G-08: character relationships ----
  app.on('before-quit', registerCharacterRelationHandlers());
  app.on('before-quit', registerStoryProfileHandlers());
  app.on('before-quit', registerWorkHandlers());
  app.on('before-quit', registerWorkEntryHandlers());
  app.on('before-quit', registerWritingHandlers());
  app.on('before-quit', registerWorkspaceHandlers());

  // ---- Pre-M14 CR-01: exact AssetVersion byte retrieval (read-only) ----
  app.on('before-quit', registerAssetVersionBytesHandlers());

  // ---- Pre-M14 G-07: professional libraries (Global scope) ----
  app.on('before-quit', registerLibraryHandlers());

  // ---- Reference library: the delivered database package, read-only ----
  app.on('before-quit', registerReferenceLibraryHandlers());
  // ---- IMPLEMENT-E: FACS Knowledge (read-only) handlers ----
  registerFacsKnowledgeHandlers();

  // ---- AUTHORING-A: FACS Authoring atomic expression load / save ----
  registerExpressionAuthoringHandlers();

  // ---- Security: Reject unregistered channels ----
  ipcMain.on('ipc-message', (_event, channel: string) => {
    if (!isAllowedChannel(channel)) {
      console.error(`[Security] Rejected IPC channel: ${channel}`);
    }
  });
}

/**
 * Type-safe IPC handler registration helper.
 * Ensures handler return type matches the channel's response type.
 */
export function registerHandler<TChannel extends IpcChannel>(
  channel: TChannel,
  handler: () => unknown,
): void {
  if (!isAllowedChannel(channel)) {
    console.error(`[Security] Attempted to register unallowed channel: ${channel}`);
    return;
  }
  ipcMain.handle(channel, handler);
}
