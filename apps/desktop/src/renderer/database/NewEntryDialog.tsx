/**
 * 新增条目 for the generic libraries: asks for a name, creates the entry in the open category and opens it. A category
 * the package brings has no counterpart among the user's own categories yet: the missing levels are created first (same
 * names, same place in the tree), so the entry sits in the same category as the package's.
 */
import { TextPromptDialog } from '../shell/DialogKit';
import { describeIpcError } from '../shell/ipc-error';
import { useDatabase } from './DatabaseProvider';
import { LIBRARY_BY_KEY } from './library-meta';
import { useReferenceLibrary } from './reference/ReferenceLibraryProvider';

export function NewEntryDialog(): React.ReactElement | null {
  const db = useDatabase();
  const ref = useReferenceLibrary();
  const { nav } = db;
  const library = nav.key === null ? undefined : LIBRARY_BY_KEY.get(nav.key);
  if (!db.newEntryOpen || library === undefined || nav.key === null) return null;
  const libraryKey = nav.key;
  const unified =
    ref.status?.state === 'ready' && ref.tree?.id === libraryKey && nav.group !== 'project';
  /** The user's category for the open category path (created level by level when it does not exist yet). */
  const categoryFor = async (): Promise<string | null> => {
    const tree = ref.tree;
    if (!unified || tree === null) return nav.categoryPath[nav.categoryPath.length - 1] ?? null;
    let parentId: string | null = null;
    let level = tree.categories;
    for (const name of ref.nav.category) {
      const node = level.find((item) => item.name === name);
      parentId =
        node?.localCategoryId ??
        (
          await window.hairuiboAPI.createLibraryCategory({
            libraryKey,
            ...(parentId !== null ? { parentId } : {}),
            name,
          })
        ).id;
      level = node?.children ?? [];
    }
    return parentId;
  };
  return (
    <TextPromptDialog
      title={`新增${library.name.replace('库', '')}条目`}
      label="条目名称"
      okLabel="添加"
      maxLength={100}
      validate={(value) =>
        value === ''
          ? '请填写条目名称。'
          : [...value].length > 100
            ? '条目名称最多 100 个字符。'
            : null
      }
      onSubmit={async (name) => {
        const created = await categoryFor()
          .then((categoryId) =>
            window.hairuiboAPI.createLibraryEntry({ libraryKey, categoryId, name }),
          )
          .catch((error: unknown) => {
            throw new Error(describeIpcError(error), { cause: error });
          });
        await db.reload();
        db.go({ ...nav, selected: created.id });
      }}
      onClose={() => db.setNewEntryOpen(false)}
    />
  );
}
