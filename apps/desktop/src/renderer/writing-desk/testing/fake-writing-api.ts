/**
 * Stateful stand-in for the Writing Desk Preload methods used so far (work, story, story profile,
 * device workspace state), with the contract shapes and the main-process rules the UI relies on
 * (read-only projects refuse writes; the category locks once; titles are 1-200 characters).
 * Test support only.
 */
import { vi } from 'vitest';
import { createScriptFake } from './fake-script-api';
import { createWritingExtras } from './fake-writing-extras';
import type {
  StoryProfileDto,
  WorkCategoryDto,
  WorkDto,
  WritingWorkspaceStateDto,
} from '@hairuibo/ipc-contracts';

export function rejection(code: string, message: string): Error {
  return new Error(JSON.stringify({ code, message }));
}

const NOW = '2026-10-20T00:00:00.000Z';

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? { ...value } : {};

/** Patch semantics of the device workspace state: a key that is not sent keeps its value, null removes it, `subView` / `scroll` merge key by key. */
function mergeWorkspace(
  current: WritingWorkspaceStateDto,
  patch: Record<string, unknown>,
): WritingWorkspaceStateDto {
  const merged = asRecord(current);
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete merged[key];
    else if (key === 'subView' || key === 'scroll') {
      const nested = asRecord(merged[key]);
      for (const [name, item] of Object.entries(asRecord(value))) {
        if (item === null) delete nested[name];
        else nested[name] = item;
      }
      merged[key] = nested;
    } else merged[key] = value;
  }
  return merged;
}

export interface FakeAct {
  id: string;
  storyId: string;
  title: string | null;
  summary: string | null;
  sortOrder: number;
  metadata: string | null;
}
export interface FakeSequence {
  id: string;
  actId: string;
  title: string | null;
  sortOrder: number;
}
export interface FakeScene {
  id: string;
  sequenceId: string;
  title: string | null;
  location: string | null;
  timeOfDay: string | null;
  summary: string | null;
  sortOrder: number;
}
export interface FakeBeat {
  id: string;
  sceneId: string;
  beatType: string;
  content: string | null;
  sortOrder: number;
}

