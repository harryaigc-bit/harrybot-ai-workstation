/**
 * Writing Desk IPC handlers — Pre-M14 DEC-01 + G-11.
 *
 * Thin handlers over the Writing Desk services of `@hairuibo/story-engine`. Sender, open-Project,
 * project-id and read-only checks plus exact request schemas come from the shared project-scoped
 * registrar. No schema accepts `origin`: whatever the Renderer writes is the author's own (USER).
 */

import {
  WritingArcService,
  WritingEventService,
  WritingNoteService,
  WritingOverviewService,
  WritingWorldService,
} from '@hairuibo/story-engine';
import { WRITING_CHANNELS as C, WRITING_WRITE_CHANNELS } from '@hairuibo/ipc-contracts';
import { HairuiboError, STORY_ERROR_CODES } from '@hairuibo/error-codes';
import { validateWorldSection, WORLD_BIBLE_PREFIX } from '../../shared/world-bible';
import { worldEntryRevision, worldEntryWithRevision } from '../agent/world-revision';
import { bool, id, int, nullable, oneOf, str, text } from './request-schema';
import {
  createProjectScopedRegistrar,
  defaultProjectScopedDeps,
  type ProjectScopedDeps,
} from './project-scoped-ipc';

const STATUS = oneOf(['CANONICAL', 'DRAFT', 'SUPERSEDED']);
const WORLD_KIND = oneOf(['RULE', 'FACTION', 'SETTING']);
const NOTE_KIND = oneOf(['RESEARCH', 'NOTE', 'COMMENT', 'CONTINUITY', 'ANALYSIS']);
const DIMENSION = oneOf([
  'EMOTION',
  'GOAL',
  'BELIEF',
  'RELATIONSHIP',
  'STATUS',
  'PHYSICAL',
  'OTHER',
]);
const LONG = nullable(text(60_000));
const SHORT = nullable(text(2_000));
const OPTIONAL_ID = nullable(id);
const ANCHORS = {
  sceneId: id,
  beatId: id,
  characterId: id,
  worldEntryId: id,
  eventId: id,
  scriptDocumentId: id,
} as const;

type Request<T> = { projectId: string } & T;

function checkWorldSection(
  kind: string,
  subtype: string | null,
  body: string | null,
  status: string,
): void {
  try {
    validateWorldSection(kind, subtype, body, status);
  } catch (reason) {
    throw new HairuiboError(
      STORY_ERROR_CODES.WD_INVALID,
      reason instanceof Error ? reason.message : '世界观设定格式不正确。',
      { field: 'body' },
    );
  }
}

