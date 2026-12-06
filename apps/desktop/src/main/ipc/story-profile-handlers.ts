/**
 * Story profile IPC handlers — Pre-M14 G-11.
 *
 * Thin handlers over StoryProfileService. Sender, open-Project, project-id and read-only checks
 * plus exact request schemas come from the shared project-scoped registrar.
 */

import {
  StoryCastService,
  StoryProfileService,
  type StoryProfileFields,
} from '@hairuibo/story-engine';
import { STORY_PROFILE_CHANNELS as C, STORY_PROFILE_WRITE_CHANNELS } from '@hairuibo/ipc-contracts';
import { id, int, nullable, text } from './request-schema';
import { castWorkLocalCharacter, localCastCollection } from './work-local-cast';
import {
  createProjectScopedRegistrar,
  defaultProjectScopedDeps,
  type ProjectScopedDeps,
} from './project-scoped-ipc';

/** Register the story profile channels. Returns a disposer (tests). */
export function registerStoryProfileHandlers(
  deps: ProjectScopedDeps = defaultProjectScopedDeps(),
): () => void {
  const registrar = createProjectScopedRegistrar(deps);
  const write = (channel: string): boolean => STORY_PROFILE_WRITE_CHANNELS.includes(channel);

  registrar.handle(
    C.GET,
    { required: { storyId: id } },
    { write: write(C.GET) },
    ({ request, db }) => {
      const r = request as unknown as { projectId: string; storyId: string };
      return new StoryProfileService(db).getStoryProfile(r.projectId, r.storyId);
    },
  );

  registrar.handle(
    C.SET,
    {
      required: { storyId: id },
      optional: {
        theme: nullable(text(5000)),
        coreConflict: nullable(text(5000)),
        targetDurationMinutes: nullable(int(0, 1_000_000)),
        targetEpisodeCount: nullable(int(0, 1_000_000)),
        targetAudience: nullable(text(1000)),
      },
    },
    { write: write(C.SET) },
    ({ request, db }) => {
      const { projectId, storyId, ...fields } = request as unknown as {
        projectId: string;
        storyId: string;
      } & StoryProfileFields;
      return new StoryProfileService(db).setStoryProfile(projectId, storyId, fields);
    },
  );

  registrar.handle(
    C.SCENE_PURPOSE_GET,
    { required: { sceneId: id } },
    { write: write(C.SCENE_PURPOSE_GET) },
    ({ request, db }) => {
      const r = request as unknown as { projectId: string; sceneId: string };
      return new StoryProfileService(db).getScenePurpose(r.projectId, r.sceneId);
    },
  );

  registrar.handle(
    C.SCENE_PURPOSE_SET,
    { required: { sceneId: id, purpose: nullable(text(5000)) } },
    { write: write(C.SCENE_PURPOSE_SET) },
    ({ request, db }) => {
      const r = request as unknown as {
        projectId: string;
        sceneId: string;
        purpose: string | null;
      };
      return new StoryProfileService(db).setScenePurpose(r.projectId, r.sceneId, r.purpose);
    },
  );

  registrar.handle(
    C.BEAT_TITLE_LIST,
    { required: { sceneId: id } },
    { write: write(C.BEAT_TITLE_LIST) },
    ({ request, db }) => {
      const r = request as unknown as { projectId: string; sceneId: string };
      return { records: new StoryProfileService(db).listBeatTitles(r.projectId, r.sceneId) };
    },
  );

  registrar.handle(
    C.BEAT_TITLE_SET,
    { required: { beatId: id, title: nullable(text(5000)) } },
    { write: write(C.BEAT_TITLE_SET) },
    ({ request, db }) => {
      const r = request as unknown as { projectId: string; beatId: string; title: string | null };
      return new StoryProfileService(db).setBeatTitle(r.projectId, r.beatId, r.title);
    },
  );

  registrar.handle(
    C.CAST_LIST,
    { required: { storyId: id } },
    { write: write(C.CAST_LIST) },
    ({ request, db, project }) => {
      const r = request as unknown as { projectId: string; storyId: string };
      return {
        records: new StoryCastService(db).list(r.projectId, r.storyId, {
          syncBoundCollection: !project.readOnly,
        }),
      };
    },
  );

  registrar.handle(
    C.CAST_ADD,
    {
      required: { storyId: id, characterId: id },
      optional: { positioning: nullable(text(5000)), goal: nullable(text(5000)) },
    },
    { write: write(C.CAST_ADD) },
    ({ request, db }) => {
      const r = request as unknown as {
        projectId: string;
        storyId: string;
        characterId: string;
        positioning?: string | null;
        goal?: string | null;
      };
      const fields = {
        ...(r.positioning !== undefined ? { positioning: r.positioning } : {}),
        ...(r.goal !== undefined ? { goal: r.goal } : {}),
      };
      const cast = new StoryCastService(db);
      const collection = localCastCollection(db, r.projectId, r.storyId, r.characterId);
      if (!collection) return cast.add(r.projectId, r.storyId, r.characterId, fields);
      const local = castWorkLocalCharacter(db, r.projectId, r.storyId, collection, r.characterId, fields);
      return cast.list(r.projectId, r.storyId).find(({ characterId }) => characterId === local.characterId)!;
    },
  );

  registrar.handle(
    C.CAST_UPDATE,
    {
      required: { castId: id },
      optional: { positioning: nullable(text(5000)), goal: nullable(text(5000)) },
    },
    { write: write(C.CAST_UPDATE) },
    ({ request, db }) => {
      const r = request as unknown as {
        projectId: string;
        castId: string;
        positioning?: string | null;
        goal?: string | null;
      };
      return new StoryCastService(db).update(r.projectId, r.castId, {
        ...(r.positioning !== undefined ? { positioning: r.positioning } : {}),
        ...(r.goal !== undefined ? { goal: r.goal } : {}),
      });
    },
  );

  registrar.handle(
    C.CAST_REMOVE,
    { required: { castId: id } },
    { write: write(C.CAST_REMOVE) },
    ({ request, db }) => {
      const r = request as unknown as { projectId: string; castId: string };
      new StoryCastService(db).remove(r.projectId, r.castId);
      return { removed: true };
    },
  );

  return () => registrar.dispose();
}
