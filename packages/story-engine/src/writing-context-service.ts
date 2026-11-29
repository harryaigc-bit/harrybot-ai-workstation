/**
 * Writing Desk — read-only story context for Director Core (Pre-M14 DEC-01 + G-11)
 *
 * A typed, deterministic projection of one 作品 with the provenance of every item. It is the
 * integration BOUNDARY: it writes nothing, calls no model and imports no sealed Director Core /
 * prompt package. The sealed M09 fact bridge keeps reading the screenplay text itself; this
 * projection supplies the story-level facts around it (profile, outline, cast, relations, world,
 * events, arc points, notes) so a future adapter can map them to the Core input.
 *
 * Provenance:
 *   CANONICAL_FACT  author-owned story data (profile, outline, cast, relations) and every world
 *                   entry / event / arc point whose status is CANONICAL (author-confirmed)
 *   DRAFT_CONTENT   status DRAFT (only with includeDrafts)
 *   USER_NOTE       a note written by the author (only with includeNotes)
 *   ANALYSIS_RESULT a saved ANALYSIS note (only with includeNotes)
 *   AI_SUGGESTION   an unconfirmed record or note produced by a model (only with includeSuggestions);
 *                   it never appears as CANONICAL_FACT until the author confirmed it
 * SUPERSEDED records are history, not context, and are never included.
 */

import { createHash } from 'node:crypto';
import type Database from 'better-sqlite3';
import { CharacterRelationService } from '@hairuibo/character-core';
import { StoryCastService } from './story-cast-service';
import { StoryProfileService } from './story-profile-service';
import { requireLiveStory } from './writing-desk-common';
import { WritingArcService } from './writing-arc-service';
import { WritingEventService } from './writing-event-service';
import { WritingNoteService } from './writing-note-service';
import { WritingWorldService } from './writing-world-service';

export const WRITING_CONTEXT_SCHEMA = 'hairuibo-writing-desk-context/1';

export type ContextProvenance =
  'CANONICAL_FACT' | 'DRAFT_CONTENT' | 'USER_NOTE' | 'ANALYSIS_RESULT' | 'AI_SUGGESTION';

export interface ContextItem<T> {
  readonly provenance: ContextProvenance;
  readonly source: { readonly entity: string; readonly id: string; readonly updatedAt: string };
  readonly data: T;
}

export interface WritingContextOptions {
  readonly includeDrafts?: boolean;
  readonly includeSuggestions?: boolean;
  readonly includeNotes?: boolean;
}

export interface WritingDeskStoryContext {
  readonly schemaVersion: typeof WRITING_CONTEXT_SCHEMA;
  readonly projectId: string;
  readonly storyId: string;
  /** From the 作品 link; null when the work has no bound category record. */
  readonly workCategory: 'MOVIE' | 'SHORT_DRAMA' | null;
  readonly story: ContextItem<Record<string, unknown>>;
  readonly outline: readonly ContextItem<Record<string, unknown>>[];
  readonly cast: readonly ContextItem<Record<string, unknown>>[];
  readonly relations: readonly ContextItem<Record<string, unknown>>[];
  readonly world: readonly ContextItem<Record<string, unknown>>[];
  readonly events: readonly ContextItem<Record<string, unknown>>[];
  readonly arcPoints: readonly ContextItem<Record<string, unknown>>[];
  readonly notes: readonly ContextItem<Record<string, unknown>>[];
  /** Screenplay documents of the story (text is read through the Screenplay Engine). */
  readonly scriptDocuments: readonly ContextItem<Record<string, unknown>>[];
  readonly gaps: readonly string[];
  /** SHA-256 of the canonical content (data, source ids and provenance; not timestamps). */
  readonly fingerprint: string;
}

interface Classifiable {
  readonly status: 'CANONICAL' | 'DRAFT' | 'SUPERSEDED';
  readonly origin: 'USER' | 'IMPORTED' | 'AI_SUGGESTION';
}

function classify(item: Classifiable, options: WritingContextOptions): ContextProvenance | null {
  if (item.status === 'SUPERSEDED') return null;
  if (item.status === 'CANONICAL') return 'CANONICAL_FACT';
  if (item.origin === 'AI_SUGGESTION')
    return options.includeSuggestions === true ? 'AI_SUGGESTION' : null;
  return options.includeDrafts === true ? 'DRAFT_CONTENT' : null;
}

function item<T extends object>(
  provenance: ContextProvenance,
  entity: string,
  id: string,
  updatedAt: string,
  data: T,
): ContextItem<Record<string, unknown>> {
  return { provenance, source: { entity, id, updatedAt }, data: data as Record<string, unknown> };
}

export class WritingDeskContextService {
  constructor(private readonly db: Database.Database) {}

