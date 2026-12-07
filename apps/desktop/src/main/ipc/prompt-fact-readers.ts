import type { DatabaseClient } from '@hairuibo/database';
import { ProjectRepository } from '@hairuibo/project-core';
import {
  StoryService,
  SceneService,
  StorySceneServiceLookupAdapter,
  SceneCharacterReferenceRepository,
} from '@hairuibo/story-engine';
import { ScriptService } from '@hairuibo/screenplay-engine';
import { CharacterService, CharacterAssetService } from '@hairuibo/character-core';
import { AssetService, AssetVersionRepository, AssetReferenceService } from '@hairuibo/asset-core';
import {
  LocationService,
  LocationRepository,
  SceneEnvironmentStateRepository,
  SceneEnvironmentStateService,
  SpatialAnchorRepository,
  SpatialAnchorService,
  BlockingPresetRepository,
  BlockingPresetService,
  PlaceService,
  RouteService,
  SceneDpLockRepository,
} from '@hairuibo/database';
import { PortfolioProductionRepository } from '@hairuibo/portfolio-production';
import {
  DatabaseEntryService,
  ExpressionRepository,
  ExpressionResolverService,
  ActionSequenceService,
  ActionInteractionService,
  DialogueCaseService,
  CharacterExpressionReferenceRepository,
} from '@hairuibo/database-entry-core';
import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import { readCharacterVoiceIdentity } from '../voice-engine/types';
import type { M08PromptFactReaders } from '@hairuibo/prompt-engine';
import { createPromptPortableReaders } from './prompt-portable-readers';

