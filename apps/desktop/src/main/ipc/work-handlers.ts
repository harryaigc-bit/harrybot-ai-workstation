import { WorkLinkService } from '@hairuibo/portfolio-production';
import { WORK_CHANNELS as C, WORK_WRITE_CHANNELS } from '@hairuibo/ipc-contracts';
import { HairuiboError, STORY_ERROR_CODES } from '@hairuibo/error-codes';
import { bool, id, oneOf, text } from './request-schema';
import {
  createProjectScopedRegistrar,
  defaultProjectScopedDeps,
  type ProjectScopedDeps,
} from './project-scoped-ipc';
export function registerWorkHandlers(
  deps: ProjectScopedDeps = defaultProjectScopedDeps(),
): () => void {
  const registrar = createProjectScopedRegistrar(deps);
  const write = (channel: string): boolean => WORK_WRITE_CHANNELS.includes(channel);
  registrar.handle(C.LIST, {}, { write: write(C.LIST) }, ({ request, db }) => {
    const r = request as unknown as { projectId: string };
    return { records: new WorkLinkService(db).list(r.projectId) };
  });
  registrar.handle(
    C.CREATE,
    { required: { title: text(5000) }, optional: { category: oneOf(['MOVIE', 'SHORT_DRAMA']) } },
    { write: write(C.CREATE) },
    ({ request, db }) => {
      const r = request as unknown as { projectId: string; title: string; category?: string };
      const works = new WorkLinkService(db);
      return r.category === undefined
        ? works.create(r.projectId, r.title)
        : works.createWithCategory(r.projectId, r.title, r.category);
    },
  );
  registrar.handle(
    C.SET_CATEGORY,
    { required: { storyId: id, category: oneOf(['MOVIE', 'SHORT_DRAMA']) } },
    { write: write(C.SET_CATEGORY) },
    ({ request, db }) => {
      const r = request as unknown as { projectId: string; storyId: string; category: string };
      return new WorkLinkService(db).setCategory(r.projectId, r.storyId, r.category);
    },
  );
  registrar.handle(
    C.RENAME,
    { required: { storyId: id, title: text(5000) } },
    { write: write(C.RENAME) },
    ({ request, db }) => {
      const r = request as unknown as { projectId: string; storyId: string; title: string };
      return new WorkLinkService(db).rename(r.projectId, r.storyId, r.title);
    },
  );
  registrar.handle(
    C.DELETE_CHECK,
    { required: { storyId: id } },
    { write: false },
    ({ request, db }) => {
      const r = request as unknown as { projectId: string; storyId: string };
      return new WorkLinkService(db).assessDelete(r.projectId, r.storyId);
    },
  );
  registrar.handle(
    C.DELETE,
    { required: { storyId: id, acknowledgeImpact: bool } },
    { write: write(C.DELETE) },
    ({ request, db }) => {
      const r = request as unknown as {
        projectId: string;
        storyId: string;
        acknowledgeImpact: boolean;
      };
      if (r.acknowledgeImpact !== true)
        throw new HairuiboError(STORY_ERROR_CODES.WORK_DELETE_BLOCKED, '删除前需要先确认影响范围', {
          storyId: r.storyId,
        });
      return new WorkLinkService(db).deleteWork(r.projectId, r.storyId);
    },
  );
  return () => registrar.dispose();
}
