/**
 * Stateful stand-in for the Pre-M14 Writing Desk services that sit beside the outline: world
 * entries and the computed overview (later: story cast, events, character state changes, notes).
 * Contract shapes and the main-process rules the UI relies on (titles required, one link per
 * target, read-only projects refuse writes). Test support only.
 */
import { vi } from 'vitest';
import type {
  ArcDimensionDto,
  ArcPointDto,
  CastMemberDto,
  CastSceneDto,
  NoteKindDto,
  WritingEventDto,
  WritingNoteDto,
  WorldEntryDto,
  WorldKindDto,
  WritingOverviewDto,
  WritingStatusDto,
} from '@hairuibo/ipc-contracts';

const NOW = '2026-10-20T00:00:00.000Z';

/** What the next native-dialog import produces (default: the dialog is cancelled). */
export interface QueuedImport {
  name: string;
  mimeType: string;
  sizeBytes: number;
  /** Name of an existing asset with the same content: the import asks what to do. */
  duplicateOf?: string;
}

export interface StoredCast {
  id: string;
  storyId: string;
  characterId: string;
  positioning: string | null;
  goal: string | null;
}

export function wdInvalid(): Error {
  return new Error(JSON.stringify({ code: 'WD_INVALID', message: '写作内容不符合要求' }));
}

export interface ExtrasContext {
  readonly projectId: string;
  readonly guardWrite: () => void;
  readonly nextId: (prefix: string) => string;
  readonly characters: readonly { id: string; name: string; roleLabel?: string | null }[];
  /** The title and 1-based outline position of a scene, or null when it does not exist. */
  readonly sceneInfo: (sceneId: string) => { title: string | null; order: number } | null;
  /** The story's scenes that reference the character, in story order (derived, never stored). */
  readonly castScenes: (storyId: string, characterId: string) => CastSceneDto[];
  readonly outlineCounts: (storyId: string) => {
    acts: number;
    sequences: number;
    scenes: number;
    beats: number;
  };
}

function reject(code: string, message: string): Error {
  return new Error(JSON.stringify({ code, message }));
}

const requiredTitle = (value: unknown): string => {
  if (typeof value !== 'string') throw wdInvalid();
  const trimmed = value.trim();
  if (trimmed === '' || trimmed.length > 200) throw wdInvalid();
  return trimmed;
};

