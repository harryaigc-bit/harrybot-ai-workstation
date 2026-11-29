/**
 * Stateful in-memory stand-in for the Character Engine Preload methods the 角色库 uses, answering in
 * the shapes the real handlers answer in (wrapped entities, lists nested under their key). It keeps
 * platform independence, name uniqueness, the delete guard and the extended profile like the engine
 * does, so component tests exercise the page's real behaviour. Test support only.
 */
import { vi } from 'vitest';
import type {
  Action,
  Character,
  CharacterActionLink,
  CharacterActionLinkPatch,
  CharacterCollection,
  CharacterPlatform,
  CharacterState,
  CharacterTagMeta,
  CharacterTimelineEvent,
  Expression,
} from '@hairuibo/shared-types';
import { characterTagMetaFromMetadata } from '@hairuibo/shared-types';
import type { WorkDto, WorkEntryDto } from '@hairuibo/ipc-contracts';

const NOW = '2026-10-21T00:00:00.000Z';

export interface FakeBinding {
  id: string;
  characterId: string;
  expressionId: string;
  referenceRole: string;
  isDefault: number;
  syncState: string;
  notes: string | null;
}

export interface FakeReference {
  referenceId: string;
  assetId: string;
  role: string;
  targetId: string;
  targetType?: string;
}

export interface FakeRelation {
  id: string;
  fromCharacterId: string;
  fromName: string;
  toCharacterId: string;
  toName: string;
  label: string;
  tone: 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL';
}

