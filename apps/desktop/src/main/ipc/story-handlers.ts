/**
 * Story IPC Handlers (M06)
 *
 * M06 Story Engine — registers all hairuibo:story:* IPC handlers.
 * Bridges the Renderer process to Story Engine services.
 *
 * Architecture (follows M05 Character handler pattern):
 * - Each handler gets the project DB from the current session
 * - Services are instantiated per-request with the current DB
 * - Errors are serialized for IPC boundary crossing
 * - Request types have flat fields (NOT nested .input/.filter)
 */

import { legacyIpcMain as ipcMain } from './legacy-ipc-boundary';
import { STORY_CHANNELS, toIpcRejection } from '@hairuibo/ipc-contracts';
import type {
  StoryListRequest,
  StoryGetRequest,
  StoryCreateRequest,
  StoryUpdateRequest,
  StoryDeleteRequest,
  StoryDeleteGuardRequest,
  StoryActListRequest,
  StoryActGetRequest,
  StoryActCreateRequest,
  StoryActUpdateRequest,
  StoryActDeleteRequest,
  StoryActImpactRequest,
  StorySequenceListRequest,
  StorySequenceGetRequest,
  StorySequenceCreateRequest,
  StorySequenceUpdateRequest,
  StorySequenceDeleteRequest,
  StorySceneListRequest,
  StorySceneGetRequest,
  StorySceneCreateRequest,
  StorySceneUpdateRequest,
  StorySceneDeleteRequest,
  StoryBeatListRequest,
  StoryBeatGetRequest,
  StoryBeatCreateRequest,
  StoryBeatUpdateRequest,
  StoryBeatDeleteRequest,
  StorySceneCharacterListRequest,
  StorySceneCharacterAddRequest,
  StorySceneCharacterUpdateRequest,
  StorySceneCharacterRemoveRequest,
  StorySceneAssetListRequest,
  StorySceneAssetBindRequest,
  StorySceneAssetUnbindRequest,
} from '@hairuibo/ipc-contracts';
import { StoryService, SceneService, StoryProfileService } from '@hairuibo/story-engine';
import { CharacterService } from '@hairuibo/character-core';
import { AssetReferenceService } from '@hairuibo/asset-core';
import { ProjectSessionService } from '@hairuibo/project-core';
import { getSharedProjectSession } from './project-session-access';
import {
  assertWorkNotInPortfolio,
  deleteActKeepingHistory,
  readActImpact,
  syncPortfolioStructure,
} from './story-act-impact';

// ---- Context ----

/**
 * Holds DB access for Story IPC handlers via the single shared main-process
 * ProjectSessionService (project-session-access.ts), so story handlers see the
 * project the user opened — no private ProjectSessionService duplicate.
 */
class StoryIpcContext {
  get sessionService(): ProjectSessionService {
    return getSharedProjectSession();
  }

  /** Get the current project database */
  getProjectDb(): ReturnType<ProjectSessionService['getDb']> {
    return this.sessionService.getDb();
  }
}

const ctx = new StoryIpcContext();

// ---- Registration ----