export interface FakeStory {
  title: string;
  logline: string | null;
  synopsis: string | null;
  genre: string | null;
  tone: string | null;
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- test helper; the mock shape is the inferred type
export function createFakeWritingApi(options: { projectId: string; readOnly?: boolean }) {
  const readOnly = options.readOnly === true;
  const works: WorkDto[] = [];
  const stories = new Map<string, FakeStory>();
  const profiles = new Map<string, StoryProfileDto>();
  const workspace = new Map<string, WritingWorkspaceStateDto>();
  const collections = new Set<string>();
  let sequence = 0;
  const acts: FakeAct[] = [];
  const impactOverrides = new Map<string, Record<string, unknown>>();
  const sequences: FakeSequence[] = [];
  const scenes: FakeScene[] = [];
  const beats: FakeBeat[] = [];
  const beatTitles = new Map<string, string | null>();
  const purposes = new Map<string, string | null>();
  const sceneRefs: { id: string; sceneId: string; characterId: string }[] = [];
  const characters: {
    id: string;
    name: string;
    roleLabel?: string | null;
    /** Defaults to the collection bound to the first work (a character of that work's platform). */
    collectionId?: string;
  }[] = [];
  /** Collections that belong to no work (for example the other platform's), by id. */
  const extraCollections: { id: string; name: string; platform: 'MOVIE' | 'SHORT_DRAMA' }[] = [];
  /** sceneId -> script blocks bound to it (type, text) for the navigator. */
  const scriptBlocks = new Map<string, { type: string; text: string }[]>();
  const nextId = (prefix: string): string => `${prefix}-${++sequence}`;
  const ordered = <T extends { sortOrder: number }>(items: T[]): T[] =>
    [...items].sort((a, b) => a.sortOrder - b.sortOrder);

  const guardWrite = (): void => {
    if (readOnly) throw rejection('PROJECT_PATH_NOT_WRITABLE', '当前项目以只读方式打开，不能修改');
  };
  const find = (storyId: string): WorkDto => {
    const work = works.find((item) => item.storyId === storyId);
    if (!work) throw rejection('STORY_NOT_FOUND', '作品不存在');
    return work;
  };
  const replace = (next: WorkDto): WorkDto => {
    works[works.findIndex((item) => item.storyId === next.storyId)] = next;
    return next;
  };

  function seedWork(
    title: string,
    category: WorkCategoryDto | null = null,
    story: Partial<FakeStory> = {},
  ): WorkDto {
    const storyId = `story-${++sequence}`;
    const work: WorkDto = {
      storyId,
      projectId: options.projectId,
      title,
      category,
      locked: category !== null,
      collectionId: category ? `collection-${storyId}` : null,
      inPortfolio: category !== null,
      createdAt: NOW,
      updatedAt: NOW,
    };
    works.push(work);
    stories.set(storyId, {
      title,
      logline: null,
      synopsis: null,
      genre: null,
      tone: null,
      ...story,
    });
    profiles.set(storyId, {
      storyId,
      theme: null,
      coreConflict: null,
      targetDurationMinutes: null,
      targetEpisodeCount: null,
      targetAudience: null,
      updatedAt: NOW,
    });
    if (category) collections.add(title);
    return work;
  }

  const api = {
    listWorks: vi.fn(async () => ({ records: [...works] })),
    createWork: vi.fn(
      async (request: { projectId: string; title: string; category?: 'MOVIE' | 'SHORT_DRAMA' }) => {
        guardWrite();
        const title = request.title.trim();
        if (!title || title.length > 200)
          throw rejection('WORK_TITLE_INVALID', '作品名称需为 1 至 200 个字符');
        return seedWork(title, request.category ?? null);
      },
    ),
    renameWork: vi.fn(async (request: { storyId: string; title: string }) => {
      guardWrite();
      const work = find(request.storyId);
      const story = stories.get(request.storyId);
      if (story) story.title = request.title;
      return replace({ ...work, title: request.title });
    }),
    // 右键 删除作品: what would go (the bound deletion), and the deletion itself
    checkWorkDelete: vi.fn(async (request: { storyId: string }) => {
      const work = find(request.storyId);
      return {
        storyId: work.storyId,
        title: work.title,
        inPortfolio: work.inPortfolio,
        collectionId: work.collectionId,
        acts: acts.filter((item) => item.storyId === work.storyId).length,
        scenes: 0,
        characters: 0,
        content: {},
        libraryEntries: 0,
        ...(impactOverrides.get(`delete:${work.storyId}`) ?? {}),
      };
    }),
    deleteWork: vi.fn(async (request: { storyId: string; acknowledgeImpact: boolean }) => {
      guardWrite();
      if (request.acknowledgeImpact !== true)
        throw rejection('ACT_IMPACT_UNCONFIRMED', '需要先确认影响');
      const work = find(request.storyId);
      works.splice(works.indexOf(work), 1);
      stories.delete(work.storyId);
      return { storyId: work.storyId };
    }),
    setWorkCategory: vi.fn(async (request: { storyId: string; category: WorkCategoryDto }) => {
      guardWrite();
      const work = find(request.storyId);
      if (work.locked) throw rejection('WORK_CATEGORY_LOCKED', '作品类别已锁定，不能再修改');
      if (collections.has(work.title)) {
        throw rejection('WORK_COLLECTION_NAME_TAKEN', '角色库中已有同名合集，请先修改作品名称');
      }
      collections.add(work.title);
      return replace({
        ...work,
        category: request.category,
        locked: true,
        collectionId: `collection-${work.storyId}`,
        inPortfolio: true,
      });
    }),
    getStory: vi.fn(async (request: { storyId: string }) => {
      const story = stories.get(request.storyId);
      if (!story) throw rejection('STORY_NOT_FOUND', '作品不存在');
      // The sealed handler answers `{ story }` (its declared type says `Story`).
      return {
        story: {
          id: request.storyId,
          projectId: options.projectId,
          sortOrder: 0,
          metadata: null,
          createdAt: NOW,
          updatedAt: NOW,
          ...story,
        },
      };
    }),
    updateStory: vi.fn(async (request: { storyId: string } & Partial<FakeStory>) => {
      guardWrite();
      const story = stories.get(request.storyId);
      if (!story) throw rejection('STORY_NOT_FOUND', '作品不存在');
      for (const column of ['logline', 'synopsis', 'genre', 'tone'] as const) {
        if (column in request) story[column] = request[column] ?? null;
      }
      return { id: request.storyId, ...story };
    }),
    getStoryProfile: vi.fn(async (request: { storyId: string }) => {
      const profile = profiles.get(request.storyId);
      if (!profile) throw rejection('STORY_NOT_FOUND', '作品不存在');
      return profile;
    }),
    setStoryProfile: vi.fn(async (request: { storyId: string } & Partial<StoryProfileDto>) => {
      guardWrite();
      const profile = profiles.get(request.storyId);
      if (!profile) throw rejection('STORY_NOT_FOUND', '作品不存在');
      const next: StoryProfileDto = { ...profile };
      for (const key of [
        'theme',
        'coreConflict',
        'targetDurationMinutes',
        'targetEpisodeCount',
        'targetAudience',
      ] as const) {
        if (key in request) Object.assign(next, { [key]: request[key] ?? null });
      }
      profiles.set(request.storyId, next);
      return next;
    }),
    getWritingWorkspaceState: vi.fn(async (request: { storyId: string }) => ({
      storyId: request.storyId,
      state: workspace.get(request.storyId) ?? {},
      updatedAt: workspace.has(request.storyId) ? NOW : null,
    })),
    setWritingWorkspaceState: vi.fn(
      async (request: { storyId: string; state: Record<string, unknown> }) => {
        // Device-local state is allowed for a read-only project.
        const merged = mergeWorkspace(workspace.get(request.storyId) ?? {}, request.state);
        workspace.set(request.storyId, merged);
        return { storyId: request.storyId, state: merged, updatedAt: NOW };
      },
    ),
  };

  const script = createScriptFake({
    projectId: options.projectId,
    guardWrite,
    nextId,
    sceneExists: (sceneId) => scenes.some((scene) => scene.id === sceneId),
  });
  const total = <T>(items: T[]): { total: number } => ({ total: items.length });
  const stamp = { createdAt: NOW, updatedAt: NOW };
  const outlineApi = {
    listActs: vi.fn(async (request: { storyId: string }) => {
      const list = ordered(acts.filter((act) => act.storyId === request.storyId));
      return { records: list, ...total(list) };
    }),
    createAct: vi.fn(
      async (request: {
        storyId: string;
        title?: string;
        summary?: string;
        sortOrder?: number;
      }) => {
        guardWrite();
        const act: FakeAct = {
          id: nextId('act'),
          storyId: request.storyId,
          title: request.title ?? null,
          summary: request.summary ?? null,
          sortOrder: request.sortOrder ?? acts.length,
          metadata: null,
        };
        acts.push(act);
        return { act };
      },
    ),
    updateAct: vi.fn(async (request: { actId: string } & Partial<FakeAct>) => {
      guardWrite();
      const act = acts.find((item) => item.id === request.actId);
      if (!act) throw rejection('ACT_NOT_FOUND', '幕不存在');
      for (const key of ['title', 'summary', 'sortOrder', 'metadata'] as const) {
        if (key in request) Object.assign(act, { [key]: request[key] });
      }
      return { act };
    }),
    /** Read-only impact of removing a unit; tests set `actImpact` to describe other libraries' content. */
    getActImpact: vi.fn(async (request: { actId: string }) => ({
      actId: request.actId,
      title: acts.find((item) => item.id === request.actId)?.title ?? '',
      sceneCount: 0,
      beatCount: 0,
      castReferenceCount: 0,
      scriptSceneCount: 0,
      scriptBlockCount: 0,
      writingLinkCount: 0,
      portfolio: {
        inPortfolio: false,
        timelineCount: 0,
        segmentCount: 0,
        bindingCount: 0,
        shotCount: 0,
        resultCount: 0,
      },
      needsConfirmation: false,
      ...(impactOverrides.get(request.actId) ?? {}),
    })),
    deleteAct: vi.fn(async (request: { actId: string }) => {
      guardWrite();
      const sequenceIds = sequences
        .filter((item) => item.actId === request.actId)
        .map((item) => item.id);
      for (const scene of scenes.filter((item) => sequenceIds.includes(item.sequenceId))) {
        scenes.splice(scenes.indexOf(scene), 1);
      }
      for (const id of sequenceIds)
        sequences.splice(
          sequences.findIndex((item) => item.id === id),
          1,
        );
      acts.splice(
        acts.findIndex((item) => item.id === request.actId),
        1,
      );
    }),
    listSequences: vi.fn(async (request: { actId: string }) => {
      const list = ordered(sequences.filter((item) => item.actId === request.actId));
      return { records: list, ...total(list) };
    }),
    createSequence: vi.fn(
      async (request: { actId: string; title?: string; sortOrder?: number }) => {
        guardWrite();
        const made: FakeSequence = {
          id: nextId('seq'),
          actId: request.actId,
          title: request.title ?? null,
          sortOrder: request.sortOrder ?? 0,
        };
        sequences.push(made);
        return made;
      },
    ),
    listScenes: vi.fn(async (request: { sequenceId: string }) => {
      const list = ordered(scenes.filter((item) => item.sequenceId === request.sequenceId));
      return { records: list, ...total(list) };
    }),
    createScene: vi.fn(
      async (request: {
        sequenceId: string;
        title?: string;
        location?: string;
        timeOfDay?: string;
        sortOrder?: number;
      }) => {
        guardWrite();
        const made: FakeScene = {
          id: nextId('scene'),
          sequenceId: request.sequenceId,
          title: request.title ?? null,
          location: request.location ?? null,
          timeOfDay: request.timeOfDay ?? null,
          summary: null,
          sortOrder: request.sortOrder ?? 0,
        };
        scenes.push(made);
        return { scene: made };
      },
    ),
    updateScene: vi.fn(async (request: { sceneId: string } & Partial<FakeScene>) => {
      guardWrite();
      const found = scenes.find((item) => item.id === request.sceneId);
      if (!found) throw rejection('SCENE_NOT_FOUND', '场景不存在');
      for (const key of ['title', 'location', 'timeOfDay', 'summary', 'sortOrder'] as const) {
        if (key in request) Object.assign(found, { [key]: request[key] });
      }
      return { scene: found };
    }),
    deleteScene: vi.fn(async (request: { sceneId: string }) => {
      guardWrite();
      scenes.splice(
        scenes.findIndex((item) => item.id === request.sceneId),
        1,
      );
    }),
    listBeats: vi.fn(async (request: { sceneId: string }) => {
      const list = ordered(beats.filter((item) => item.sceneId === request.sceneId));
      return { records: list, ...total(list) };
    }),
    createBeat: vi.fn(
      async (request: { sceneId: string; beatType: string; sortOrder?: number }) => {
        guardWrite();
        const made: FakeBeat = {
          id: nextId('beat'),
          sceneId: request.sceneId,
          beatType: request.beatType,
          content: null,
          sortOrder: request.sortOrder ?? 0,
        };
        beats.push(made);
        return made;
      },
    ),
    updateBeat: vi.fn(async (request: { beatId: string } & Partial<FakeBeat>) => {
      guardWrite();
      const found = beats.find((item) => item.id === request.beatId);
      if (!found) throw rejection('BEAT_NOT_FOUND', 'Beat 不存在');
      for (const key of ['content', 'sortOrder'] as const) {
        if (key in request) Object.assign(found, { [key]: request[key] });
      }
      return { beat: found };
    }),
    deleteBeat: vi.fn(async (request: { beatId: string }) => {
      guardWrite();
      beats.splice(
        beats.findIndex((item) => item.id === request.beatId),
        1,
      );
    }),
    listBeatTitles: vi.fn(async (request: { sceneId: string }) => ({
      records: beats
        .filter((item) => item.sceneId === request.sceneId)
        .map((item) => ({
          beatId: item.id,
          title: beatTitles.get(item.id) ?? null,
          updatedAt: NOW,
        })),
    })),
    setBeatTitle: vi.fn(async (request: { beatId: string; title: string | null }) => {
      guardWrite();
      beatTitles.set(request.beatId, request.title);
      return { beatId: request.beatId, title: request.title, updatedAt: NOW };
    }),
    getScenePurpose: vi.fn(async (request: { sceneId: string }) => ({
      sceneId: request.sceneId,
      purpose: purposes.get(request.sceneId) ?? null,
      updatedAt: NOW,
    })),
    setScenePurpose: vi.fn(async (request: { sceneId: string; purpose: string | null }) => {
      guardWrite();
      purposes.set(request.sceneId, request.purpose);
      return { sceneId: request.sceneId, purpose: request.purpose, updatedAt: NOW };
    }),
    listSceneCharacterRefs: vi.fn(async () => ({
      records: sceneRefs.map((ref) => ({
        ...ref,
        projectId: options.projectId,
        role: null,
        note: null,
        ...stamp,
      })),
      ...total(sceneRefs),
    })),
    addCharacterToScene: vi.fn(async (request: { sceneId: string; characterId: string }) => {
      guardWrite();
      const ref = { id: nextId('ref'), sceneId: request.sceneId, characterId: request.characterId };
      sceneRefs.push(ref);
      return { ref: { ...ref, projectId: options.projectId, role: null, note: null, ...stamp } };
    }),
    removeCharacterFromScene: vi.fn(async (request: { refId: string }) => {
      guardWrite();
      sceneRefs.splice(
        sceneRefs.findIndex((item) => item.id === request.refId),
        1,
      );
    }),
    listCharactersByProject: vi.fn(async () => ({
      // The sealed handler nests the repository result: { characters: { records, total } }.
      characters: {
        records: characters.map((character) => ({
          ...character,
          collectionId:
            character.collectionId ?? works.find((work) => work.collectionId)?.collectionId ?? null,
          projectId: options.projectId,
        })),
        ...total(characters),
      },
    })),
    listCharacterCollections: vi.fn(async () => ({
      collections: [
        ...works
          .filter((work) => work.collectionId !== null && work.category !== null)
          .map((work) => ({
            id: work.collectionId,
            projectId: options.projectId,
            name: work.title,
            sortOrder: 0,
            platform: work.category,
            createdAt: '',
            updatedAt: '',
          })),
        ...extraCollections.map((item) => ({
          ...item,
          projectId: options.projectId,
          sortOrder: 0,
          createdAt: '',
          updatedAt: '',
        })),
      ],
    })),
    getScriptNavigatorItems: vi.fn(async (request: { storyId: string }) => ({
      projectId: options.projectId,
      storyId: request.storyId,
      items: scenes.map((scene) => ({
        sceneId: scene.id,
        sceneTitle: scene.title,
        sequenceId: scene.sequenceId,
        actId: null,
        sortOrder: scene.sortOrder,
        bindingState:
          scriptBlocks.has(scene.id) || script.boundBlocksOf(scene.id).length > 0
            ? 'BOUND'
            : 'STORY_ONLY',
        boundBlocks: [
          ...script.boundBlocksOf(scene.id),
          ...(scriptBlocks.get(scene.id) ?? []).map((block, index) => ({
            id: `b-${scene.id}-${index}`,
            documentId: 'd',
            sceneId: scene.id,
            index,
            type: block.type,
            text: block.text,
            attrsJson: null,
            marksJson: null,
            metadataJson: null,
            ...stamp,
          })),
        ],
        documentIds: [],
      })),
      totalCount: scenes.length,
      boundCount: 0,
      storyOnlyCount: 0,
      scriptUnboundCount: 0,
      conflictCount: 0,
    })),
  };
  /** The story's scenes in reading order: act, sequence, then scene order. */
  const orderedScenes = (storyId: string): FakeScene[] =>
    ordered(acts.filter((act) => act.storyId === storyId)).flatMap((act) =>
      ordered(sequences.filter((item) => item.actId === act.id)).flatMap((item) =>
        ordered(scenes.filter((scene) => scene.sequenceId === item.id)),
      ),
    );
  const extras = createWritingExtras({
    projectId: options.projectId,
    guardWrite,
    nextId,
    characters,
    sceneInfo: (sceneId) => {
      const scene = scenes.find((item) => item.id === sceneId);
      if (!scene) return null;
      const sequenceOf = sequences.find((item) => item.id === scene.sequenceId);
      const storyId = acts.find((act) => act.id === sequenceOf?.actId)?.storyId ?? '';
      return {
        title: scene.title,
        order: orderedScenes(storyId).findIndex((candidate) => candidate.id === sceneId) + 1,
      };
    },
    castScenes: (storyId, characterId) => {
      const storyScenes = orderedScenes(storyId);
      return storyScenes
        .map((scene, index) => ({ scene, order: index + 1 }))
        .filter(({ scene }) =>
          sceneRefs.some((ref) => ref.sceneId === scene.id && ref.characterId === characterId),
        )
        .map(({ scene, order }) => ({
          sceneId: scene.id,
          title: scene.title,
          location: scene.location,
          timeOfDay: scene.timeOfDay,
          order,
        }));
    },
    outlineCounts: (storyId) => {
      const storyActs = acts.filter((act) => act.storyId === storyId);
      const storySequences = sequences.filter((item) =>
        storyActs.some((act) => act.id === item.actId),
      );
      const storyScenes = scenes.filter((item) =>
        storySequences.some((candidate) => candidate.id === item.sequenceId),
      );
      return {
        acts: storyActs.length,
        sequences: storySequences.length,
        scenes: storyScenes.length,
        beats: beats.filter((item) => storyScenes.some((scene) => scene.id === item.sceneId))
          .length,
      };
    },
  });
  const fullApi = { ...api, ...outlineApi, ...extras.api, ...script.api };

  /** Seeds acts for a story; `scenes` go into one sequence, `sequences` into several. */
  function seedOutline(
    storyId: string,
    spec: {
      title: string;
      summary?: string;
      metadata?: string;
      scenes?: Partial<FakeScene>[];
      sequences?: Partial<FakeScene>[][];
    }[],
  ): void {
    spec.forEach((unit, index) => {
      const act: FakeAct = {
        id: nextId('act'),
        storyId,
        title: unit.title,
        summary: unit.summary ?? null,
        sortOrder: index,
        metadata: unit.metadata ?? null,
      };
      acts.push(act);
      const groups = unit.sequences ?? (unit.scenes ? [unit.scenes] : []);
      groups.forEach((group, groupIndex) => {
        const made: FakeSequence = {
          id: nextId('seq'),
          actId: act.id,
          title: `序列 ${groupIndex + 1}`,
          sortOrder: groupIndex,
        };
        sequences.push(made);
        group.forEach((scene, sceneIndex) => {
          scenes.push({
            id: nextId('scene'),
            sequenceId: made.id,
            title: null,
            location: null,
            timeOfDay: null,
            summary: null,
            sortOrder: sceneIndex,
            ...scene,
          });
        });
      });
    });
  }

  return {
    api: fullApi,
    seedWork,
    seedOutline,
    works,
    stories,
    profiles,
    workspace,
    acts,
    sequences,
    scenes,
    beats,
    characters,
    extraCollections,
    sceneRefs,
    purposes,
    scriptBlocks,
    impactOverrides,
    world: extras.world,
    seedWorld: extras.seedWorld,
    seedCast: extras.seedCast,
    castRows: extras.castRows,
    events: extras.events,
    arcs: extras.arcs,
    seedEvent: extras.seedEvent,
    seedArc: extras.seedArc,
    notes: extras.notes,
    assets: extras.assets,
    importQueue: extras.importQueue,
    seedResearch: extras.seedResearch,
    script,
  };
}