export interface CharactersFakeOptions {
  readonly projectId: string;
  readonly readOnly: boolean;
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- test helper; the mock shape is the inferred type
export function createFakeCharactersApi(options: CharactersFakeOptions) {
  let counter = 0;
  const next = (prefix: string): string => `${prefix}-${(counter += 1)}`;

  const collections: CharacterCollection[] = [];
  const characters: Character[] = [];
  const states = new Map<string, CharacterState>();
  const works: WorkDto[] = [];
  const bindings: FakeBinding[] = [];
  const references: FakeReference[] = [];
  const assets = new Map<string, string>();
  const relations: FakeRelation[] = [];
  const events: (CharacterTimelineEvent & { characterIds: string[] })[] = [];
  const expressions: Expression[] = [];
  const actions: Action[] = [];
  const workEntries: WorkEntryDto[] = [];
  const guardReferences = new Map<string, string[]>();
  let importQueue: { name: string }[] = [];
  let duplicateOn = false;

  const refuse = (message: string): never => {
    throw new Error(message);
  };
  const writable = (): void => {
    if (options.readOnly) refuse('当前项目以只读方式打开，不能修改');
  };
  const platformOf = (collectionId: string): CharacterPlatform =>
    collections.find((item) => item.id === collectionId)?.platform ?? 'MOVIE';

  const seedCollection = (
    name: string,
    platform: CharacterPlatform,
    workTitle?: string,
  ): CharacterCollection => {
    const collection: CharacterCollection = {
      id: next('col'),
      projectId: options.projectId,
      name,
      sortOrder: collections.length,
      platform,
      createdAt: NOW,
      updatedAt: NOW,
    };
    collections.push(collection);
    if (workTitle !== undefined) {
      works.push({
        storyId: next('story'),
        projectId: options.projectId,
        title: workTitle,
        category: platform,
        locked: true,
        collectionId: collection.id,
        inPortfolio: true,
        createdAt: NOW,
        updatedAt: NOW,
      });
    }
    return collection;
  };

  const seedCharacter = (
    collectionId: string,
    name: string,
    roleLabel: string | null = null,
  ): Character => {
    const stateId = next('state');
    const character: Character = {
      id: next('char'),
      projectId: options.projectId,
      collectionId,
      name,
      aliases: null,
      roleLabel,
      defaultStateId: stateId,
      archiveStatus: 'ACTIVE',
      archivedAt: null,
      createdAt: NOW,
      updatedAt: NOW,
    };
    states.set(stateId, blankState(stateId, character.id));
    characters.push(character);
    return character;
  };

  const blankState = (id: string, characterId: string): CharacterState => ({
    id,
    projectId: options.projectId,
    characterId,
    name: '默认',
    ageLabel: null,
    aliasesOverride: null,
    birthDateOverride: null,
    birthplaceOverride: null,
    coreBiographyOverride: null,
    corePersonalityOverride: null,
    baseSpeechStyleOverride: null,
    baseBehaviorHabitsOverride: null,
    backgroundStoryOverride: null,
    generalNotesOverride: null,
    baseRelationshipNotesOverride: null,
    baseVoiceReferenceOverride: null,
    visualMetadata: null,
    metadata: null,
    profileFields: null,
    actionLinks: null,
    createdAt: NOW,
    updatedAt: NOW,
  });

  const api = {
    listCharacterStates: vi.fn(async (request: { characterId: string }) => ({
      states: [...states.values()].filter((s) => s.characterId === request.characterId),
    })),
    listScriptDocuments: vi.fn(async () => ({ records: [], total: 0 })),
    createCharacterState: vi.fn(
      async (request: {
        characterId: string;
        name: string;
        ageLabel?: string;
        profileFields?: Record<string, string | null>;
        generalNotesOverride?: string | null;
        metadata?: string | null;
      }) => {
        writable();
        const character = characters.find((item) => item.id === request.characterId),
          base = character ? states.get(character.defaultStateId) : undefined;
        if (!base) return refuse('角色不存在');
        if (
          [...states.values()].some(
            (s) => s.characterId === request.characterId && s.name === request.name,
          )
        )
          return refuse('形象名称已存在');
        const state = {
          ...base,
          id: next('state'),
          name: request.name,
          ageLabel: request.ageLabel ?? null,
          profileFields: Object.fromEntries(
            Object.entries(request.profileFields ?? {}).filter(
              (pair): pair is [string, string] => typeof pair[1] === 'string',
            ),
          ),
          generalNotesOverride: request.generalNotesOverride ?? null,
          metadata: request.metadata ?? null,
        };
        states.set(state.id, state);
        return { state };
      },
    ),
    listCharacterCollections: vi.fn(async () => ({ collections: [...collections] })),
    createCharacterCollection: vi.fn(
      async (request: { name: string; platform?: CharacterPlatform }) => {
        writable();
        if (collections.some((item) => item.name === request.name)) {
          refuse('已有同名合集（电影台与短剧台共用合集名称），请换一个名称');
        }
        const created = seedCollection(request.name, request.platform ?? 'MOVIE');
        return { collection: created };
      },
    ),
    updateCharacterCollection: vi.fn(async (request: { collectionId: string; name?: string }) => {
      writable();
      const index = collections.findIndex((item) => item.id === request.collectionId);
      const found = collections[index];
      if (!found) return refuse('合集不存在');
      if (
        request.name !== undefined &&
        collections.some((c) => c.name === request.name && c.id !== found.id)
      ) {
        refuse('已有同名合集（电影台与短剧台共用合集名称），请换一个名称');
      }
      const updated = { ...found, name: request.name ?? found.name };
      collections[index] = updated;
      const work = works.find((item) => item.collectionId === found.id);
      if (work) works[works.indexOf(work)] = { ...work, title: updated.name };
      return { collection: updated };
    }),
    deleteCharacterCollection: vi.fn(async (request: { collectionId: string; force?: boolean }) => {
      writable();
      const held = characters.filter((item) => item.collectionId === request.collectionId);
      if (held.length > 0 && request.force !== true) {
        refuse('合集内还有角色，请先处理其中的角色');
      }
      for (const item of held) characters.splice(characters.indexOf(item), 1);
      const index = collections.findIndex((item) => item.id === request.collectionId);
      if (index >= 0) collections.splice(index, 1);
      return { deleted: index >= 0 };
    }),
    listCharactersByProject: vi.fn(async () => ({
      characters: [...characters],
      total: characters.length,
    })),
    listWorks: vi.fn(async () => ({ records: [...works], total: works.length })),
    // 右键 a work: the bound rename (the collection follows) and the bound deletion
    renameWork: vi.fn(async (request: { storyId: string; title: string }) => {
      writable();
      const work = works.find((item) => item.storyId === request.storyId);
      if (!work) return refuse('作品不存在');
      works[works.indexOf(work)] = { ...work, title: request.title };
      const index = collections.findIndex((item) => item.id === work.collectionId);
      if (index >= 0)
        collections[index] = {
          ...(collections[index] as CharacterCollection),
          name: request.title,
        };
      return works[works.indexOf(work)] as WorkDto;
    }),
    checkWorkDelete: vi.fn(async (request: { storyId: string }) => {
      const work = works.find((item) => item.storyId === request.storyId);
      if (!work) return refuse('作品不存在');
      const count = characters.filter((item) => item.collectionId === work.collectionId).length;
      return {
        storyId: work.storyId,
        title: work.title,
        inPortfolio: work.inPortfolio,
        collectionId: work.collectionId,
        acts: 0,
        scenes: 0,
        characters: count,
        libraryEntries: 0,
        content: {},
      };
    }),
    deleteWork: vi.fn(async (request: { storyId: string }) => {
      writable();
      const work = works.find((item) => item.storyId === request.storyId);
      if (!work) return refuse('作品不存在');
      works.splice(works.indexOf(work), 1);
      // the characters of the bound collection go with it
      for (const item of characters.filter((one) => one.collectionId === work.collectionId))
        characters.splice(characters.indexOf(item), 1);
      const index = collections.findIndex((item) => item.id === work.collectionId);
      if (index >= 0) collections.splice(index, 1);
      return { storyId: work.storyId };
    }),
    // The one creation entry: a work with a category is made together with its collection (same name);
    // a taken collection name is refused and nothing is kept, like the engine does.
    createWork: vi.fn(
      async (request: { projectId: string; title: string; category?: CharacterPlatform }) => {
        writable();
        const title = request.title.trim();
        if (collections.some((item) => item.name === title)) {
          refuse('角色库中已有同名合集，请先修改作品名称');
        }
        if (request.category === undefined) {
          const unlocked: WorkDto = {
            storyId: next('story'),
            projectId: options.projectId,
            title,
            category: null,
            locked: false,
            collectionId: null,
            inPortfolio: false,
            createdAt: NOW,
            updatedAt: NOW,
          };
          works.push(unlocked);
          return unlocked;
        }
        seedCollection(title, request.category, title);
        return works[works.length - 1] as WorkDto;
      },
    ),
    // Locking an existing work: the collection is made now, named exactly like the work.
    setWorkCategory: vi.fn(
      async (request: { projectId: string; storyId: string; category: CharacterPlatform }) => {
        writable();
        const index = works.findIndex((item) => item.storyId === request.storyId);
        const found = works[index];
        if (!found) return refuse('作品不存在');
        if (found.collectionId !== null) refuse('作品类别已锁定，不能再修改');
        if (collections.some((item) => item.name === found.title)) {
          refuse('角色库中已有同名合集，请先修改作品名称');
        }
        const collection = seedCollection(found.title, request.category);
        const locked: WorkDto = {
          ...found,
          category: request.category,
          locked: true,
          collectionId: collection.id,
          inPortfolio: true,
        };
        works[index] = locked;
        return locked;
      },
    ),
    createCharacter: vi.fn(
      async (request: { collectionId: string; name: string; roleLabel?: string }) => {
        writable();
        const created = seedCharacter(
          request.collectionId,
          request.name,
          request.roleLabel ?? null,
        );
        return { character: created, defaultState: states.get(created.defaultStateId) };
      },
    ),
    getCharacterWithStates: vi.fn(async (request: { characterId: string }) => {
      const found = characters.find((item) => item.id === request.characterId);
      if (!found) return refuse('角色不存在');
      return {
        character: found,
        states: [...states.values()].filter((item) => item.characterId === found.id),
      };
    }),
    renameCharacter: vi.fn(async (request: { characterId: string; newName: string }) => {
      writable();
      const index = characters.findIndex((item) => item.id === request.characterId);
      const found = characters[index];
      if (!found) return refuse('角色不存在');
      const renamed = { ...found, name: request.newName };
      characters[index] = renamed;
      return { character: renamed };
    }),
    updateCharacter: vi.fn(async (request: { characterId: string; roleLabel?: string | null }) => {
      writable();
      const index = characters.findIndex((item) => item.id === request.characterId);
      const found = characters[index];
      if (!found) return refuse('角色不存在');
      const updated = {
        ...found,
        roleLabel: request.roleLabel === undefined ? found.roleLabel : request.roleLabel,
      };
      characters[index] = updated;
      return { character: updated };
    }),
    copyCharacter: vi.fn(
      async (request: {
        sourceCharacterId: string;
        targetCollectionId?: string;
        newName?: string;
      }) => {
        writable();
        const source = characters.find((item) => item.id === request.sourceCharacterId);
        if (!source) return refuse('角色不存在');
        const target = request.targetCollectionId ?? source.collectionId;
        if (platformOf(target) !== platformOf(source.collectionId)) {
          refuse('电影台与短剧台的角色互相独立，不能在两者之间移动或复制。');
        }
        const copy = seedCharacter(
          target,
          request.newName ?? `${source.name} (副本)`,
          source.roleLabel,
        );
        const sourceState = states.get(source.defaultStateId);
        if (sourceState) {
          states.set(copy.defaultStateId, {
            ...sourceState,
            id: copy.defaultStateId,
            characterId: copy.id,
          });
        }
        return {
          character: copy,
          states: [states.get(copy.defaultStateId)],
          defaultStateId: copy.defaultStateId,
        };
      },
    ),
    checkCharacterDeleteGuard: vi.fn(async (request: { characterId: string }) => {
      const found = guardReferences.get(request.characterId) ?? [];
      return {
        result: {
          canDelete: found.length === 0,
          references: found.map((description, index) => ({
            sourceType: 'SCENE',
            sourceId: `ref-${index}`,
            description,
          })),
        },
      };
    }),
    deleteCharacter: vi.fn(async (request: { characterId: string; force?: boolean }) => {
      writable();
      if ((guardReferences.get(request.characterId)?.length ?? 0) > 0 && request.force !== true) {
        refuse('角色仍被引用，不能删除');
      }
      const index = characters.findIndex((item) => item.id === request.characterId);
      if (index >= 0) characters.splice(index, 1);
      return { deleted: index >= 0 };
    }),
    getCharacterState: vi.fn(async (request: { stateId: string }) => {
      const found = states.get(request.stateId);
      if (!found) return refuse('角色状态不存在');
      return { state: found };
    }),
    updateCharacterState: vi.fn(
      async (
        request: {
          stateId: string;
          profileFields?: Record<string, string | null>;
          actionLinks?: CharacterActionLinkPatch;
        } & Record<string, unknown>,
      ) => {
        writable();
        const found = states.get(request.stateId);
        if (!found) return refuse('角色状态不存在');
        const { stateId, profileFields, actionLinks, projectId: _project, ...columns } = request;
        void stateId;
        void _project;
        let updated: CharacterState = { ...found, ...columns };
        if (profileFields !== undefined) {
          const merged: Record<string, string> = { ...(found.profileFields ?? {}) };
          for (const [key, value] of Object.entries(profileFields)) {
            if (value === null || value === '') delete merged[key];
            else if ([...value].length > 100 && key === 'gender') {
              refuse('角色资料不符合要求：「性别」最多 100 个字符');
            } else merged[key] = value;
          }
          updated = { ...updated, profileFields: Object.keys(merged).length > 0 ? merged : null };
        }
        if (actionLinks !== undefined) {
          let links: CharacterActionLink[] = [...(found.actionLinks ?? [])];
          for (const item of actionLinks.add ?? []) {
            if (links.some((link) => link.actionId === item.actionId)) continue;
            links.push({
              id: next('link'),
              stateId: found.id,
              actionId: item.actionId,
              name: item.name,
              category: item.category ?? null,
              bodyRegion: item.bodyRegion ?? null,
              promptDescription: item.promptDescription ?? null,
              createdAt: NOW,
            });
          }
          links = links.filter((link) => !(actionLinks.remove ?? []).includes(link.id));
          updated = { ...updated, actionLinks: links.length > 0 ? links : null };
        }
        states.set(found.id, updated);
        const ownerIndex = characters.findIndex((item) => item.defaultStateId === found.id);
        if (ownerIndex >= 0) {
          const owner = characters[ownerIndex];
          if (owner) {
            const syncedIdentity = updated.profileFields?.['identity']?.trim() || null;
            const syncedMeta: CharacterTagMeta | null = characterTagMetaFromMetadata(
              updated.metadata,
            );
            const nextOwner: Character = {
              id: owner.id,
              projectId: owner.projectId,
              collectionId: owner.collectionId,
              name: owner.name,
              aliases: owner.aliases,
              roleLabel: owner.roleLabel,
              defaultStateId: owner.defaultStateId,
              archiveStatus: owner.archiveStatus,
              archivedAt: owner.archivedAt,
              createdAt: owner.createdAt,
              updatedAt: owner.updatedAt,
              ...(syncedIdentity ? { identity: syncedIdentity } : {}),
              ...(syncedMeta ? { tagMeta: syncedMeta } : {}),
            };
            characters[ownerIndex] = nextOwner;
          }
        }
        return { state: updated };
      },
    ),
    listCharacterRelations: vi.fn(async (request: { characterId?: string }) => ({
      records: relations.filter(
        (item) =>
          request.characterId === undefined ||
          item.fromCharacterId === request.characterId ||
          item.toCharacterId === request.characterId,
      ),
    })),
    listTimelineEvents: vi.fn(async (request: { characterId?: string }) => {
      const matching = events.filter(
        (item) =>
          request.characterId === undefined || item.characterIds.includes(request.characterId),
      );
      return { events: matching, total: matching.length };
    }),
    createTimelineEvent: vi.fn(
      async (request: {
        projectId: string;
        characterId?: string;
        title: string;
        eventType: string;
        description?: string;
        storyTimeLabel?: string;
        orderIndex?: number;
      }) => {
        writable();
        if (request.characterId && !characters.some((item) => item.id === request.characterId))
          refuse('角色不存在');
        const event = {
          id: next('event'),
          projectId: request.projectId,
          eventType: request.eventType,
          title: request.title,
          description: request.description ?? null,
          storyTimeLabel: request.storyTimeLabel ?? null,
          exactDate: null,
          orderIndex: request.orderIndex ?? 0,
          metadata: null,
          createdAt: NOW,
          updatedAt: NOW,
          characterIds: request.characterId ? [request.characterId] : [],
        };
        events.push(event);
        return { event };
      },
    ),
    updateTimelineEvent: vi.fn(
      async (request: {
        eventId: string;
        title?: string;
        description?: string | null;
        storyTimeLabel?: string | null;
        orderIndex?: number;
      }) => {
        writable();
        const event = events.find((item) => item.id === request.eventId);
        if (!event) return refuse('节点不存在');
        Object.assign(event, request);
        return { event };
      },
    ),
    getTimelineEvent: vi.fn(async (request: { eventId: string }) => {
      const event = events.find((item) => item.id === request.eventId);
      if (!event) return refuse('节点不存在');
      return {
        event,
        participants: event.characterIds.map((characterId) => ({
          id: `participant-${event.id}-${characterId}`,
          characterId,
          eventId: event.id,
        })),
      };
    }),
    removeTimelineParticipant: vi.fn(async (request: { participantId: string }) => {
      writable();
      for (const event of events)
        event.characterIds = event.characterIds.filter(
          (id) => `participant-${event.id}-${id}` !== request.participantId,
        );
      return { removed: true };
    }),
    resolveCharacterPortrait: vi.fn(async (request: { characterId: string; stateId?: string }) => {
      const stateId =
        request.stateId ??
        characters.find((item) => item.id === request.characterId)?.defaultStateId;
      for (const role of ['FACE_CLOSEUP', 'PORTRAIT', 'HALF_BODY', 'FULL_BODY']) {
        const reference = references.find(
          (item) => item.targetId === stateId && item.role === role,
        );
        if (reference) return { ...reference, stateId };
      }
      return null;
    }),
    queryCharacterStateReferences: vi.fn(async (request: { stateId: string }) => {
      const found = references.filter(
        (item) =>
          item.targetId === request.stateId &&
          (!item.targetType || item.targetType === 'CHARACTER_STATE'),
      );
      return { references: found, total: found.length };
    }),
    listAssetReferences: vi.fn(
      async (request: { targetType?: string; targetId?: string }) => {
        const found = references.filter(
          (item) =>
            (!request.targetId || item.targetId === request.targetId) &&
            (!request.targetType || item.targetType === request.targetType),
        );
        return { references: found, total: found.length };
      },
    ),
    getAsset: vi.fn(async (request: { assetId: string }) => {
      const name = assets.get(request.assetId);
      if (name === undefined) return refuse('素材不存在');
      const isAudio = /\.(mp3|wav|m4a|flac|ogg)$/i.test(name);
      const isVideo = /\.mp4$/i.test(name);
      const mimeType = /\.wav$/i.test(name)
        ? 'audio/wav'
        : /\.mp3$/i.test(name)
          ? 'audio/mpeg'
          : isVideo
            ? 'video/mp4'
            : 'image/png';
      return {
        assetId: request.assetId,
        type: isAudio ? 'AUDIO' : isVideo ? 'VIDEO' : 'IMAGE',
        name,
        mimeType,
        lifecycleState: 'ACTIVE',
        deletedAt: null,
        currentVersionId: `version-${request.assetId}`,
      };
    }),
    readAssetVersionBytes: vi.fn(async (request: { assetId: string; assetVersionId: string }) => ({
      assetId: request.assetId,
      assetVersionId: request.assetVersionId,
      mimeType: 'image/png',
      bytes: new Uint8Array([137, 80, 78, 71]),
    })),
    importAsset: vi.fn(async (request: { stagingId?: string }) => {
      const queued = importQueue.shift();
      if (!queued) return { status: 'CANCELLED' };
      if (duplicateOn && request.stagingId === undefined) {
        importQueue.unshift(queued);
        return {
          status: 'DUPLICATE_DECISION_REQUIRED',
          stagingId: 'stage-1',
          originalName: queued.name,
          duplicateInfo: { existingAssetName: '已有的文件.png' },
        };
      }
      const assetId = next('asset');
      assets.set(assetId, queued.name);
      return { status: 'IMPORTED', assetId, name: queued.name };
    }),
    attachAssetReference: vi.fn(
      async (request: {
        assetId: string;
        targetId: string;
        role: string;
        domainType: string;
        targetType: string;
      }) => {
        writable();
        const created: FakeReference = {
          referenceId: next('ref'),
          assetId: request.assetId,
          role: request.role,
          targetId: request.targetId,
          targetType: request.targetType,
        };
        references.push(created);
        return created;
      },
    ),
    detachAssetReference: vi.fn(async (request: { referenceId: string }) => {
      writable();
      const index = references.findIndex((item) => item.referenceId === request.referenceId);
      if (index >= 0) references.splice(index, 1);
      return { referenceId: request.referenceId, detached: index >= 0 };
    }),
    listCharacterExpressions: vi.fn(async (request: { characterId: string }) =>
      bindings
        .filter((item) => item.characterId === request.characterId)
        .map((item) => ({ ...item })),
    ),
    listExpressions: vi.fn(async () => [...expressions]),
    bindCharacterExpression: vi.fn(
      async (request: {
        characterId: string;
        expressionId: string;
        referenceRole: string;
        isDefault?: number;
        notes?: string;
      }) => {
        writable();
        const created: FakeBinding = {
          id: next('bind'),
          characterId: request.characterId,
          expressionId: request.expressionId,
          referenceRole: request.referenceRole,
          isDefault: request.isDefault ?? 0,
          syncState: 'CURRENT',
          notes: request.notes ?? null,
        };
        bindings.push(created);
        return created;
      },
    ),
    updateCharacterExpressionReference: vi.fn(
      async (request: {
        id: string;
        referenceRole?: string;
        isDefault?: number;
        notes?: string | null;
      }) => {
        writable();
        const found = bindings.find((item) => item.id === request.id);
        if (!found) return refuse('表情引用不存在');
        if (request.referenceRole !== undefined) found.referenceRole = request.referenceRole;
        if (request.isDefault !== undefined) found.isDefault = request.isDefault;
        if (request.notes !== undefined) found.notes = request.notes;
        return { ...found };
      },
    ),
    setCharacterDefaultExpression: vi.fn(
      async (request: { characterId: string; referenceId: string }) => {
        writable();
        for (const item of bindings) {
          if (item.characterId === request.characterId) {
            item.isDefault = item.id === request.referenceId ? 1 : 0;
          }
        }
        return { success: true };
      },
    ),
    unbindCharacterExpression: vi.fn(async (request: { referenceId: string }) => {
      writable();
      const index = bindings.findIndex((item) => item.id === request.referenceId);
      if (index >= 0) bindings.splice(index, 1);
    }),
    refreshCharacterExpressionSync: vi.fn(async (request: { referenceId: string }) => {
      const found = bindings.find((item) => item.id === request.referenceId);
      if (found) found.syncState = 'CURRENT';
      return 'CURRENT';
    }),
    listActions: vi.fn(async () => [...actions]),
    listWorkEntries: vi.fn(
      async (request: {
        workId: string;
        libraryKey: string;
        limit?: number;
        offset?: number;
      }) => {
        if (
          request.limit !== undefined &&
          (!Number.isInteger(request.limit) || request.limit < 1 || request.limit > 100)
        ) {
          return refuse('数量参数无效');
        }
        const matched = workEntries.filter(
          (item) => item.workId === request.workId && item.libraryKey === request.libraryKey,
        );
        const limit = request.limit ?? 48;
        const offset = Math.max(0, request.offset ?? 0);
        return {
          entries: matched.slice(offset, offset + limit),
          total: matched.length,
          categories: [],
          uncategorized: matched.length,
        };
      },
    ),
    createWorkEntry: vi.fn(
      async (request: {
        projectId: string;
        workId: string;
        libraryKey: 'ACTION' | 'EXPRESSION' | 'PROP' | 'SOUND' | 'SCENE' | 'COSTUME';
        entry: {
          name: string;
          categoryPath?: readonly string[];
          description?: string | null;
          tags?: readonly string[];
          fields?: Readonly<Record<string, string>>;
        };
      }) => {
        writable();
        const created: WorkEntryDto = {
          id: next('we'),
          projectId: request.projectId,
          workId: request.workId,
          libraryKey: request.libraryKey,
          categoryPath: [...(request.entry.categoryPath ?? [])],
          name: request.entry.name,
          description: request.entry.description ?? null,
          fields: { ...(request.entry.fields ?? {}) },
          tags: [...(request.entry.tags ?? [])],
          createdAt: NOW,
          updatedAt: NOW,
        };
        workEntries.push(created);
        return created;
      },
    ),
  };

  return {
    api,
    collections,
    characters,
    states,
    works,
    bindings,
    references,
    relations,
    events,
    expressions,
    actions,
    workEntries,
    seedCollection,
    seedCharacter,
    /** Characters the delete guard reports as referenced, with the texts it lists. */
    guard: (characterId: string, descriptions: string[]) =>
      guardReferences.set(characterId, descriptions),
    /** Queues the file the next native file dialog "picks". */
    pickFile: (name: string, duplicate = false) => {
      importQueue = [{ name }];
      duplicateOn = duplicate;
    },
    seedAsset: (assetId: string, name: string) => assets.set(assetId, name),
    seedExpression: (id: string, name: string, facs: string | null = null): Expression => {
      const expression = { id, name, facsCompositionJson: facs } as Expression;
      expressions.push(expression);
      return expression;
    },
    seedAction: (id: string, name: string, category: string | null): Action => {
      const action = {
        id,
        name,
        category,
        bodyRegion: null,
        promptDescription: null,
      } as Action;
      actions.push(action);
      return action;
    },
  };
}

export type CharactersFake = ReturnType<typeof createFakeCharactersApi>;
