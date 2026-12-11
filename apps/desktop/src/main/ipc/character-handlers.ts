import { legacyIpcMain as ipcMain } from './legacy-ipc-boundary';
import { CHARACTER_CHANNELS, GENERAL_LIBRARY_PROJECT_ID, toIpcRejection } from '@hairuibo/ipc-contracts';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import { readCharacterIpOrigin, removeCharacterIpAppearance } from '@hairuibo/shared-types';
import { z } from 'zod';
import type {
  CharacterCollectionListRequest,
  CharacterCollectionGetRequest,
  CharacterCollectionCreateRequest,
  CharacterCollectionUpdateRequest,
  CharacterCollectionDeleteRequest,
  CharacterListRequest,
  CharacterGetRequest,
  CharacterCreateRequest,
  CharacterUpdateRequest,
  CharacterRenameRequest,
  CharacterMoveRequest,
  CharacterArchiveRequest,
  CharacterCopyRequest,
  CharacterDeleteGuardRequest,
  CharacterDeleteRequest,
  CharacterSearchRequest,
  CharacterStateListRequest,
  CharacterStateGetRequest,
  CharacterStateCreateRequest,
  CharacterStateUpdateRequest,
  CharacterStateCopyRequest,
  CharacterStateSetDefaultRequest,
  CharacterStateDeleteGuardRequest,
  CharacterStateDeleteRequest,
  CharacterEffectiveProfileRequest,
  CharacterResolveAssetRequest,
  CharacterTimelineListRequest,
  CharacterTimelineGetRequest,
  CharacterTimelineCreateRequest,
  CharacterTimelineUpdateRequest,
  CharacterTimelineDeleteRequest,
  CharacterTimelineAddParticipantRequest,
  CharacterTimelineRemoveParticipantRequest,
  CharacterTimelineReorderRequest,
  CharacterQueryReferencesRequest,
  CharacterStateQueryReferencesRequest,
  CharacterAIProposalRequest,
  CharacterAIProposalApplyRequest,
  CharacterAIProposalRejectRequest,
} from '@hairuibo/ipc-contracts';
import { CharacterService, CharacterAIProposalService } from '@hairuibo/character-core';
import { StoryCastService } from '@hairuibo/story-engine';
import { AssetReferenceService } from '@hairuibo/asset-core';
import { CharacterAssetService } from '@hairuibo/character-core';
import { ProjectSessionService } from '@hairuibo/project-core';
import { getActiveProjectRef, getSharedProjectSession } from './project-session-access';
import { getGeneralLibrary } from './general-library';
import {
  copyCharacterLookAcrossWorks,
  syncCharacterIpAppearance,
  transferCharacterIp,
} from './character-ip-transfer';
import { listCharacterIpCrossProjectAppearances } from './character-ip-cross-project';
import { localizeLegacyWorkCast } from './work-local-cast';
import { characterLookReuseOptions, reuseCharacterLook } from './character-look-reuse';
import { backfillCharacterBaseFields } from './character-base-backfill';
import { validateCharacterStateWorkScope } from './character-state-work-scope';
const ipTransferRequest = z.discriminatedUnion('direction', [
  z.object({
    projectId: z.string().uuid(), direction: z.literal('to_work'), characterId: z.string().uuid(),
    targetCollectionIds: z.array(z.string().uuid()).min(1).max(50),
    mode: z.enum(['full_copy', 'skeleton_link']).optional(),
    sourceGeneralStateId: z.string().uuid().optional(),
    inWorkName: z.string().max(120).optional(),
    inWorkRoleLabel: z.string().max(64).optional(),
    onExistingSameName: z.enum(['LINK_AND_SYNC', 'CREATE_COPY', 'SKIP']).optional(),
  }).strict(),
  z.object({
    projectId: z.string().uuid(), direction: z.literal('to_general'), characterId: z.string().uuid(),
    targetCollectionIds: z.array(z.string().uuid()).length(1),
    mode: z.enum(['full_copy', 'skeleton_link']).optional(),
  }).strict(),
]);
const ipSyncAppearanceRequest = z.object({
  projectId: z.string().uuid(),
  generalCharacterId: z.string().uuid(),
  generalStateId: z.string().uuid().optional(),
  workCharacterId: z.string().uuid(),
  direction: z.enum(['master_to_work', 'work_to_master']),
  includeStyling: z.boolean().optional(),
  includeAssets: z.boolean().optional(),
}).strict();
const ipCopyLookAcrossWorksRequest = z.object({
  projectId: z.string().uuid(),
  sourceWorkCharacterId: z.string().uuid(),
  sourceStateId: z.string().uuid(),
  targetWorkCharacterIds: z.array(z.string().uuid()).min(1).max(50),
  newStateName: z.string().max(100).optional(),
}).strict();
const ipCrossProjectAppearancesRequest = z.object({
  projectId: z.string().min(1),
  generalCharacterId: z.string().uuid(),
}).strict();
const lookReuseScope = z.object({
  projectId: z.string().uuid(),
  target: z.enum(['work', 'ip']),
  characterId: z.string().uuid(),
}).strict();
const lookReuseRequest = lookReuseScope.extend({
  source: z.enum(['work', 'ip']),
  sourceStateId: z.string().uuid(),
});
class CharacterIpcContext {
  get sessionService(): ProjectSessionService {
    return getSharedProjectSession();
  }
  getProjectDb(): ReturnType<ProjectSessionService['getDb']> {
    return this.sessionService.getDb();
  }
}
const ctx = new CharacterIpcContext();
function assertWritableActiveProject(
  context: CharacterIpcContext,
  requestProjectId: string,
): ReturnType<ProjectSessionService['getDb']> {
  if (requestProjectId === GENERAL_LIBRARY_PROJECT_ID) {
    return getGeneralLibrary().db;
  }
  const active = context.sessionService.getCurrentContext();
  if (!active) {
    throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_NOT_OPEN, '请先打开目标项目。');
  }
  if (active.projectId !== requestProjectId) {
    throw new HairuiboError(
      PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH,
      'PROJECT_SESSION_MISMATCH: 当前打开项目与请求项目不一致。',
    );
  }
  if (active.readOnly) {
    throw new HairuiboError(
      PROJECT_ERROR_CODES.PROJECT_PATH_NOT_WRITABLE,
      '当前项目以只读方式打开，不能修改。',
    );
  }
  return context.getProjectDb();
}
export function registerCharacterHandlers(): void {
  ipcMain.handle(CHARACTER_CHANNELS.LOOK_REUSE_OPTIONS, async (_event, input: unknown) => {
    try {
      const request = lookReuseScope.parse(input);
      const active = getActiveProjectRef();
      if (!active || active.projectId !== request.projectId)
        throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH, '请先打开作品所在项目。');
      const general = getGeneralLibrary();
      return { options: characterLookReuseOptions({ ...active, db: ctx.getProjectDb() }, { ...general.context, db: general.db }, request) };
    } catch (error) { throw toIpcRejection(error); }
  });
  ipcMain.handle(CHARACTER_CHANNELS.LOOK_REUSE, async (_event, input: unknown) => {
    try {
      const request = lookReuseRequest.parse(input);
      const active = getActiveProjectRef();
      if (!active || active.projectId !== request.projectId)
        throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH, '请先打开作品所在项目。');
      if (request.target === 'work' && active.readOnly)
        throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_PATH_NOT_WRITABLE, '当前项目以只读方式打开。');
      const general = getGeneralLibrary();
      const state = await reuseCharacterLook({ ...active, db: ctx.getProjectDb() }, { ...general.context, db: general.db }, request, () => {
        if (getActiveProjectRef()?.sessionId !== active.sessionId)
          throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH, '项目已切换，请重新选择形象。');
      });
      return { state };
    } catch (error) { throw toIpcRejection(error); }
  });
  ipcMain.handle(CHARACTER_CHANNELS.CHARACTER_IP_TRANSFER, async (_event, input: unknown) => {
    try {
      const parsed = ipTransferRequest.parse(input);
      const active = getActiveProjectRef();
      if (!active || active.projectId !== parsed.projectId)
        throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH, '请先打开要传输角色的项目。');
      if (active.readOnly)
        throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_PATH_NOT_WRITABLE, '当前项目以只读方式打开。');
      const general = getGeneralLibrary();
      return await transferCharacterIp(
        { ...active, db: ctx.getProjectDb() },
        { ...general.context, db: general.db },
        { ...parsed, targetCollectionIds: [...new Set(parsed.targetCollectionIds)] },
        () => {
          if (getActiveProjectRef()?.sessionId !== active.sessionId)
            throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH, '项目已切换，角色传输已停止。');
        },
      );
    } catch (error) { throw toIpcRejection(error); }
  });
  ipcMain.handle(CHARACTER_CHANNELS.CHARACTER_IP_SYNC_APPEARANCE, async (_event, input: unknown) => {
    try {
      const parsed = ipSyncAppearanceRequest.parse(input);
      const active = getActiveProjectRef();
      if (!active || active.projectId !== parsed.projectId)
        throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH, '请先打开要同步外貌的项目。');
      if (parsed.direction === 'master_to_work' && active.readOnly)
        throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_PATH_NOT_WRITABLE, '当前项目以只读方式打开。');
      const general = getGeneralLibrary();
      return await syncCharacterIpAppearance(
        { ...active, db: ctx.getProjectDb() },
        { ...general.context, db: general.db },
        parsed,
        () => {
          if (getActiveProjectRef()?.sessionId !== active.sessionId)
            throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH, '项目已切换，外貌同步已停止。');
        },
      );
    } catch (error) { throw toIpcRejection(error); }
  });
  ipcMain.handle(CHARACTER_CHANNELS.CHARACTER_IP_COPY_LOOK_ACROSS_WORKS, async (_event, input: unknown) => {
    try {
      const parsed = ipCopyLookAcrossWorksRequest.parse(input);
      const active = getActiveProjectRef();
      if (!active || active.projectId !== parsed.projectId)
        throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH, '请先打开作品所在项目。');
      if (active.readOnly)
        throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_PATH_NOT_WRITABLE, '当前项目以只读方式打开。');
      return copyCharacterLookAcrossWorks(
        { ...active, db: ctx.getProjectDb() },
        parsed,
        () => {
          if (getActiveProjectRef()?.sessionId !== active.sessionId)
            throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH, '项目已切换，跨作品复用造型已停止。');
        },
      );
    } catch (error) { throw toIpcRejection(error); }
  });
  ipcMain.handle(CHARACTER_CHANNELS.CHARACTER_IP_CROSS_PROJECT_APPEARANCES, async (_event, input: unknown) => {
    try {
      const parsed = ipCrossProjectAppearancesRequest.parse(input);
      const general = getGeneralLibrary();
      const active = getActiveProjectRef();
      let activeDb: ReturnType<ProjectSessionService['getDb']> | null = null;
      if (active) {
        try {
          activeDb = ctx.sessionService.isOpen() ? ctx.sessionService.getDb() : null;
        } catch {
          activeDb = null;
        }
      }
      const appearances = await listCharacterIpCrossProjectAppearances(
        { ...general.context, db: general.db },
        active,
        activeDb,
        parsed.generalCharacterId,
      );
      return { appearances };
    } catch (error) { throw toIpcRejection(error); }
  });
  ipcMain.handle(
    CHARACTER_CHANNELS.COLLECTION_LIST,
    async (_event, request: CharacterCollectionListRequest) => {
      try {
        const db = ctx.getProjectDb();
        const service = new CharacterService(db);
        const collections = service.listCollections(request.projectId);
        return { collections };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.COLLECTION_GET,
    async (_event, request: CharacterCollectionGetRequest) => {
      try {
        const db = ctx.getProjectDb();
        const service = new CharacterService(db);
        const collection = service.getCollection(request.projectId, request.collectionId);
        return { collection };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.COLLECTION_CREATE,
    async (_event, request: CharacterCollectionCreateRequest) => {
      try {
        const db = assertWritableActiveProject(ctx, request.projectId);
        const service = new CharacterService(db);
        const collection = service.createCollection({
          projectId: request.projectId,
          name: request.name,
          sortOrder: request.sortOrder,
          platform: request.platform,
        });
        return { collection };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.COLLECTION_UPDATE,
    async (_event, request: CharacterCollectionUpdateRequest) => {
      try {
        const db = assertWritableActiveProject(ctx, request.projectId);
        const service = new CharacterService(db);
        const collection = service.updateCollection(request.projectId, request.collectionId, {
          name: request.name,
          sortOrder: request.sortOrder,
        });
        return { collection };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.COLLECTION_DELETE,
    async (_event, request: CharacterCollectionDeleteRequest) => {
      try {
        const db = assertWritableActiveProject(ctx, request.projectId);
        const service = new CharacterService(db);
        const deleted = service.deleteCollection(
          request.projectId,
          request.collectionId,
          request.force,
        );
        return { deleted };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.CHARACTER_LIST,
    async (_event, request: CharacterListRequest) => {
      try {
        const db = ctx.getProjectDb();
        if (request.projectId !== GENERAL_LIBRARY_PROJECT_ID && !ctx.sessionService.getCurrentContext()?.readOnly)
          localizeLegacyWorkCast(db, request.projectId, request.collectionId);
        if (!ctx.sessionService.getCurrentContext()?.readOnly) backfillCharacterBaseFields(db, request.projectId);
        const service = new CharacterService(db);
        const characters = service.listCharacters(request.projectId, {
          collectionId: request.collectionId,
          archiveFilter: request.archiveFilter,
          nameContains: request.nameContains,
          roleLabel: request.roleLabel,
          limit: request.limit,
          offset: request.offset,
        });
        return { characters };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.CHARACTER_LIST_BY_PROJECT,
    async (_event, request: CharacterListRequest) => {
      try {
        const db = ctx.getProjectDb();
        if (request.projectId !== GENERAL_LIBRARY_PROJECT_ID && !ctx.sessionService.getCurrentContext()?.readOnly)
          localizeLegacyWorkCast(db, request.projectId, request.collectionId);
        if (!ctx.sessionService.getCurrentContext()?.readOnly) backfillCharacterBaseFields(db, request.projectId);
        const service = new CharacterService(db);
        const characters = service.listCharacters(request.projectId, {
          collectionId: request.collectionId,
          archiveFilter: request.archiveFilter,
          nameContains: request.nameContains,
          roleLabel: request.roleLabel,
          limit: request.limit,
          offset: request.offset,
        });
        return { characters };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(CHARACTER_CHANNELS.CHARACTER_GET, async (_event, request: CharacterGetRequest) => {
    try {
      const db = ctx.getProjectDb();
      if (!ctx.sessionService.getCurrentContext()?.readOnly) backfillCharacterBaseFields(db, request.projectId, request.characterId);
      const service = new CharacterService(db);
      const character = service.getCharacter(request.projectId, request.characterId);
      return { character };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });
  ipcMain.handle(
    CHARACTER_CHANNELS.CHARACTER_GET_WITH_STATES,
    async (_event, request: CharacterGetRequest) => {
      try {
        const db = ctx.getProjectDb();
        if (!ctx.sessionService.getCurrentContext()?.readOnly) backfillCharacterBaseFields(db, request.projectId, request.characterId);
        const service = new CharacterService(db);
        const result = service.getCharacterWithStates(request.projectId, request.characterId);
        return result;
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.CHARACTER_CREATE,
    async (_event, request: CharacterCreateRequest) => {
      try {
        const db = assertWritableActiveProject(ctx, request.projectId);
        const service = new CharacterService(db);
        const result = service.createCharacter({
          projectId: request.projectId,
          collectionId: request.collectionId,
          name: request.name,
          aliases: request.aliases,
          ...(request.projectId === GENERAL_LIBRARY_PROJECT_ID ? {} : { roleLabel: request.roleLabel }),
        });
        try {
          new StoryCastService(db).syncCharacterToBoundWork(
            request.projectId,
            request.collectionId,
            result.character.id,
          );
        } catch {
          /* Best-effort sync for collections bound to a work. */
        }
        return result;
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.CHARACTER_UPDATE,
    async (_event, request: CharacterUpdateRequest) => {
      try {
        const db = assertWritableActiveProject(ctx, request.projectId);
        const service = new CharacterService(db);
        const character = service.updateCharacter(request.projectId, request.characterId, {
          name: request.name,
          aliases: request.aliases,
          roleLabel: request.projectId === GENERAL_LIBRARY_PROJECT_ID ? null : request.roleLabel,
        });
        return { character };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.CHARACTER_RENAME,
    async (_event, request: CharacterRenameRequest) => {
      try {
        const db = assertWritableActiveProject(ctx, request.projectId);
        const service = new CharacterService(db);
        const character = service.renameCharacter(
          request.projectId,
          request.characterId,
          request.newName,
        );
        return { character };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.CHARACTER_MOVE,
    async (_event, request: CharacterMoveRequest) => {
      try {
        const db = assertWritableActiveProject(ctx, request.projectId);
        const service = new CharacterService(db);
        const character = service.moveCharacter(
          request.projectId,
          request.characterId,
          request.targetCollectionId,
        );
        try {
          new StoryCastService(db).syncCharacterToBoundWork(
            request.projectId,
            request.targetCollectionId,
            character.id,
          );
        } catch {
          /* Best-effort sync for collections bound to a work. */
        }
        return { character };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.CHARACTER_ARCHIVE,
    async (_event, request: CharacterArchiveRequest) => {
      try {
        const db = assertWritableActiveProject(ctx, request.projectId);
        const service = new CharacterService(db);
        const character = service.archiveCharacter(request.projectId, request.characterId);
        return { character };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.CHARACTER_RESTORE,
    async (_event, request: CharacterArchiveRequest) => {
      try {
        const db = assertWritableActiveProject(ctx, request.projectId);
        const service = new CharacterService(db);
        const character = service.restoreCharacter(request.projectId, request.characterId);
        return { character };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.CHARACTER_COPY,
    async (_event, request: CharacterCopyRequest) => {
      try {
        const db = assertWritableActiveProject(ctx, request.projectId);
        const service = new CharacterService(db);
        const result = service.copyCharacter(
          request.projectId,
          request.sourceCharacterId,
          request.targetCollectionId,
          request.newName,
        );
        try {
          new StoryCastService(db).syncCharacterToBoundWork(
            request.projectId,
            result.character.collectionId,
            result.character.id,
          );
        } catch {
          /* Best-effort sync for collections bound to a work. */
        }
        return result;
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.CHARACTER_DELETE_GUARD,
    async (_event, request: CharacterDeleteGuardRequest) => {
      try {
        const db = ctx.getProjectDb();
        const service = new CharacterService(db);
        const guardResult = service.checkCharacterDeleteGuard(
          request.projectId,
          request.characterId,
        );
        return guardResult;
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.CHARACTER_DELETE,
    async (_event, request: CharacterDeleteRequest) => {
      try {
        const db = assertWritableActiveProject(ctx, request.projectId);
        const service = new CharacterService(db);
        const actor = request.projectId !== GENERAL_LIBRARY_PROJECT_ID
          ? service.getCharacterWithStates(request.projectId, request.characterId) : null;
        const origin = readCharacterIpOrigin(actor?.states.find(({ id }) => id === actor.character.defaultStateId)?.metadata);
        const deleted = service.deleteCharacter(
          request.projectId,
          request.characterId,
          request.force,
        );
        if (deleted && origin) {
          try {
            const library = new CharacterService(getGeneralLibrary().db);
            const master = library.getCharacter(GENERAL_LIBRARY_PROJECT_ID, origin.generalCharacterId);
            const state = library.getState(GENERAL_LIBRARY_PROJECT_ID, master.defaultStateId);
            library.updateState(GENERAL_LIBRARY_PROJECT_ID, state.id, {
              metadata: removeCharacterIpAppearance(state.metadata, request.projectId, request.characterId),
            });
          } catch { /* The master may have been removed separately. */ }
        }
        return { deleted };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.CHARACTER_SEARCH,
    async (_event, request: CharacterSearchRequest) => {
      try {
        const db = ctx.getProjectDb();
        const service = new CharacterService(db);
        const characters = service.searchCharacters(
          request.projectId,
          request.query,
          request.includeArchived,
          request.limit,
        );
        return { characters };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.CHARACTER_LIST_ARCHIVED,
    async (_event, request: CharacterListRequest) => {
      try {
        const db = ctx.getProjectDb();
        const service = new CharacterService(db);
        const characters = service.listArchivedCharacters(request.projectId);
        return { characters };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.STATE_LIST,
    async (_event, request: CharacterStateListRequest) => {
      try {
        const db = ctx.getProjectDb();
        if (!ctx.sessionService.getCurrentContext()?.readOnly) backfillCharacterBaseFields(db, request.projectId, request.characterId);
        const service = new CharacterService(db);
        const states = service.listStates(request.projectId, request.characterId);
        return { states };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.STATE_GET,
    async (_event, request: CharacterStateGetRequest) => {
      try {
        const db = ctx.getProjectDb();
        const service = new CharacterService(db);
        let state = service.getState(request.projectId, request.stateId);
        if (!ctx.sessionService.getCurrentContext()?.readOnly) {
          backfillCharacterBaseFields(db, request.projectId, state.characterId);
          state = service.getState(request.projectId, request.stateId);
        }
        return { state };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.STATE_CREATE,
    async (_event, request: CharacterStateCreateRequest) => {
      try {
        const db = assertWritableActiveProject(ctx, request.projectId);
        validateCharacterStateWorkScope(db, request.projectId, 'createCharacterState', request);
        if (request.copyFromStateId) {
          validateCharacterStateWorkScope(db, request.projectId, 'copyCharacterState', {
            storyId: request.storyId,
            sourceStateId: request.copyFromStateId,
          });
        }
        const service = new CharacterService(db);
        const state = db.transaction(() => {
          const created = service.createState({
            projectId: request.projectId,
            characterId: request.characterId,
            name: request.name,
            ageLabel: request.ageLabel,
            copyFromStateId: request.copyFromStateId,
          });
          return service.updateState(request.projectId, created.id, {
            profileFields: request.profileFields,
            generalNotesOverride: request.generalNotesOverride,
            metadata: request.metadata,
          });
        })();
        return { state };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.STATE_UPDATE,
    async (_event, request: CharacterStateUpdateRequest) => {
      try {
        const db = assertWritableActiveProject(ctx, request.projectId);
        validateCharacterStateWorkScope(db, request.projectId, 'updateCharacterState', request);
        const service = new CharacterService(db);
        const state = service.updateState(request.projectId, request.stateId, {
          name: request.name,
          ageLabel: request.ageLabel,
          aliasesOverride: request.aliasesOverride,
          birthDateOverride: request.birthDateOverride,
          birthplaceOverride: request.birthplaceOverride,
          coreBiographyOverride: request.coreBiographyOverride,
          corePersonalityOverride: request.corePersonalityOverride,
          baseSpeechStyleOverride: request.baseSpeechStyleOverride,
          baseBehaviorHabitsOverride: request.baseBehaviorHabitsOverride,
          backgroundStoryOverride: request.backgroundStoryOverride,
          generalNotesOverride: request.generalNotesOverride,
          baseRelationshipNotesOverride: request.baseRelationshipNotesOverride,
          baseVoiceReferenceOverride: request.baseVoiceReferenceOverride,
          visualMetadata: request.visualMetadata,
          metadata: request.metadata,
          ...(request.profileFields !== undefined ? { profileFields: request.profileFields } : {}),
          ...(request.actionLinks !== undefined ? { actionLinks: request.actionLinks } : {}),
        });
        return { state };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.STATE_COPY,
    async (_event, request: CharacterStateCopyRequest) => {
      try {
        const db = assertWritableActiveProject(ctx, request.projectId);
        validateCharacterStateWorkScope(db, request.projectId, 'copyCharacterState', request);
        const service = new CharacterService(db);
        const state = service.copyState(request.projectId, request.sourceStateId, request.newName);
        return { state };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.STATE_SET_DEFAULT,
    async (_event, request: CharacterStateSetDefaultRequest) => {
      try {
        const db = assertWritableActiveProject(ctx, request.projectId);
        validateCharacterStateWorkScope(db, request.projectId, 'setDefaultCharacterState', request);
        const service = new CharacterService(db);
        const character = service.setDefaultState(
          request.projectId,
          request.characterId,
          request.stateId,
        );
        return { character };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.STATE_DELETE_GUARD,
    async (_event, request: CharacterStateDeleteGuardRequest) => {
      try {
        const db = ctx.getProjectDb();
        const service = new CharacterService(db);
        const guardResult = service.checkStateDeleteGuard(request.projectId, request.stateId);
        return guardResult;
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.STATE_DELETE,
    async (_event, request: CharacterStateDeleteRequest) => {
      try {
        const db = assertWritableActiveProject(ctx, request.projectId);
        validateCharacterStateWorkScope(db, request.projectId, 'deleteCharacterState', request);
        const service = new CharacterService(db);
        const deleted = service.deleteState(request.projectId, request.stateId);
        return { deleted };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.EFFECTIVE_PROFILE,
    async (_event, request: CharacterEffectiveProfileRequest) => {
      try {
        const db = ctx.getProjectDb();
        if (!ctx.sessionService.getCurrentContext()?.readOnly) backfillCharacterBaseFields(db, request.projectId, request.characterId);
        const service = new CharacterService(db);
        const profile = service.getEffectiveProfile(
          request.projectId,
          request.characterId,
          request.stateId,
        );
        return profile;
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.RESOLVE_PORTRAIT,
    async (_event, request: CharacterResolveAssetRequest) => {
      try {
        const db = ctx.getProjectDb();
        const refService = new AssetReferenceService(db);
        const assetService = new CharacterAssetService(db, refService);
        const service = new CharacterService(db);
        let stateId = request.stateId;
        if (!stateId) {
          const character = service.getCharacter(request.projectId, request.characterId);
          stateId = character.defaultStateId;
        }
        const resolved = assetService.resolvePortrait(request.projectId, stateId);
        return resolved;
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.RESOLVE_FACE_CLOSEUP,
    async (_event, request: CharacterResolveAssetRequest) => {
      try {
        const db = ctx.getProjectDb();
        const refService = new AssetReferenceService(db);
        const assetService = new CharacterAssetService(db, refService);
        const service = new CharacterService(db);
        let stateId = request.stateId;
        if (!stateId) {
          const character = service.getCharacter(request.projectId, request.characterId);
          stateId = character.defaultStateId;
        }
        const resolved = assetService.resolveFaceCloseup(request.projectId, stateId);
        return resolved;
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.RESOLVE_VOICE,
    async (_event, request: CharacterResolveAssetRequest) => {
      try {
        const db = ctx.getProjectDb();
        const refService = new AssetReferenceService(db);
        const assetService = new CharacterAssetService(db, refService);
        const service = new CharacterService(db);
        let stateId = request.stateId;
        if (!stateId) {
          const character = service.getCharacter(request.projectId, request.characterId);
          stateId = character.defaultStateId;
        }
        const resolved = assetService.resolveVoice(request.projectId, stateId);
        return resolved;
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.TIMELINE_LIST,
    async (_event, request: CharacterTimelineListRequest) => {
      try {
        const db = ctx.getProjectDb();
        const service = new CharacterService(db);
        const events = service.listTimelineEvents(request.projectId, {
          characterId: request.characterId,
          eventType: request.eventType,
          limit: request.limit,
          offset: request.offset,
        });
        return { events };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.TIMELINE_GET,
    async (_event, request: CharacterTimelineGetRequest) => {
      try {
        const db = ctx.getProjectDb();
        const service = new CharacterService(db);
        const event = service.getTimelineEvent(request.projectId, request.eventId);
        const participants = service.getTimelineParticipantRepository().findByEventId(event.id);
        return { event, participants };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.TIMELINE_CREATE,
    async (_event, request: CharacterTimelineCreateRequest) => {
      try {
        const db = assertWritableActiveProject(ctx, request.projectId);
        const service = new CharacterService(db);
        const event = db.transaction(() => {
          if (request.characterId !== undefined) {
            service.getCharacter(request.projectId, request.characterId);
          }
          const created = service.createTimelineEvent({
            projectId: request.projectId,
            eventType: request.eventType,
            title: request.title,
            description: request.description,
            storyTimeLabel: request.storyTimeLabel,
            exactDate: request.exactDate,
            orderIndex: request.orderIndex,
            metadata: request.metadata ? JSON.stringify(request.metadata) : undefined,
          });
          if (request.characterId !== undefined) {
            service.addTimelineParticipant({
              projectId: request.projectId,
              eventId: created.id,
              characterId: request.characterId,
            });
          }
          return created;
        })();
        return { event };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.TIMELINE_UPDATE,
    async (_event, request: CharacterTimelineUpdateRequest) => {
      try {
        const db = assertWritableActiveProject(ctx, request.projectId);
        const service = new CharacterService(db);
        const event = service.updateTimelineEvent(request.projectId, request.eventId, {
          title: request.title,
          description: request.description,
          storyTimeLabel: request.storyTimeLabel,
          exactDate: request.exactDate,
          orderIndex: request.orderIndex,
          metadata: request.metadata ? JSON.stringify(request.metadata) : undefined,
        });
        return { event };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.TIMELINE_DELETE,
    async (_event, request: CharacterTimelineDeleteRequest) => {
      try {
        const db = assertWritableActiveProject(ctx, request.projectId);
        const service = new CharacterService(db);
        const deleted = service.deleteTimelineEvent(request.projectId, request.eventId);
        return { deleted };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.TIMELINE_ADD_PARTICIPANT,
    async (_event, request: CharacterTimelineAddParticipantRequest) => {
      try {
        const db = assertWritableActiveProject(ctx, request.projectId);
        const service = new CharacterService(db);
        const participant = service.addTimelineParticipant({
          projectId: request.projectId,
          eventId: request.eventId,
          characterId: request.characterId,
          resultingStateId: request.resultingStateId,
          participantRole: request.participantRole,
          note: request.note,
        });
        return { participant };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.TIMELINE_REMOVE_PARTICIPANT,
    async (_event, request: CharacterTimelineRemoveParticipantRequest) => {
      try {
        const db = assertWritableActiveProject(ctx, request.projectId);
        const service = new CharacterService(db);
        const removed = service.removeTimelineParticipant(request.projectId, request.participantId);
        return { removed };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.TIMELINE_REORDER,
    async (_event, request: CharacterTimelineReorderRequest) => {
      try {
        const db = assertWritableActiveProject(ctx, request.projectId);
        const service = new CharacterService(db);
        const event = service.reorderTimelineEvent(
          request.projectId,
          request.eventId,
          request.newOrderIndex,
        );
        return { event };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.QUERY_CHARACTER_REFERENCES,
    async (_event, request: CharacterQueryReferencesRequest) => {
      try {
        const db = ctx.getProjectDb();
        const refService = new AssetReferenceService(db);
        const assetService = new CharacterAssetService(db, refService);
        return assetService.listCharacterReferences(request.projectId, request.characterId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.QUERY_STATE_REFERENCES,
    async (_event, request: CharacterStateQueryReferencesRequest) => {
      try {
        const db = ctx.getProjectDb();
        const refService = new AssetReferenceService(db);
        const assetService = new CharacterAssetService(db, refService);
        return assetService.listStateReferences(request.projectId, request.stateId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.AI_PROPOSAL_REQUEST,
    async (_event, request: CharacterAIProposalRequest) => {
      try {
        const service = new CharacterAIProposalService();
        const proposal = service.requestProposal(
          request.projectId,
          request.proposalType,
          request.characterId,
          request.context,
        );
        return { proposal };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.AI_PROPOSAL_APPLY,
    async (_event, request: CharacterAIProposalApplyRequest) => {
      try {
        assertWritableActiveProject(ctx, request.projectId);
        const service = new CharacterAIProposalService();
        const result = service.applyProposal(request.projectId, request.proposalId);
        return result;
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    CHARACTER_CHANNELS.AI_PROPOSAL_REJECT,
    async (_event, request: CharacterAIProposalRejectRequest) => {
      try {
        assertWritableActiveProject(ctx, request.projectId);
        const service = new CharacterAIProposalService();
        const rejected = service.rejectProposal(
          request.projectId,
          request.proposalId,
          request.reason,
        );
        return { rejected };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
}