  build(
    projectId: string,
    storyId: string,
    options: WritingContextOptions = {},
  ): WritingDeskStoryContext {
    requireLiveStory(this.db, projectId, storyId);
    const db = this.db;
    const gaps: string[] = [];

    const storyRow = db
      .prepare(
        'SELECT title, logline, synopsis, genre, tone, updated_at FROM t_story WHERE id = ? AND project_id = ?',
      )
      .get(storyId, projectId) as {
      title: string;
      logline: string | null;
      synopsis: string | null;
      genre: string | null;
      tone: string | null;
      updated_at: string;
    };
    const profile = new StoryProfileService(db).getStoryProfile(projectId, storyId);
    const story = item('CANONICAL_FACT', 'STORY', storyId, storyRow.updated_at, {
      title: storyRow.title,
      logline: storyRow.logline,
      synopsis: storyRow.synopsis,
      genre: storyRow.genre,
      tone: storyRow.tone,
      theme: profile.theme,
      coreConflict: profile.coreConflict,
      targetDurationMinutes: profile.targetDurationMinutes,
      targetEpisodeCount: profile.targetEpisodeCount,
      targetAudience: profile.targetAudience,
    });
    const link = db
      .prepare('SELECT category FROM t_work_link WHERE story_id = ? AND project_id = ?')
      .get(storyId, projectId) as { category: 'MOVIE' | 'SHORT_DRAMA' } | undefined;
    if (link === undefined) gaps.push('WORK_CATEGORY_NOT_LINKED');

    // ---- outline (act → sequence → scene → beat, in outline order) ----
    const outline: ContextItem<Record<string, unknown>>[] = [];
    const acts = db
      .prepare(
        `SELECT id, title, summary, updated_at FROM t_story_act WHERE story_id = ? AND project_id = ? AND deleted_at IS NULL
         ORDER BY sort_order ASC, rowid ASC`,
      )
      .all(storyId, projectId) as Array<{
      id: string;
      title: string | null;
      summary: string | null;
      updated_at: string;
    }>;
    const profileService = new StoryProfileService(db);
    for (const [actIndex, act] of acts.entries()) {
      outline.push(
        item('CANONICAL_FACT', 'ACT', act.id, act.updated_at, {
          type: 'ACT',
          order: actIndex + 1,
          title: act.title,
          summary: act.summary,
        }),
      );
      const sequences = db
        .prepare(
          `SELECT id, title, summary, updated_at FROM t_story_sequence WHERE act_id = ? AND deleted_at IS NULL
           ORDER BY sort_order ASC, rowid ASC`,
        )
        .all(act.id) as Array<{
        id: string;
        title: string | null;
        summary: string | null;
        updated_at: string;
      }>;
      for (const [sequenceIndex, sequence] of sequences.entries()) {
        outline.push(
          item('CANONICAL_FACT', 'SEQUENCE', sequence.id, sequence.updated_at, {
            type: 'SEQUENCE',
            parentId: act.id,
            order: sequenceIndex + 1,
            title: sequence.title,
            summary: sequence.summary,
          }),
        );
        const scenes = db
          .prepare(
            `SELECT id, title, location, time_of_day, summary, updated_at FROM t_story_scene
             WHERE sequence_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, rowid ASC`,
          )
          .all(sequence.id) as Array<{
          id: string;
          title: string | null;
          location: string | null;
          time_of_day: string | null;
          summary: string | null;
          updated_at: string;
        }>;
        for (const [sceneIndex, scene] of scenes.entries()) {
          outline.push(
            item('CANONICAL_FACT', 'SCENE', scene.id, scene.updated_at, {
              type: 'SCENE',
              parentId: sequence.id,
              order: sceneIndex + 1,
              title: scene.title,
              location: scene.location,
              timeOfDay: scene.time_of_day,
              summary: scene.summary,
              purpose: profileService.getScenePurpose(projectId, scene.id).purpose,
            }),
          );
          const titles = new Map(
            profileService
              .listBeatTitles(projectId, scene.id)
              .map((beat) => [beat.beatId, beat.title]),
          );
          const beats = db
            .prepare(
              `SELECT id, beat_type, content, updated_at FROM t_story_beat WHERE scene_id = ? AND deleted_at IS NULL
               ORDER BY sort_order ASC, rowid ASC`,
            )
            .all(scene.id) as Array<{
            id: string;
            beat_type: string;
            content: string | null;
            updated_at: string;
          }>;
          for (const [beatIndex, beat] of beats.entries()) {
            outline.push(
              item('CANONICAL_FACT', 'BEAT', beat.id, beat.updated_at, {
                type: 'BEAT',
                parentId: scene.id,
                order: beatIndex + 1,
                beatType: beat.beat_type,
                title: titles.get(beat.id) ?? null,
                content: beat.content,
              }),
            );
          }
        }
      }
    }
    if (outline.length === 0) gaps.push('OUTLINE_EMPTY');

    // ---- cast and relations ----
    const cast = new StoryCastService(db).list(projectId, storyId);
    const castItems = cast.map((member) =>
      item('CANONICAL_FACT', 'CAST_MEMBER', member.id, member.updatedAt, {
        characterId: member.characterId,
        name: member.name,
        roleLabel: member.roleLabel,
        positioning: member.positioning,
        goal: member.goal,
        sceneIds: member.scenes.map((scene) => scene.sceneId),
      }),
    );
    const castIds = new Set(cast.map((member) => member.characterId));
    const relationItems = new CharacterRelationService(db)
      .listForProject(projectId)
      .filter(
        (relation) => castIds.has(relation.fromCharacterId) && castIds.has(relation.toCharacterId),
      )
      .map((relation) =>
        item('CANONICAL_FACT', 'CHARACTER_RELATION', relation.id, relation.updatedAt, {
          fromCharacterId: relation.fromCharacterId,
          toCharacterId: relation.toCharacterId,
          label: relation.label,
          tone: relation.tone,
          note: relation.note,
        }),
      );

    // ---- world, events, arc points (canon status decides the provenance) ----
    const world: ContextItem<Record<string, unknown>>[] = [];
    for (const entry of new WritingWorldService(db).list(projectId, storyId)) {
      const provenance = classify(entry, options);
      if (provenance === null) continue;
      world.push(
        item(provenance, 'WORLD_ENTRY', entry.id, entry.updatedAt, {
          kind: entry.kind,
          title: entry.title,
          body: entry.body,
          subtype: entry.subtype,
          status: entry.status,
          origin: entry.origin,
          links: entry.links.map((link) => ({
            characterId: link.characterId,
            locationId: link.locationId,
            role: link.role,
          })),
        }),
      );
    }
    const events: ContextItem<Record<string, unknown>>[] = [];
    for (const event of new WritingEventService(db).list(projectId, storyId)) {
      const provenance = classify(event, options);
      if (provenance === null) continue;
      events.push(
        item(provenance, 'STORY_EVENT', event.id, event.updatedAt, {
          title: event.title,
          description: event.description,
          consequences: event.consequences,
          timeLabel: event.timeLabel,
          chronoOrder: event.chronoOrder,
          narrativeOrder: event.narrativeOrder,
          status: event.status,
          origin: event.origin,
          sceneIds: event.links.flatMap((link) => (link.sceneId === null ? [] : [link.sceneId])),
          beatIds: event.links.flatMap((link) => (link.beatId === null ? [] : [link.beatId])),
          characterIds: event.links.flatMap((link) =>
            link.characterId === null ? [] : [link.characterId],
          ),
        }),
      );
    }
    const arcPoints: ContextItem<Record<string, unknown>>[] = [];
    for (const arc of new WritingArcService(db).list(projectId, storyId)) {
      const provenance = classify(arc, options);
      if (provenance === null) continue;
      arcPoints.push(
        item(provenance, 'ARC_POINT', arc.id, arc.updatedAt, {
          characterId: arc.characterId,
          dimension: arc.dimension,
          label: arc.label,
          description: arc.description,
          ordinal: arc.ordinal,
          eventId: arc.eventId,
          sceneId: arc.sceneId,
          narrativeOrder: arc.narrativeOrder,
          relationId: arc.relationId,
          characterStateId: arc.characterStateId,
          status: arc.status,
          origin: arc.origin,
        }),
      );
    }

    // ---- notes (never canon) ----
    const notes: ContextItem<Record<string, unknown>>[] = [];
    if (options.includeNotes === true) {
      for (const note of new WritingNoteService(db).list(projectId, storyId)) {
        let provenance: ContextProvenance;
        if (note.origin === 'AI_SUGGESTION') {
          if (options.includeSuggestions !== true) continue;
          provenance = 'AI_SUGGESTION';
        } else {
          provenance = note.kind === 'ANALYSIS' ? 'ANALYSIS_RESULT' : 'USER_NOTE';
        }
        notes.push(
          item(provenance, 'NOTE', note.id, note.updatedAt, {
            kind: note.kind,
            title: note.title,
            body: note.body,
            anchorType: note.anchorType,
            anchorId: note.anchorId,
            resolved: note.resolvedAt !== null,
            assetIds: note.attachments.map((attachment) => attachment.assetId),
          }),
        );
      }
    }

    // ---- screenplay documents (ids and versions only) ----
    const documents = db
      .prepare(
        `SELECT id, title, document_type, content_version, updated_at FROM t_script_document
         WHERE project_id = ? AND story_id = ? AND status <> 'DELETED' ORDER BY created_at ASC, rowid ASC`,
      )
      .all(projectId, storyId) as Array<{
      id: string;
      title: string;
      document_type: string;
      content_version: number;
      updated_at: string;
    }>;
    if (documents.length === 0) gaps.push('SCRIPT_DOCUMENT_MISSING');
    const scriptDocuments = documents.map((document) =>
      item('CANONICAL_FACT', 'SCRIPT_DOCUMENT', document.id, document.updated_at, {
        title: document.title,
        documentType: document.document_type,
        contentVersion: document.content_version,
      }),
    );

    const body = {
      schemaVersion: WRITING_CONTEXT_SCHEMA,
      projectId,
      storyId,
      workCategory: link?.category ?? null,
      story,
      outline,
      cast: castItems,
      relations: relationItems,
      world,
      events,
      arcPoints,
      notes,
      scriptDocuments,
    };
    const stable = JSON.stringify(body, (key, value: unknown) =>
      key === 'updatedAt' ? undefined : value,
    );
    return {
      ...body,
      schemaVersion: WRITING_CONTEXT_SCHEMA,
      gaps,
      fingerprint: createHash('sha256').update(stable).digest('hex'),
    };
  }
}