const optionalText = (value: unknown, max: number): string | null => {
  if (value === null) return null;
  if (typeof value !== 'string') throw wdInvalid();
  const trimmed = value.trim();
  if (trimmed.length > max) throw wdInvalid();
  return trimmed === '' ? null : trimmed;
};

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- test helper; the mock shape is the inferred type
export function createWritingExtras(context: ExtrasContext) {
  const world: WorldEntryDto[] = [];
  const castRows: StoredCast[] = [];
  const events: WritingEventDto[] = [];
  const notes: WritingNoteDto[] = [];
  /** Project assets known to the fake Asset Engine. */
  const assets = new Map<string, { name: string; mimeType: string; sizeBytes: number }>();
  const importQueue: QueuedImport[] = [];
  const staged = new Map<string, QueuedImport>();
  const arcs: ArcPointDto[] = [];

  const findEntry = (entryId: string): WorldEntryDto => {
    const entry = world.find((item) => item.id === entryId);
    if (!entry) throw reject('WD_ENTRY_NOT_FOUND', '世界观条目不存在');
    return entry;
  };
  const store = (next: WorldEntryDto): WorldEntryDto => {
    world[world.findIndex((item) => item.id === next.id)] = next;
    return next;
  };

  const castView = (row: StoredCast): CastMemberDto => {
    const character = context.characters.find((item) => item.id === row.characterId);
    return {
      id: row.id,
      projectId: context.projectId,
      storyId: row.storyId,
      characterId: row.characterId,
      name: character?.name ?? '（角色已删除）',
      roleLabel: character?.roleLabel ?? null,
      positioning: row.positioning,
      goal: row.goal,
      scenes: context.castScenes(row.storyId, row.characterId),
      createdAt: NOW,
      updatedAt: NOW,
    };
  };
  const findCast = (castId: string): StoredCast => {
    const row = castRows.find((item) => item.id === castId);
    if (!row) throw reject('STORY_PROFILE_INVALID', '故事资料不符合要求');
    return row;
  };
  const castText = (value: unknown): string | null => {
    if (value === null) return null;
    if (typeof value !== 'string') throw reject('STORY_PROFILE_INVALID', '故事资料不符合要求');
    const trimmed = value.trim();
    if (trimmed.length > 2000) throw reject('STORY_PROFILE_INVALID', '故事资料不符合要求');
    return trimmed === '' ? null : trimmed;
  };

  const findEvent = (eventId: string): WritingEventDto => {
    const event = events.find((item) => item.id === eventId);
    if (!event) throw reject('WD_ENTRY_NOT_FOUND', '事件不存在');
    return event;
  };
  const storeEvent = (next: WritingEventDto): WritingEventDto => {
    events[events.findIndex((item) => item.id === next.id)] = next;
    return next;
  };
  const findArc = (arcId: string): ArcPointDto => {
    const arc = arcs.find((item) => item.id === arcId);
    if (!arc) throw reject('WD_ENTRY_NOT_FOUND', '状态节点不存在');
    return arc;
  };
  const narrativeOrderOf = (links: WritingEventDto['links']): number | null => {
    const orders = links
      .map((link) => (link.sceneId ? context.sceneInfo(link.sceneId)?.order : undefined))
      .filter((order): order is number => order !== undefined);
    return orders.length > 0 ? Math.min(...orders) : null;
  };

  const timelineApi = {
    listWritingEvents: vi.fn(async (request: { storyId: string }) => ({
      records: events
        .filter((event) => event.storyId === request.storyId && event.status !== 'SUPERSEDED')
        .sort((a, b) => a.chronoOrder - b.chronoOrder),
    })),
    createWritingEvent: vi.fn(
      async (request: {
        storyId: string;
        title: string;
        timeLabel?: string | null;
        description?: string | null;
        consequences?: string | null;
      }) => {
        context.guardWrite();
        const same = events.filter((event) => event.storyId === request.storyId);
        const event: WritingEventDto = {
          id: context.nextId('event'),
          projectId: context.projectId,
          storyId: request.storyId,
          title: requiredTitle(request.title),
          description: optionalText(request.description ?? null, 20000),
          consequences: optionalText(request.consequences ?? null, 20000),
          timeLabel: request.timeLabel === undefined ? null : optionalText(request.timeLabel, 100),
          chronoOrder:
            same.length === 0 ? 0 : Math.max(...same.map((item) => item.chronoOrder)) + 1,
          narrativeOrder: null,
          status: 'CANONICAL',
          origin: 'USER',
          confirmedAt: NOW,
          links: [],
          createdAt: NOW,
          updatedAt: NOW,
        };
        events.push(event);
        return event;
      },
    ),
    updateWritingEvent: vi.fn(
      async (request: {
        eventId: string;
        title?: string;
        timeLabel?: string | null;
        description?: string | null;
        consequences?: string | null;
      }) => {
        context.guardWrite();
        const event = findEvent(request.eventId);
        return storeEvent({
          ...event,
          title: request.title === undefined ? event.title : requiredTitle(request.title),
          description:
            request.description === undefined
              ? event.description
              : optionalText(request.description, 20000),
          consequences:
            request.consequences === undefined
              ? event.consequences
              : optionalText(request.consequences, 20000),
          timeLabel:
            request.timeLabel === undefined
              ? event.timeLabel
              : optionalText(request.timeLabel, 100),
        });
      },
    ),
    deleteWritingEvent: vi.fn(async (request: { eventId: string }) => {
      context.guardWrite();
      findEvent(request.eventId);
      events.splice(
        events.findIndex((item) => item.id === request.eventId),
        1,
      );
      for (const arc of arcs.filter((item) => item.eventId === request.eventId)) {
        arcs[arcs.indexOf(arc)] = { ...arc, eventId: null, eventTitle: null };
      }
      return { removed: true };
    }),
    addWritingEventLink: vi.fn(async (request: { eventId: string; sceneId: string }) => {
      context.guardWrite();
      const event = findEvent(request.eventId);
      const scene = context.sceneInfo(request.sceneId);
      if (!scene) throw reject('SCENE_NOT_FOUND', '场景不存在');
      if (event.links.some((link) => link.sceneId === request.sceneId)) {
        throw reject('WD_LINK_EXISTS', '该关联已存在');
      }
      const links = [
        ...event.links,
        {
          id: context.nextId('elink'),
          sceneId: request.sceneId,
          sceneTitle: scene.title,
          beatId: null,
          characterId: null,
          characterName: null,
        },
      ];
      return storeEvent({ ...event, links, narrativeOrder: narrativeOrderOf(links) });
    }),
    removeWritingEventLink: vi.fn(async (request: { linkId: string }) => {
      context.guardWrite();
      const event = events.find((item) => item.links.some((link) => link.id === request.linkId));
      if (!event) throw reject('WD_LINK_NOT_FOUND', '关联不存在');
      const links = event.links.filter((link) => link.id !== request.linkId);
      return storeEvent({ ...event, links, narrativeOrder: narrativeOrderOf(links) });
    }),
    listWritingArcPoints: vi.fn(async (request: { storyId: string }) => ({
      records: arcs
        .filter((arc) => arc.storyId === request.storyId && arc.status !== 'SUPERSEDED')
        .sort(
          (a, b) =>
            context.characters.findIndex((item) => item.id === a.characterId) -
              context.characters.findIndex((item) => item.id === b.characterId) ||
            a.ordinal - b.ordinal,
        ),
    })),
    createWritingArcPoint: vi.fn(
      async (request: {
        storyId: string;
        characterId: string;
        label: string;
        dimension?: ArcDimensionDto;
        description?: string | null;
        eventId?: string | null;
      }) => {
        context.guardWrite();
        const character = context.characters.find((item) => item.id === request.characterId);
        if (!character) throw reject('CHARACTER_NOT_FOUND', '角色不存在');
        const event = request.eventId ? findEvent(request.eventId) : null;
        const lane = arcs.filter(
          (arc) => arc.storyId === request.storyId && arc.characterId === request.characterId,
        );
        const arc: ArcPointDto = {
          id: context.nextId('arc'),
          projectId: context.projectId,
          storyId: request.storyId,
          characterId: character.id,
          characterName: character.name,
          dimension: request.dimension ?? 'OTHER',
          label: requiredTitle(request.label),
          description:
            request.description === undefined ? null : optionalText(request.description, 20_000),
          ordinal: lane.length === 0 ? 0 : Math.max(...lane.map((item) => item.ordinal)) + 1,
          eventId: event?.id ?? null,
          eventTitle: event?.title ?? null,
          sceneId: null,
          sceneTitle: null,
          narrativeOrder: event ? event.narrativeOrder : null,
          relationId: null,
          characterStateId: null,
          status: 'CANONICAL',
          origin: 'USER',
          confirmedAt: NOW,
          createdAt: NOW,
          updatedAt: NOW,
        };
        arcs.push(arc);
        return arc;
      },
    ),
    updateWritingArcPoint: vi.fn(
      async (request: {
        arcId: string;
        label?: string;
        dimension?: ArcDimensionDto;
        description?: string | null;
        eventId?: string | null;
      }) => {
        context.guardWrite();
        const arc = findArc(request.arcId);
        const event =
          request.eventId === undefined
            ? undefined
            : request.eventId === null
              ? null
              : findEvent(request.eventId);
        const next: ArcPointDto = {
          ...arc,
          label: request.label === undefined ? arc.label : requiredTitle(request.label),
          dimension: request.dimension ?? arc.dimension,
          description:
            request.description === undefined
              ? arc.description
              : optionalText(request.description, 20_000),
          eventId: event === undefined ? arc.eventId : (event?.id ?? null),
          eventTitle: event === undefined ? arc.eventTitle : (event?.title ?? null),
        };
        arcs[arcs.indexOf(arc)] = next;
        return next;
      },
    ),
    deleteWritingArcPoint: vi.fn(async (request: { arcId: string }) => {
      context.guardWrite();
      findArc(request.arcId);
      arcs.splice(
        arcs.findIndex((item) => item.id === request.arcId),
        1,
      );
      return { removed: true };
    }),
  };

  const findNote = (noteId: string): WritingNoteDto => {
    const note = notes.find((item) => item.id === noteId);
    if (!note) throw reject('WD_ENTRY_NOT_FOUND', '资料不存在');
    return note;
  };
  const storeNote = (next: WritingNoteDto): WritingNoteDto => {
    notes[notes.findIndex((item) => item.id === next.id)] = next;
    return next;
  };
  const assetInfo = (assetId: string, name: string): Record<string, unknown> => ({
    assetId,
    projectId: context.projectId,
    type: 'DOCUMENT',
    name,
    lifecycleState: 'ACTIVE',
    healthState: 'HEALTHY',
    createdAt: NOW,
    updatedAt: NOW,
  });
  const importAsset = async (request: {
    stagingId?: string;
    duplicateDecision?: 'SKIP' | 'KEEP_BOTH' | 'REPLACE';
  }): Promise<Record<string, unknown>> => {
    context.guardWrite();
    const decided = request.stagingId ? staged.get(request.stagingId) : undefined;
    const next = decided ?? importQueue.shift();
    if (!next) return { status: 'CANCELLED' };
    if (next.duplicateOf !== undefined && decided === undefined) {
      const stagingId = context.nextId('staging');
      staged.set(stagingId, next);
      const existing = [...assets.entries()].find(([, value]) => value.name === next.duplicateOf);
      return {
        status: 'DUPLICATE_DECISION_REQUIRED',
        stagingId,
        originalName: next.name,
        sizeBytes: next.sizeBytes,
        duplicateInfo: {
          existingAssetId: existing?.[0] ?? '',
          existingAssetName: next.duplicateOf,
          hashSha256: 'x',
        },
      };
    }
    if (decided !== undefined && request.duplicateDecision === 'SKIP') {
      const existing = [...assets.entries()].find(
        ([, value]) => value.name === decided.duplicateOf,
      );
      return {
        status: 'SKIPPED_DUPLICATE',
        ...assetInfo(existing?.[0] ?? '', decided.duplicateOf ?? ''),
      };
    }
    const assetId = context.nextId('asset');
    assets.set(assetId, { name: next.name, mimeType: next.mimeType, sizeBytes: next.sizeBytes });
    return { status: 'IMPORTED', ...assetInfo(assetId, next.name), storedFile: {} };
  };

  const notesApi = {
    listWritingNotes: vi.fn(async (request: { storyId: string; kind?: NoteKindDto }) => ({
      records: notes.filter(
        (note) =>
          note.storyId === request.storyId &&
          (request.kind === undefined || note.kind === request.kind),
      ),
    })),
    createWritingNote: vi.fn(
      async (request: {
        storyId: string;
        kind: NoteKindDto;
        title?: string | null;
        body?: string;
        sceneId?: string;
      }) => {
        context.guardWrite();
        const title = request.title === undefined ? null : optionalText(request.title, 200);
        const body = request.body ?? '';
        if (title === null && body === '') throw wdInvalid();
        const note: WritingNoteDto = {
          id: context.nextId('note'),
          projectId: context.projectId,
          storyId: request.storyId,
          kind: request.kind,
          title,
          body,
          origin: 'USER',
          resolvedAt: null,
          anchorType: request.sceneId ? 'SCENE' : 'STORY',
          anchorId: request.sceneId ?? null,
          attachments: [],
          createdAt: NOW,
          updatedAt: NOW,
        };
        notes.push(note);
        return note;
      },
    ),
    updateWritingNote: vi.fn(
      async (request: {
        noteId: string;
        title?: string | null;
        body?: string;
        resolved?: boolean;
      }) => {
        context.guardWrite();
        const note = findNote(request.noteId);
        if (
          request.resolved !== undefined &&
          note.kind !== 'COMMENT' &&
          note.kind !== 'CONTINUITY'
        ) {
          throw wdInvalid();
        }
        return storeNote({
          ...note,
          ...(request.title !== undefined ? { title: request.title } : {}),
          ...(request.body !== undefined ? { body: request.body } : {}),
          ...(request.resolved !== undefined ? { resolvedAt: request.resolved ? NOW : null } : {}),
        });
      },
    ),
    deleteWritingNote: vi.fn(async (request: { noteId: string }) => {
      context.guardWrite();
      findNote(request.noteId);
      notes.splice(
        notes.findIndex((item) => item.id === request.noteId),
        1,
      );
      return { removed: true };
    }),
    attachWritingNoteAsset: vi.fn(async (request: { noteId: string; assetId: string }) => {
      context.guardWrite();
      const note = findNote(request.noteId);
      const asset = assets.get(request.assetId);
      if (!asset) throw reject('ASSET_NOT_FOUND', '素材不存在');
      if (note.attachments.some((item) => item.assetId === request.assetId)) {
        throw reject('WD_LINK_EXISTS', '该关联已存在');
      }
      return storeNote({
        ...note,
        attachments: [
          ...note.attachments,
          {
            referenceId: context.nextId('ref'),
            assetId: request.assetId,
            assetName: asset.name,
            mimeType: asset.mimeType,
            sizeBytes: asset.sizeBytes,
            role: 'REFERENCE',
          },
        ],
      });
    }),
    detachWritingNoteAsset: vi.fn(async (request: { referenceId: string }) => {
      context.guardWrite();
      const note = notes.find((item) =>
        item.attachments.some((attachment) => attachment.referenceId === request.referenceId),
      );
      if (!note) throw reject('WD_LINK_NOT_FOUND', '关联不存在');
      return storeNote({
        ...note,
        attachments: note.attachments.filter(
          (attachment) => attachment.referenceId !== request.referenceId,
        ),
      });
    }),
    importAsset: vi.fn(importAsset),
  };

  const api = {
    ...notesApi,
    ...timelineApi,
    listStoryCast: vi.fn(async (request: { storyId: string }) => ({
      records: castRows.filter((row) => row.storyId === request.storyId).map(castView),
    })),
    addStoryCastMember: vi.fn(async (request: { storyId: string; characterId: string }) => {
      context.guardWrite();
      if (!context.characters.some((item) => item.id === request.characterId)) {
        throw reject('CHARACTER_NOT_FOUND', '角色不存在');
      }
      if (
        castRows.some(
          (row) => row.storyId === request.storyId && row.characterId === request.characterId,
        )
      ) {
        throw reject('STORY_CAST_EXISTS', '该人物已在本作品中');
      }
      const row: StoredCast = {
        id: context.nextId('cast'),
        storyId: request.storyId,
        characterId: request.characterId,
        positioning: null,
        goal: null,
      };
      castRows.push(row);
      return castView(row);
    }),
    updateStoryCastMember: vi.fn(
      async (request: { castId: string; positioning?: string | null; goal?: string | null }) => {
        context.guardWrite();
        const row = findCast(request.castId);
        if (request.positioning !== undefined) row.positioning = castText(request.positioning);
        if (request.goal !== undefined) row.goal = castText(request.goal);
        return castView(row);
      },
    ),
    removeStoryCastMember: vi.fn(async (request: { castId: string }) => {
      context.guardWrite();
      findCast(request.castId);
      castRows.splice(
        castRows.findIndex((row) => row.id === request.castId),
        1,
      );
      return { removed: true };
    }),
    listWritingWorld: vi.fn(
      async (request: { storyId: string; kind?: WorldKindDto; includeSuperseded?: boolean }) => ({
        records: world
          .filter(
            (entry) =>
              entry.storyId === request.storyId &&
              (request.kind === undefined || entry.kind === request.kind) &&
              (request.includeSuperseded === true || entry.status !== 'SUPERSEDED'),
          )
          .sort((a, b) => a.kind.localeCompare(b.kind) || a.sortOrder - b.sortOrder),
      }),
    ),
    createWritingWorldEntry: vi.fn(
      async (request: {
        storyId: string;
        kind: WorldKindDto;
        title: string;
        body?: string | null;
        subtype?: string | null;
        status?: WritingStatusDto;
      }) => {
        context.guardWrite();
        const sameKind = world.filter(
          (entry) => entry.storyId === request.storyId && entry.kind === request.kind,
        );
        const entry: WorldEntryDto = {
          id: context.nextId('world'),
          projectId: context.projectId,
          storyId: request.storyId,
          kind: request.kind,
          title: requiredTitle(request.title),
          body: request.body ?? null,
          subtype: request.subtype ?? null,
          status: request.status ?? 'CANONICAL',
          origin: 'USER',
          confirmedAt: request.status === 'DRAFT' ? null : NOW,
          sortOrder: sameKind.length,
          links: [],
          createdAt: NOW,
          updatedAt: NOW,
        };
        world.push(entry);
        return entry;
      },
    ),
    updateWritingWorldEntry: vi.fn(
      async (request: {
        entryId: string;
        title?: string;
        body?: string | null;
        subtype?: string | null;
        status?: WritingStatusDto;
      }) => {
        context.guardWrite();
        const entry = findEntry(request.entryId);
        return store({
          ...entry,
          title: request.title === undefined ? entry.title : requiredTitle(request.title),
          body: request.body === undefined ? entry.body : optionalText(request.body, 20_000),
          subtype:
            request.subtype === undefined ? entry.subtype : optionalText(request.subtype, 100),
          status: request.status ?? entry.status,
          updatedAt: NOW,
        });
      },
    ),
    deleteWritingWorldEntry: vi.fn(async (request: { entryId: string }) => {
      context.guardWrite();
      findEntry(request.entryId);
      world.splice(
        world.findIndex((item) => item.id === request.entryId),
        1,
      );
      return { removed: true };
    }),
    addWritingWorldLink: vi.fn(async (request: { entryId: string; characterId: string }) => {
      context.guardWrite();
      const entry = findEntry(request.entryId);
      const character = context.characters.find((item) => item.id === request.characterId);
      if (!character) throw reject('CHARACTER_NOT_FOUND', '角色不存在');
      if (entry.links.some((link) => link.characterId === character.id)) {
        throw reject('WD_LINK_EXISTS', '该关联已存在');
      }
      return store({
        ...entry,
        links: [
          ...entry.links,
          {
            id: context.nextId('wlink'),
            characterId: character.id,
            characterName: character.name,
            locationId: null,
            locationName: null,
            role: null,
          },
        ],
      });
    }),
    removeWritingWorldLink: vi.fn(async (request: { linkId: string }) => {
      context.guardWrite();
      const entry = world.find((item) => item.links.some((link) => link.id === request.linkId));
      if (!entry) throw reject('WD_LINK_NOT_FOUND', '关联不存在');
      return store({ ...entry, links: entry.links.filter((link) => link.id !== request.linkId) });
    }),
    getWritingOverview: vi.fn(async (request: { storyId: string }): Promise<WritingOverviewDto> => {
      const live = world.filter(
        (entry) => entry.storyId === request.storyId && entry.status !== 'SUPERSEDED',
      );
      const countOf = (kind: WorldKindDto): number =>
        live.filter((entry) => entry.kind === kind).length;
      return {
        storyId: request.storyId,
        ...context.outlineCounts(request.storyId),
        scriptCharacters: 0,
        cast: castRows.filter((row) => row.storyId === request.storyId).length,
        worldRules: countOf('RULE'),
        factions: countOf('FACTION'),
        settings: countOf('SETTING'),
        research: notes.filter(
          (note) => note.storyId === request.storyId && note.kind === 'RESEARCH',
        ).length,
        events: events.filter((event) => event.storyId === request.storyId).length,
        arcPoints: arcs.filter((arc) => arc.storyId === request.storyId).length,
        openRemarks: 0,
      };
    }),
  };

  /** Adds a CANONICAL world entry without going through the (write-guarded) API. */
  function seedWorld(storyId: string, kind: WorldKindDto, title: string): WorldEntryDto {
    const entry: WorldEntryDto = {
      id: context.nextId('world'),
      projectId: context.projectId,
      storyId,
      kind,
      title,
      body: null,
      subtype: null,
      status: 'CANONICAL',
      origin: 'USER',
      confirmedAt: NOW,
      sortOrder: world.filter((item) => item.storyId === storyId && item.kind === kind).length,
      links: [],
      createdAt: NOW,
      updatedAt: NOW,
    };
    world.push(entry);
    return entry;
  }

  /** Adds a cast member without going through the (write-guarded) API. */
  function seedCast(
    storyId: string,
    characterId: string,
    fields: { positioning?: string; goal?: string } = {},
  ): CastMemberDto {
    const row: StoredCast = {
      id: context.nextId('cast'),
      storyId,
      characterId,
      positioning: fields.positioning ?? null,
      goal: fields.goal ?? null,
    };
    castRows.push(row);
    return castView(row);
  }

  /** Adds an event without going through the (write-guarded) API. */
  function seedEvent(
    storyId: string,
    title: string,
    fields: { timeLabel?: string; sceneIds?: string[] } = {},
  ): WritingEventDto {
    const links = (fields.sceneIds ?? []).map((sceneId) => ({
      id: context.nextId('elink'),
      sceneId,
      sceneTitle: context.sceneInfo(sceneId)?.title ?? null,
      beatId: null,
      characterId: null,
      characterName: null,
    }));
    const same = events.filter((event) => event.storyId === storyId);
    const event: WritingEventDto = {
      id: context.nextId('event'),
      projectId: context.projectId,
      storyId,
      title,
      description: null,
      consequences: null,
      timeLabel: fields.timeLabel ?? null,
      chronoOrder: same.length,
      narrativeOrder: narrativeOrderOf(links),
      status: 'CANONICAL',
      origin: 'USER',
      confirmedAt: NOW,
      links,
      createdAt: NOW,
      updatedAt: NOW,
    };
    events.push(event);
    return event;
  }

  /** Adds an arc point (a state node of a character's lane) without going through the API. */
  function seedArc(storyId: string, characterId: string, label: string): ArcPointDto {
    const character = context.characters.find((item) => item.id === characterId);
    const lane = arcs.filter((arc) => arc.storyId === storyId && arc.characterId === characterId);
    const arc: ArcPointDto = {
      id: context.nextId('arc'),
      projectId: context.projectId,
      storyId,
      characterId,
      characterName: character?.name ?? '',
      dimension: 'OTHER',
      label,
      description: null,
      ordinal: lane.length,
      eventId: null,
      eventTitle: null,
      sceneId: null,
      sceneTitle: null,
      narrativeOrder: null,
      relationId: null,
      characterStateId: null,
      status: 'CANONICAL',
      origin: 'USER',
      confirmedAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
    };
    arcs.push(arc);
    return arc;
  }

  /** Adds a research note holding one project file, without going through the API. */
  function seedResearch(
    storyId: string,
    file: { name: string; mimeType: string; sizeBytes: number } | { title: string },
  ): WritingNoteDto {
    const attachments: WritingNoteDto['attachments'] =
      'name' in file
        ? (() => {
            const assetId = context.nextId('asset');
            assets.set(assetId, file);
            return [
              {
                referenceId: context.nextId('ref'),
                assetId,
                assetName: file.name,
                mimeType: file.mimeType,
                sizeBytes: file.sizeBytes,
                role: 'REFERENCE',
              },
            ];
          })()
        : [];
    const note: WritingNoteDto = {
      id: context.nextId('note'),
      projectId: context.projectId,
      storyId,
      kind: 'RESEARCH',
      title: 'name' in file ? file.name : file.title,
      body: '',
      origin: 'USER',
      resolvedAt: null,
      anchorType: 'STORY',
      anchorId: null,
      attachments,
      createdAt: NOW,
      updatedAt: NOW,
    };
    notes.push(note);
    return note;
  }

  return {
    api,
    world,
    seedWorld,
    seedCast,
    castRows,
    events,
    arcs,
    seedEvent,
    seedArc,
    notes,
    assets,
    importQueue,
    seedResearch,
  };
}