export function registerStoryHandlers(): void {
  // ========================================================================
  // Story CRUD
  // ========================================================================

  ipcMain.handle(STORY_CHANNELS.STORY_LIST, async (_event, request: StoryListRequest) => {
    try {
      const db = ctx.getProjectDb();
      const service = new StoryService(db);
      const result = service.listStories(request.projectId, {
        genre: request.genre,
        tone: request.tone,
      });
      return result;
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(STORY_CHANNELS.STORY_GET, async (_event, request: StoryGetRequest) => {
    try {
      const db = ctx.getProjectDb();
      const service = new StoryService(db);
      const story = service.getStory(request.storyId, request.projectId);
      return { story };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(STORY_CHANNELS.STORY_CREATE, async (_event, request: StoryCreateRequest) => {
    try {
      const db = ctx.getProjectDb();
      const service = new StoryService(db);
      const story = service.createStory({
        projectId: request.projectId,
        title: request.title,
        logline: request.logline,
        synopsis: request.synopsis,
        genre: request.genre,
        tone: request.tone,
        sortOrder: request.sortOrder,
        metadata: request.metadata,
      });
      return { story };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(STORY_CHANNELS.STORY_UPDATE, async (_event, request: StoryUpdateRequest) => {
    try {
      const db = ctx.getProjectDb();
      const service = new StoryService(db);
      const story = service.updateStory(request.storyId, request.projectId, {
        title: request.title,
        logline: request.logline,
        synopsis: request.synopsis,
        genre: request.genre,
        tone: request.tone,
        sortOrder: request.sortOrder,
        metadata: request.metadata,
      });
      return { story };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(STORY_CHANNELS.STORY_DELETE, async (_event, request: StoryDeleteRequest) => {
    try {
      const db = ctx.getProjectDb();
      const service = new StoryService(db);
      assertWorkNotInPortfolio(db, request.projectId, request.storyId);
      service.deleteStory(request.storyId, request.projectId);
      return { success: true };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(
    STORY_CHANNELS.STORY_DELETE_GUARD,
    async (_event, request: StoryDeleteGuardRequest) => {
      try {
        const db = ctx.getProjectDb();
        const service = new StoryService(db);
        return service.storyDeleteGuard(request.storyId, request.projectId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ========================================================================
  // Act CRUD
  // ========================================================================

  ipcMain.handle(STORY_CHANNELS.ACT_LIST, async (_event, request: StoryActListRequest) => {
    try {
      const db = ctx.getProjectDb();
      const service = new StoryService(db);
      return service.listActs(request.storyId);
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(STORY_CHANNELS.ACT_GET, async (_event, request: StoryActGetRequest) => {
    try {
      const db = ctx.getProjectDb();
      const service = new StoryService(db);
      const act = service.getAct(request.actId, request.projectId);
      return { act };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(STORY_CHANNELS.ACT_CREATE, async (_event, request: StoryActCreateRequest) => {
    try {
      const db = ctx.getProjectDb();
      const service = new StoryService(db);
      const act = service.createAct({
        projectId: request.projectId,
        storyId: request.storyId,
        title: request.title,
        summary: request.summary,
        sortOrder: request.sortOrder,
        metadata: request.metadata,
      });
      // one work-owned hierarchy: the 作品集 shows the new unit at once
      syncPortfolioStructure(db, request.projectId);
      return { act };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(STORY_CHANNELS.ACT_UPDATE, async (_event, request: StoryActUpdateRequest) => {
    try {
      const db = ctx.getProjectDb();
      const service = new StoryService(db);
      const act = service.updateAct(request.actId, request.projectId, {
        title: request.title,
        summary: request.summary,
        sortOrder: request.sortOrder,
        metadata: request.metadata,
      });
      if (request.sortOrder !== undefined) syncPortfolioStructure(db, request.projectId);
      return { act };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(STORY_CHANNELS.ACT_IMPACT, async (_event, request: StoryActImpactRequest) => {
    try {
      return readActImpact(ctx.getProjectDb(), request.projectId, request.actId);
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(STORY_CHANNELS.ACT_DELETE, async (_event, request: StoryActDeleteRequest) => {
    try {
      // content of other libraries hangs on the unit's scenes: nothing is removed before the user confirmed
      // it, and 作品集 production history is detached (archived), never discarded
      deleteActKeepingHistory(
        ctx.getProjectDb(),
        request.projectId,
        request.actId,
        request.acknowledgeImpact,
      );
      return { success: true };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  // ========================================================================
  // Sequence CRUD
  // ========================================================================

  ipcMain.handle(
    STORY_CHANNELS.SEQUENCE_LIST,
    async (_event, request: StorySequenceListRequest) => {
      try {
        const db = ctx.getProjectDb();
        const service = new StoryService(db);
        return service.listSequences(request.actId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(STORY_CHANNELS.SEQUENCE_GET, async (_event, request: StorySequenceGetRequest) => {
    try {
      const db = ctx.getProjectDb();
      const service = new StoryService(db);
      const sequence = service.getSequence(request.sequenceId, request.projectId);
      return { sequence };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(
    STORY_CHANNELS.SEQUENCE_CREATE,
    async (_event, request: StorySequenceCreateRequest) => {
      try {
        const db = ctx.getProjectDb();
        const service = new StoryService(db);
        const sequence = service.createSequence({
          projectId: request.projectId,
          actId: request.actId,
          title: request.title,
          summary: request.summary,
          sortOrder: request.sortOrder,
          metadata: request.metadata,
        });
        return { sequence };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    STORY_CHANNELS.SEQUENCE_UPDATE,
    async (_event, request: StorySequenceUpdateRequest) => {
      try {
        const db = ctx.getProjectDb();
        const service = new StoryService(db);
        const sequence = service.updateSequence(request.sequenceId, request.projectId, {
          title: request.title,
          summary: request.summary,
          sortOrder: request.sortOrder,
          metadata: request.metadata,
        });
        return { sequence };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    STORY_CHANNELS.SEQUENCE_DELETE,
    async (_event, request: StorySequenceDeleteRequest) => {
      try {
        const db = ctx.getProjectDb();
        const service = new StoryService(db);
        service.deleteSequence(request.sequenceId, request.projectId);
        return { success: true };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ========================================================================
  // Scene CRUD (via SceneService)
  // ========================================================================

  ipcMain.handle(STORY_CHANNELS.SCENE_LIST, async (_event, request: StorySceneListRequest) => {
    try {
      const db = ctx.getProjectDb();
      const sceneService = new SceneService(db);
      return sceneService.listScenes(request.sequenceId);
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(STORY_CHANNELS.SCENE_GET, async (_event, request: StorySceneGetRequest) => {
    try {
      const db = ctx.getProjectDb();
      const sceneService = new SceneService(db);
      const scene = sceneService.getScene(request.sceneId, request.projectId);
      return { scene };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(STORY_CHANNELS.SCENE_CREATE, async (_event, request: StorySceneCreateRequest) => {
    try {
      const db = ctx.getProjectDb();
      const storyService = new StoryService(db);
      const sceneService = new SceneService(db);
      // Validate parent sequence exists via StoryService
      void storyService.getSequence(request.sequenceId, request.projectId);
      const created = sceneService.createScene({
        projectId: request.projectId,
        sequenceId: request.sequenceId,
        title: request.title,
        location: request.location,
        timeOfDay: request.timeOfDay,
        summary: request.summary,
        sortOrder: request.sortOrder,
        metadata: request.metadata,
      });
      if (request.purpose !== undefined) {
        new StoryProfileService(db).setScenePurpose(request.projectId, created.id, request.purpose);
      }
      const scene =
        request.purpose !== undefined
          ? sceneService.getScene(created.id, request.projectId)
          : created;
      return { scene };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(STORY_CHANNELS.SCENE_UPDATE, async (_event, request: StorySceneUpdateRequest) => {
    try {
      const db = ctx.getProjectDb();
      const sceneService = new SceneService(db);
      const updated = sceneService.updateScene(request.sceneId, request.projectId, {
        title: request.title,
        location: request.location,
        timeOfDay: request.timeOfDay,
        summary: request.summary,
        sortOrder: request.sortOrder,
        metadata: request.metadata,
      });
      if (request.purpose !== undefined) {
        new StoryProfileService(db).setScenePurpose(
          request.projectId,
          request.sceneId,
          request.purpose,
        );
      }
      const scene =
        request.purpose !== undefined
          ? sceneService.getScene(request.sceneId, request.projectId)
          : updated;
      return { scene };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(STORY_CHANNELS.SCENE_DELETE, async (_event, request: StorySceneDeleteRequest) => {
    try {
      const db = ctx.getProjectDb();
      const sceneService = new SceneService(db);
      sceneService.deleteScene(request.sceneId, request.projectId);
      return { success: true };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  // ========================================================================
  // Beat CRUD (via SceneService)
  // ========================================================================

  ipcMain.handle(STORY_CHANNELS.BEAT_LIST, async (_event, request: StoryBeatListRequest) => {
    try {
      const db = ctx.getProjectDb();
      const sceneService = new SceneService(db);
      return sceneService.listBeats(request.sceneId);
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(STORY_CHANNELS.BEAT_GET, async (_event, request: StoryBeatGetRequest) => {
    try {
      const db = ctx.getProjectDb();
      const sceneService = new SceneService(db);
      const beat = sceneService.getBeat(request.beatId, request.projectId);
      return { beat };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(STORY_CHANNELS.BEAT_CREATE, async (_event, request: StoryBeatCreateRequest) => {
    try {
      const db = ctx.getProjectDb();
      const sceneService = new SceneService(db);
      // Validate parent scene exists
      void sceneService.getScene(request.sceneId, request.projectId);
      const beat = sceneService.createBeat({
        projectId: request.projectId,
        sceneId: request.sceneId,
        beatType: request.beatType,
        content: request.content,
        sortOrder: request.sortOrder,
        metadata: request.metadata,
      });
      return { beat };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(STORY_CHANNELS.BEAT_UPDATE, async (_event, request: StoryBeatUpdateRequest) => {
    try {
      const db = ctx.getProjectDb();
      const sceneService = new SceneService(db);
      const beat = sceneService.updateBeat(request.beatId, request.projectId, {
        beatType: request.beatType,
        content: request.content,
        sortOrder: request.sortOrder,
        metadata: request.metadata,
      });
      return { beat };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(STORY_CHANNELS.BEAT_DELETE, async (_event, request: StoryBeatDeleteRequest) => {
    try {
      const db = ctx.getProjectDb();
      const sceneService = new SceneService(db);
      sceneService.deleteBeat(request.beatId, request.projectId);
      return { success: true };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  // ========================================================================
  // Scene Character Reference (via SceneService)
  // ========================================================================

  ipcMain.handle(
    STORY_CHANNELS.SCENE_CHARACTER_LIST,
    async (_event, request: StorySceneCharacterListRequest) => {
      try {
        const db = ctx.getProjectDb();
        const sceneService = new SceneService(db);
        return sceneService.listSceneCharacterReferences({
          projectId: request.projectId,
          sceneId: request.sceneId,
          characterId: request.characterId,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    STORY_CHANNELS.SCENE_CHARACTER_ADD,
    async (_event, request: StorySceneCharacterAddRequest) => {
      try {
        const db = ctx.getProjectDb();
        const sceneService = new SceneService(db);
        const characterService = new CharacterService(db);
        const ref = sceneService.addCharacterToScene(
          {
            projectId: request.projectId,
            sceneId: request.sceneId,
            characterId: request.characterId,
            role: request.role,
            note: request.note,
          },
          characterService,
        );
        return { ref };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    STORY_CHANNELS.SCENE_CHARACTER_UPDATE,
    async (_event, request: StorySceneCharacterUpdateRequest) => {
      try {
        const db = ctx.getProjectDb();
        const sceneService = new SceneService(db);
        const ref = sceneService.updateSceneCharacterReference(request.refId, request.projectId, {
          role: request.role,
          note: request.note,
        });
        return { ref };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    STORY_CHANNELS.SCENE_CHARACTER_REMOVE,
    async (_event, request: StorySceneCharacterRemoveRequest) => {
      try {
        const db = ctx.getProjectDb();
        const sceneService = new SceneService(db);
        sceneService.removeCharacterFromScene(request.refId, request.projectId);
        return { success: true };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ========================================================================
  // Scene Asset Reference (via SceneService)
  // ========================================================================

  ipcMain.handle(
    STORY_CHANNELS.SCENE_ASSET_LIST,
    async (_event, request: StorySceneAssetListRequest) => {
      try {
        const db = ctx.getProjectDb();
        const sceneService = new SceneService(db);
        const assetRefService = new AssetReferenceService(db);
        return sceneService.listSceneAssets(request.projectId, request.sceneId, assetRefService);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    STORY_CHANNELS.SCENE_ASSET_BIND,
    async (_event, request: StorySceneAssetBindRequest) => {
      try {
        const db = ctx.getProjectDb();
        const sceneService = new SceneService(db);
        const assetRefService = new AssetReferenceService(db);
        const parsedContext: unknown = request.context ? JSON.parse(request.context) : undefined;
        const context: Record<string, unknown> | undefined =
          parsedContext && typeof parsedContext === 'object' && !Array.isArray(parsedContext)
            ? (parsedContext as Record<string, unknown>)
            : undefined;
        const ref = sceneService.bindAssetToScene(
          request.projectId,
          request.sceneId,
          request.assetId,
          request.role,
          assetRefService,
          context,
        );
        return { ref };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    STORY_CHANNELS.SCENE_ASSET_UNBIND,
    async (_event, request: StorySceneAssetUnbindRequest) => {
      try {
        const db = ctx.getProjectDb();
        const sceneService = new SceneService(db);
        const assetRefService = new AssetReferenceService(db);
        sceneService.unbindAssetFromScene(request.projectId, request.referenceId, assetRefService);
        return { success: true };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
}