/** Register the Writing Desk channels. Returns a disposer (tests). */
export function registerWritingHandlers(
  deps: ProjectScopedDeps = defaultProjectScopedDeps(),
): () => void {
  const registrar = createProjectScopedRegistrar(deps);
  const write = (channel: string): boolean => WRITING_WRITE_CHANNELS.includes(channel);
  const removed = { removed: true };

  // ---- world ----
  registrar.handle(
    C.WORLD_LIST,
    {
      required: { storyId: id },
      optional: { kind: WORLD_KIND, status: STATUS, includeSuperseded: bool },
    },
    { write: write(C.WORLD_LIST) },
    ({ request, db }) => {
      const r = request as unknown as Request<{ storyId: string }> & Record<string, unknown>;
      return {
        records: new WritingWorldService(db)
          .list(r.projectId, r.storyId, r as never)
          .map(worldEntryWithRevision),
      };
    },
  );
  registrar.handle(
    C.WORLD_CREATE,
    {
      required: { storyId: id, kind: WORLD_KIND, title: str(2_000) },
      optional: { body: LONG, subtype: SHORT, status: STATUS },
    },
    { write: write(C.WORLD_CREATE) },
    ({ request, db }) => {
      const { projectId, storyId, ...fields } = request as unknown as Request<{
        storyId: string;
      }> &
        Record<string, unknown>;
      const service = new WritingWorldService(db);
      checkWorldSection(
        fields['kind'] as string,
        fields['subtype'] as string | null,
        fields['body'] as string | null,
        (fields['status'] as string | undefined) ?? 'CANONICAL',
      );
      if (
        typeof fields['subtype'] === 'string' &&
        fields['subtype'].startsWith(WORLD_BIBLE_PREFIX) &&
        service.list(projectId, storyId).some((entry) => entry.subtype === fields['subtype'])
      )
        throw new HairuiboError(
          STORY_ERROR_CODES.WD_INVALID,
          '这项设定已存在，请读取后更新原条目。',
          { field: 'subtype' },
        );
      return worldEntryWithRevision(service.create(projectId, storyId, fields as never));
    },
  );
  registrar.handle(
    C.WORLD_UPDATE,
    {
      required: { entryId: id },
      optional: {
        title: str(2_000),
        body: LONG,
        subtype: SHORT,
        status: STATUS,
        expectedRevision: str(100),
      },
    },
    { write: write(C.WORLD_UPDATE) },
    ({ request, db }) => {
      const { projectId, entryId, expectedRevision, ...patch } = request as unknown as Request<{
        entryId: string;
        expectedRevision?: string;
      }> &
        Record<string, unknown>;
      const service = new WritingWorldService(db);
      const current = service.get(projectId, entryId);
      const subtype =
        patch['subtype'] === undefined ? current.subtype : (patch['subtype'] as string | null);
      if (
        (current.subtype?.startsWith(WORLD_BIBLE_PREFIX) ||
          subtype?.startsWith(WORLD_BIBLE_PREFIX) ||
          expectedRevision !== undefined) &&
        expectedRevision !== worldEntryRevision(current)
      )
        throw new HairuiboError(
          STORY_ERROR_CODES.WD_INVALID,
          '设定已被其他操作修改，请重新读取后保存；本次未写入。',
          { field: 'expectedRevision' },
        );
      checkWorldSection(
        current.kind,
        subtype,
        patch['body'] === undefined ? current.body : (patch['body'] as string | null),
        (patch['status'] as string | undefined) ?? current.status,
      );
      if (
        subtype?.startsWith(WORLD_BIBLE_PREFIX) &&
        service
          .list(projectId, current.storyId)
          .some((entry) => entry.id !== entryId && entry.subtype === subtype)
      )
        throw new HairuiboError(STORY_ERROR_CODES.WD_INVALID, '这项设定已存在，请更新原条目。', {
          field: 'subtype',
        });
      return worldEntryWithRevision(service.update(projectId, entryId, patch));
    },
  );
  registrar.handle(
    C.WORLD_DELETE,
    { required: { entryId: id } },
    { write: write(C.WORLD_DELETE) },
    ({ request, db }) => {
      const r = request as unknown as Request<{ entryId: string }>;
      new WritingWorldService(db).delete(r.projectId, r.entryId);
      return removed;
    },
  );
  registrar.handle(
    C.WORLD_LINK_ADD,
    { required: { entryId: id }, optional: { characterId: id, locationId: id, role: SHORT } },
    { write: write(C.WORLD_LINK_ADD) },
    ({ request, db }) => {
      const r = request as unknown as Request<{
        entryId: string;
        characterId?: string;
        locationId?: string;
        role?: string | null;
      }>;
      return worldEntryWithRevision(new WritingWorldService(db).addLink(r.projectId, r.entryId, r));
    },
  );
  registrar.handle(
    C.WORLD_LINK_REMOVE,
    { required: { linkId: id } },
    { write: write(C.WORLD_LINK_REMOVE) },
    ({ request, db }) => {
      const r = request as unknown as Request<{ linkId: string }>;
      return worldEntryWithRevision(new WritingWorldService(db).removeLink(r.projectId, r.linkId));
    },
  );

  // ---- events ----
  registrar.handle(
    C.EVENT_LIST,
    { required: { storyId: id }, optional: { status: STATUS, includeSuperseded: bool } },
    { write: write(C.EVENT_LIST) },
    ({ request, db }) => {
      const r = request as unknown as Request<{ storyId: string }> & Record<string, unknown>;
      return { records: new WritingEventService(db).list(r.projectId, r.storyId, r as never) };
    },
  );
  registrar.handle(
    C.EVENT_CREATE,
    {
      required: { storyId: id, title: str(2_000) },
      optional: {
        description: LONG,
        consequences: LONG,
        timeLabel: SHORT,
        chronoOrder: int(0, 1_000_000),
        status: STATUS,
      },
    },
    { write: write(C.EVENT_CREATE) },
    ({ request, db }) => {
      const { projectId, storyId, ...fields } = request as unknown as Request<{
        storyId: string;
      }> &
        Record<string, unknown>;
      return new WritingEventService(db).create(projectId, storyId, fields as never);
    },
  );
  registrar.handle(
    C.EVENT_UPDATE,
    {
      required: { eventId: id },
      optional: {
        title: str(2_000),
        description: LONG,
        consequences: LONG,
        timeLabel: SHORT,
        chronoOrder: int(0, 1_000_000),
        status: STATUS,
      },
    },
    { write: write(C.EVENT_UPDATE) },
    ({ request, db }) => {
      const { projectId, eventId, ...patch } = request as unknown as Request<{
        eventId: string;
      }> &
        Record<string, unknown>;
      return new WritingEventService(db).update(projectId, eventId, patch);
    },
  );
  registrar.handle(
    C.EVENT_DELETE,
    { required: { eventId: id } },
    { write: write(C.EVENT_DELETE) },
    ({ request, db }) => {
      const r = request as unknown as Request<{ eventId: string }>;
      new WritingEventService(db).delete(r.projectId, r.eventId);
      return removed;
    },
  );
  registrar.handle(
    C.EVENT_LINK_ADD,
    { required: { eventId: id }, optional: { sceneId: id, beatId: id, characterId: id } },
    { write: write(C.EVENT_LINK_ADD) },
    ({ request, db }) => {
      const r = request as unknown as Request<{
        eventId: string;
        sceneId?: string;
        beatId?: string;
        characterId?: string;
      }>;
      return new WritingEventService(db).addLink(r.projectId, r.eventId, r);
    },
  );
  registrar.handle(
    C.EVENT_LINK_REMOVE,
    { required: { linkId: id } },
    { write: write(C.EVENT_LINK_REMOVE) },
    ({ request, db }) => {
      const r = request as unknown as Request<{ linkId: string }>;
      return new WritingEventService(db).removeLink(r.projectId, r.linkId);
    },
  );

  // ---- character state changes ----
  registrar.handle(
    C.ARC_LIST,
    {
      required: { storyId: id },
      optional: { characterId: id, status: STATUS, includeSuperseded: bool },
    },
    { write: write(C.ARC_LIST) },
    ({ request, db }) => {
      const r = request as unknown as Request<{ storyId: string }> & Record<string, unknown>;
      return { records: new WritingArcService(db).list(r.projectId, r.storyId, r as never) };
    },
  );
  registrar.handle(
    C.ARC_CREATE,
    {
      required: { storyId: id, characterId: id, label: str(2_000) },
      optional: {
        dimension: DIMENSION,
        description: LONG,
        ordinal: int(0, 1_000_000),
        eventId: OPTIONAL_ID,
        sceneId: OPTIONAL_ID,
        relationId: OPTIONAL_ID,
        characterStateId: OPTIONAL_ID,
        status: STATUS,
      },
    },
    { write: write(C.ARC_CREATE) },
    ({ request, db }) => {
      const { projectId, storyId, ...fields } = request as unknown as Request<{
        storyId: string;
      }> &
        Record<string, unknown>;
      return new WritingArcService(db).create(projectId, storyId, fields as never);
    },
  );
  registrar.handle(
    C.ARC_UPDATE,
    {
      required: { arcId: id },
      optional: {
        label: str(2_000),
        dimension: DIMENSION,
        description: LONG,
        ordinal: int(0, 1_000_000),
        eventId: OPTIONAL_ID,
        sceneId: OPTIONAL_ID,
        relationId: OPTIONAL_ID,
        characterStateId: OPTIONAL_ID,
        status: STATUS,
      },
    },
    { write: write(C.ARC_UPDATE) },
    ({ request, db }) => {
      const { projectId, arcId, ...patch } = request as unknown as Request<{ arcId: string }> &
        Record<string, unknown>;
      return new WritingArcService(db).update(projectId, arcId, patch);
    },
  );
  registrar.handle(
    C.ARC_DELETE,
    { required: { arcId: id } },
    { write: write(C.ARC_DELETE) },
    ({ request, db }) => {
      const r = request as unknown as Request<{ arcId: string }>;
      new WritingArcService(db).delete(r.projectId, r.arcId);
      return removed;
    },
  );

  // ---- notes ----
  registrar.handle(
    C.NOTE_LIST,
    { required: { storyId: id }, optional: { kind: NOTE_KIND, resolved: bool, ...ANCHORS } },
    { write: write(C.NOTE_LIST) },
    ({ request, db }) => {
      const { projectId, storyId, kind, resolved, ...anchor } = request as unknown as Request<{
        storyId: string;
        kind?: string;
        resolved?: boolean;
      }> &
        Record<string, string>;
      return {
        records: new WritingNoteService(db).list(projectId, storyId, { kind, resolved, anchor }),
      };
    },
  );
  registrar.handle(
    C.NOTE_CREATE,
    {
      required: { storyId: id, kind: NOTE_KIND },
      optional: { title: SHORT, body: text(60_000), ...ANCHORS },
    },
    { write: write(C.NOTE_CREATE) },
    ({ request, db }) => {
      const { projectId, storyId, kind, title, body, ...anchor } = request as unknown as Request<{
        storyId: string;
        kind: string;
        title?: string | null;
        body?: string;
      }> &
        Record<string, string>;
      return new WritingNoteService(db).create(projectId, storyId, { kind, title, body, anchor });
    },
  );
  registrar.handle(
    C.NOTE_UPDATE,
    {
      required: { noteId: id },
      optional: { title: SHORT, body: text(60_000), resolved: bool },
    },
    { write: write(C.NOTE_UPDATE) },
    ({ request, db }) => {
      const { projectId, noteId, ...patch } = request as unknown as Request<{ noteId: string }> &
        Record<string, unknown>;
      return new WritingNoteService(db).update(projectId, noteId, patch);
    },
  );
  registrar.handle(
    C.NOTE_DELETE,
    { required: { noteId: id } },
    { write: write(C.NOTE_DELETE) },
    ({ request, db }) => {
      const r = request as unknown as Request<{ noteId: string }>;
      new WritingNoteService(db).delete(r.projectId, r.noteId);
      return removed;
    },
  );
  registrar.handle(
    C.NOTE_ATTACH_ASSET,
    {
      required: { noteId: id, assetId: id },
      optional: { role: oneOf(['REFERENCE', 'ATTACHMENT']) },
    },
    { write: write(C.NOTE_ATTACH_ASSET) },
    ({ request, db }) => {
      const r = request as unknown as Request<{ noteId: string; assetId: string; role?: string }>;
      return new WritingNoteService(db).attachAsset(r.projectId, r.noteId, r.assetId, r.role);
    },
  );
  registrar.handle(
    C.NOTE_DETACH_ASSET,
    { required: { referenceId: id } },
    { write: write(C.NOTE_DETACH_ASSET) },
    ({ request, db }) => {
      const r = request as unknown as Request<{ referenceId: string }>;
      return new WritingNoteService(db).detachAsset(r.projectId, r.referenceId);
    },
  );

  // ---- overview (computed) ----
  registrar.handle(
    C.OVERVIEW_GET,
    { required: { storyId: id } },
    { write: write(C.OVERVIEW_GET) },
    ({ request, db }) => {
      const r = request as unknown as Request<{ storyId: string }>;
      return new WritingOverviewService(db).get(r.projectId, r.storyId);
    },
  );

  return () => registrar.dispose();
}
