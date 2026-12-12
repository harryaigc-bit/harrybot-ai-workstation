import { ipcMain, app, BrowserWindow } from 'electron';
import {
  ASSET_CHANNELS,
  STORY_CHANNELS,
  LOCATION_CHANNELS,
  DATABASE_ENTRY_CHANNELS,
  CHARACTER_WRITE_CHANNELS,
  FILM_PRODUCTION_WRITE_CHANNELS,
  TELA_WRITE_CHANNELS,
  SERIES_BIBLE_WRITE_CHANNELS,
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
import { registerTeamHandlers } from '../team/team-ipc';
import { registerWorkflowHandlers } from './workflow-handlers';
import { registerSettingsHandlers } from './settings-handlers';
import { registerScreenplayHandlers } from './screenplay-handlers';
import { registerCharacterRelationHandlers } from './character-relation-handlers';
import { registerStoryProfileHandlers } from './story-profile-handlers';
import { registerWorkHandlers } from './work-handlers';
import { registerWorkEntryHandlers } from './work-entry-handlers';
import { registerSeriesBibleHandlers } from './series-bible-handlers';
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
const projectWrites = new Set<string>([
  ...CHARACTER_WRITE_CHANNELS,
  ...TELA_WRITE_CHANNELS,
  ...SERIES_BIBLE_WRITE_CHANNELS,
]);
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
export function registerIpcHandlers(): void {
  configureLegacyIpcGuard({
    isTrustedSender: (sender) =>
      BrowserWindow.getAllWindows().some(
        (window) => !window.isDestroyed() && window.webContents === sender,
      ),
    getActiveProjectId: () => getActiveProjectRef()?.projectId ?? null,
    isActiveProjectReadOnly: () => getActiveProjectRef()?.readOnly ?? false,
    isWriteChannel: (channel) => projectWrites.has(channel),
  });
  configureProjectPathBoundary({ strict: true });
  registerGeminiExchange();
  ipcMain.handle(IPC_CHANNELS.GET_VERSION, (): AppVersionInfo => {
    return {
      version: app.getVersion(),
      electronVersion: process.versions.electron,
      chromeVersion: process.versions.chrome,
      nodeVersion: process.versions.node,
    };
  });
  registerProjectHandlers();
  registerAssetHandlers();
  registerModelAssetHandler(getSharedProjectSession());
  registerCharacterHandlers();
  registerStoryHandlers();
  configureGeneralLibraryRoot(() => join(app.getPath('userData'), 'general-library'));
  app.on('before-quit', closeGeneralLibrary);
  registerDatabaseEntryHandlers();
  const disposeWorldMapRuntime = registerWorldMapHandlers();
  app.on('before-quit', disposeWorldMapRuntime);
  app.on(
    'before-quit',
    registerWorldMapV2Host(
      defaultHostDeps({ workerFile: join(__dirname, 'world-map-v2-worker.cjs') }),
    ),
  );
  app.on('before-quit', registerPromptHandlers());
  app.on('before-quit', registerPortfolioHandlers());
  app.on('before-quit', registerFilmProductionHandlers());
  app.on('before-quit', registerTeamHandlers());
  app.on('before-quit', registerWorkflowHandlers());
  app.on('before-quit', registerSettingsHandlers());
  app.on('before-quit', registerScreenplayHandlers());
  app.on('before-quit', registerCharacterRelationHandlers());
  app.on('before-quit', registerStoryProfileHandlers());
  app.on('before-quit', registerWorkHandlers());
  app.on('before-quit', registerSeriesBibleHandlers());
  app.on('before-quit', registerWorkEntryHandlers());
  app.on('before-quit', registerWritingHandlers());
  app.on('before-quit', registerWorkspaceHandlers());
  app.on('before-quit', registerAssetVersionBytesHandlers());
  app.on('before-quit', registerLibraryHandlers());
  app.on('before-quit', registerReferenceLibraryHandlers());
  registerFacsKnowledgeHandlers();
  registerExpressionAuthoringHandlers();
  ipcMain.on('ipc-message', (_event, channel: string) => {
    if (!isAllowedChannel(channel)) {
      console.error(`[Security] Rejected IPC channel: ${channel}`);
    }
  });
}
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