/** Real scoped M08 public getters; no Renderer-provided facts or parallel data store. */
export function createPromptFactReaders(
  db: ReturnType<DatabaseClient['getDb']>,
  globalDb: ReturnType<DatabaseClient['getDb']>,
): M08PromptFactReaders {
  const project = new ProjectRepository(db),
    story = new StoryService(db),
    scene = new SceneService(db);
  const screenplay = new ScriptService(db),
    character = new CharacterService(db);
  const assets = new AssetService(db),
    versions = new AssetVersionRepository(db);
  const location = new LocationService(db),
    locationRepo = new LocationRepository(db);
  const environment = new SceneEnvironmentStateService({
    sceneLookup: new StorySceneServiceLookupAdapter(scene),
    locationRepo,
    repo: new SceneEnvironmentStateRepository(db),
  });
  const anchors = new SpatialAnchorService({ locationRepo, repo: new SpatialAnchorRepository(db) });
  const blocking = new BlockingPresetService({
    locationRepo,
    repo: new BlockingPresetRepository(db),
  });
  const places = new PlaceService(db),
    routes = new RouteService(db);
  const dpLocks = new SceneDpLockRepository(db);
  const portfolioRepo = new PortfolioProductionRepository(db);
  const entries = new DatabaseEntryService(globalDb),
    expressions = new ExpressionRepository(globalDb);
  const resolver = new ExpressionResolverService(globalDb),
    actions = new ActionSequenceService(globalDb),
    dialogue = new DialogueCaseService(globalDb);
  const missing = (): never => {
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_MISSING_SOURCE,
      'Selected canonical source is unavailable.',
    );
  };
  let owner: string | null = null;
  const portable = createPromptPortableReaders(db, () => owner ?? missing());
  actions.setInteractionService(new ActionInteractionService(globalDb));
  return {
    project: (id) => {
      owner = id;
      return project.findById(id);
    },
    librarySource: portable.source,
    characterStates: (owner, id) => character.listStates(owner, id),
    characterTimelineEvents: (owner, id) =>
      character.listTimelineEvents(owner, { characterId: id, limit: 100 }),
    characterReferences: (owner, id, stateId) => {
      const profile = character.getEffectiveProfile(owner, id, stateId);
      const links = new CharacterAssetService(db, new AssetReferenceService(db));
      const refs = links.listStateReferences(owner, profile.stateId).references;
      const sheet = refs.find((item) => item.role === 'TURNAROUND');
      const chosen = sheet
        ? [sheet]
        : refs.filter((item) =>
            [
              'FACE_CLOSEUP',
              'PORTRAIT',
              'SIDE_VIEW',
              'BACK_VIEW',
              'FULL_BODY',
              'OUTFIT_DETAIL',
            ].includes(item.role),
          );
      const result = chosen.map((item) => ({
        assetId: item.assetId,
        purpose: 'appearance' as const,
      }));
      if (!sheet && stateId !== character.getCharacter(owner, id).defaultStateId) {
        const face = links
          .listStateReferences(owner, character.getCharacter(owner, id).defaultStateId)
          .references.find((item) => item.role === 'FACE_CLOSEUP');
        if (face) return [...result, { assetId: face.assetId, purpose: 'identity' as const }];
      }
      return result;
    },
    characterCandidates: (owner) =>
      character
        .listCharacters(owner)
        .filter((item) => item.archiveStatus === 'ACTIVE')
        .map((item) => ({ id: item.id, name: item.name, aliases: item.aliases })),
    characterLookSummary: (owner, id, stateId) => {
      try {
        const targetState = character.getState(owner, stateId);
        const profile = character.getEffectiveProfile(owner, id, stateId);
        const pf = profile.profileFields ?? {};
        const summary = [
          pf['face'],
          pf['hairStyle'],
          pf['topWear'],
          pf['bottomWear'],
          pf['accessories'],
          pf['props'],
          profile.appearanceNotes,
        ]
          .filter((item): item is string => typeof item === 'string' && item.trim() !== '')
          .join('；');
        return { stateName: targetState.name, summary };
      } catch {
        return null;
      }
    },
    characterExpressions: (_owner, id) => {
      const refs = new CharacterExpressionReferenceRepository(globalDb).findByCharacterId(id);
      return refs.flatMap((ref) => {
        const expr = expressions.findById(ref.expressionId);
        if (!expr) return [];
        return [
          {
            id: expr.id,
            name: expr.name,
            promptDescription: expr.promptDescription ?? expr.description,
            isDefault: ref.isDefault === 1,
          },
        ];
      });
    },
    characterVoiceSeed: (owner, id, stateId) => {
      try {
        const charRecord = character.getCharacter(owner, id);
        const candidateStateIds = [...new Set([stateId, charRecord.defaultStateId].filter(Boolean))] as string[];
        for (const stId of candidateStateIds) {
          const st = character.getState(owner, stId);
          const locked = readCharacterVoiceIdentity(st.metadata);
          if (locked?.seedAudioAssetId) {
            return {
              assetId: locked.seedAudioAssetId,
              provider: locked.provider,
              ...(locked.speakerLabel ? { speakerLabel: locked.speakerLabel } : {}),
            };
          }
        }
        const links = new CharacterAssetService(db, new AssetReferenceService(db));
        for (const stId of candidateStateIds) {
          const voiceRef = links
            .listStateReferences(owner, stId)
            .references.find((item) => item.role === 'VOICE_SAMPLE');
          if (voiceRef) {
            return { assetId: voiceRef.assetId, provider: 'uploaded_seed' };
          }
        }
        return null;
      } catch {
        return null;
      }
    },
    sceneCharacterIds: (owner, sceneId) =>
      new SceneCharacterReferenceRepository(db)
        .findByFilter({ projectId: owner, sceneId })
        .records.map((item) => item.characterId),
    story: (id, owner) => story.getStory(id, owner),
    scene: (id, owner) => scene.getScene(id, owner),
    script: (id, owner) => screenplay.getDocumentFull(id, owner),
    character: (owner, id, stateId) => {
      const selected = character.getCharacterWithStates(owner, id);
      const chosenId = stateId ?? selected.character.defaultStateId;
      if (!chosenId) return missing();
      return {
        character: selected.character,
        state: character.getState(owner, chosenId),
        effective: character.getEffectiveProfile(owner, id, chosenId),
      };
    },
    location: (id, owner) => location.getLocation(id, owner),
    environment: (id, owner) => environment.getStateForScene(id, owner),
    sceneDpLock: (sceneId, ownerId) => dpLocks.findBySceneId(ownerId, sceneId),
    portfolioSetup: (ownerId, shotId) => {
      const shot = portfolioRepo
        .load(ownerId)
        ?.state.shots.find((item) => item.shotId === shotId && item.state === 'ACTIVE');
      if (!shot) return null;
      return {
        shotId: shot.shotId,
        segmentId: shot.segmentId,
        label: shot.label,
        ...(shot.coverageRole !== undefined ? { coverageRole: shot.coverageRole } : {}),
        ...(shot.cameraSlot !== undefined ? { cameraSlot: shot.cameraSlot } : {}),
        ...(shot.blockingCameraSetupId !== undefined
          ? { blockingCameraSetupId: shot.blockingCameraSetupId }
          : {}),
        ...(shot.lensMm !== undefined ? { lensMm: shot.lensMm } : {}),
        ...(shot.axisSide !== undefined ? { axisSide: shot.axisSide } : {}),
        ...(shot.targetCharacterIds !== undefined
          ? { targetCharacterIds: shot.targetCharacterIds }
          : {}),
        ...(shot.coverageStartOffsetSec !== undefined
          ? { coverageStartOffsetSec: shot.coverageStartOffsetSec }
          : {}),
        ...(shot.coverageDurationSec !== undefined
          ? { coverageDurationSec: shot.coverageDurationSec }
          : {}),
        ...(shot.notes ? { notes: shot.notes } : {}),
      };
    },
    anchor: (id, owner) => anchors.getAnchor(id, owner),
    blocking: (id, owner) => blocking.getBlockingPresetDetail(id, owner),
    place: (id, owner) => places.getPlace(id, owner),
    route: (id, owner) => routes.getRoute(id, owner),
    asset: (owner, id) => {
      const asset = assets.get(owner, id);
      return {
        asset,
        version: asset.currentVersionId ? versions.findById(asset.currentVersionId) : null,
      };
    },
    expression: (id) => {
      const snapshot = portable.expression(id);
      if (snapshot) return snapshot;
      const expression = expressions.findById(id);
      if (!expression || !expression.entryId) return missing();
      return {
        expression,
        entry: entries.getEntry(expression.entryId),
        performance: resolver.resolve(id),
      };
    },
    action: (id) => portable.action(id) ?? actions.getTimeline(id),
    dialogue: (id) => portable.dialogue(id) ?? dialogue.getTimeline(id),
    idiom: (id) => portable.entry(id) ?? entries.getEntry(id),
  };
}
