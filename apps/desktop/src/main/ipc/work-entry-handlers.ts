/**
 * 数据库 › 作品集 IPC handlers (M14): the work registry shared with the 写作台 / 作品集 / 角色库 (`bind-work`) and the
 * entries a work owns in the professional libraries. Thin handlers over WorkEntryService; sender, open-Project,
 * project-id and read-only checks plus exact request schemas come from the shared project-scoped registrar. The
 * service validates the content (lengths, names, category depth).
 */
import { WorkEntryService, WORK_ENTRY_LIBRARIES } from '@hairuibo/portfolio-production';
import type { WorkEntryInput, WorkEntryLibrary } from '@hairuibo/portfolio-production';
import { WORK_ENTRY_CHANNELS as C, WORK_ENTRY_WRITE_CHANNELS } from '@hairuibo/ipc-contracts';
import { id, int, oneOf, str, text, type FieldCheck } from './request-schema';
import {
  createProjectScopedRegistrar,
  defaultProjectScopedDeps,
  type ProjectScopedDeps,
} from './project-scoped-ipc';

const library = oneOf(WORK_ENTRY_LIBRARIES);

const stringArray = (label: string, max: number): FieldCheck => ({
  label,
  test: (value) =>
    Array.isArray(value) &&
    value.length <= max &&
    (value as unknown[]).every((part) => typeof part === 'string' && part.length <= 200),
});

/** `{ name, categoryPath?, description?, fields?, tags? }` — shapes only; the service checks the content. */
const entryInput: FieldCheck = {
  label: '条目内容',
  test: (value) => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const record = value as Record<string, unknown>;
    const allowed = new Set(['name', 'categoryPath', 'description', 'fields', 'tags']);
    if (!Object.keys(record).every((key) => allowed.has(key))) return false;
    if (typeof record['name'] !== 'string' || record['name'].length > 400) return false;
    const description = record['description'];
    if (description !== undefined && description !== null && typeof description !== 'string')
      return false;
    for (const key of ['categoryPath', 'tags'])
      if (record[key] !== undefined && !stringArray(key, 30).test(record[key])) return false;
    const fields = record['fields'];
    if (fields !== undefined) {
      if (typeof fields !== 'object' || fields === null || Array.isArray(fields)) return false;
      if (!Object.values(fields).every((item) => typeof item === 'string')) return false;
    }
    return true;
  },
};

/** Register the work-entry channels. Returns a disposer (tests). */
export function registerWorkEntryHandlers(
  deps: ProjectScopedDeps = defaultProjectScopedDeps(),
): () => void {
  const registrar = createProjectScopedRegistrar(deps);
  const write = (channel: string): boolean => WORK_ENTRY_WRITE_CHANNELS.includes(channel);

  registrar.handle(
    C.BIND_WORK,
    { required: { title: text(5000) }, optional: { category: oneOf(['MOVIE', 'SHORT_DRAMA']) } },
    { write: write(C.BIND_WORK) },
    ({ request, db }) => {
      const r = request as unknown as {
        projectId: string;
        title: string;
        category?: 'MOVIE' | 'SHORT_DRAMA';
      };
      return new WorkEntryService(db).bindWork(r.projectId, r.title, r.category);
    },
  );

  registrar.handle(
    C.LIST,
    {
      required: { workId: id, libraryKey: library },
      optional: {
        categoryPath: stringArray('分类路径', 3),
        query: str(200),
        limit: int(1, 100),
        offset: int(0, 1_000_000),
      },
    },
    { write: false },
    ({ request, db }) => {
      const r = request as unknown as {
        projectId: string;
        workId: string;
        libraryKey: WorkEntryLibrary;
        categoryPath?: string[];
        query?: string;
        limit?: number;
        offset?: number;
      };
      return new WorkEntryService(db).list({
        projectId: r.projectId,
        workId: r.workId,
        libraryKey: r.libraryKey,
        ...(r.categoryPath !== undefined ? { categoryPath: r.categoryPath } : {}),
        ...(r.query !== undefined ? { query: r.query } : {}),
        ...(r.limit !== undefined ? { limit: r.limit } : {}),
        ...(r.offset !== undefined ? { offset: r.offset } : {}),
      });
    },
  );

  registrar.handle(
    C.COUNTS,
    { required: { libraryKey: library } },
    { write: false },
    ({ request, db }) => {
      const r = request as unknown as { projectId: string; libraryKey: WorkEntryLibrary };
      return { counts: new WorkEntryService(db).counts(r.projectId, r.libraryKey) };
    },
  );

  registrar.handle(C.GET, { required: { entryId: id } }, { write: false }, ({ request, db }) => {
    const r = request as unknown as { projectId: string; entryId: string };
    return new WorkEntryService(db).get(r.projectId, r.entryId);
  });

  registrar.handle(
    C.CREATE,
    { required: { workId: id, libraryKey: library, entry: entryInput } },
    { write: write(C.CREATE) },
    ({ request, db }) => {
      const r = request as unknown as {
        projectId: string;
        workId: string;
        libraryKey: WorkEntryLibrary;
        entry: WorkEntryInput;
      };
      return new WorkEntryService(db).create(r.projectId, r.workId, r.libraryKey, r.entry);
    },
  );

  registrar.handle(
    C.UPDATE,
    { required: { entryId: id, entry: entryInput } },
    { write: write(C.UPDATE) },
    ({ request, db }) => {
      const r = request as unknown as { projectId: string; entryId: string; entry: WorkEntryInput };
      return new WorkEntryService(db).update(r.projectId, r.entryId, r.entry);
    },
  );

  registrar.handle(
    C.DELETE,
    { required: { entryId: id } },
    { write: write(C.DELETE) },
    ({ request, db }) => {
      const r = request as unknown as { projectId: string; entryId: string };
      new WorkEntryService(db).delete(r.projectId, r.entryId);
      return {};
    },
  );

  return () => registrar.dispose();
}
