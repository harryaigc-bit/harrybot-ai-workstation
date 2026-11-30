import type { LibraryKeyDto } from '@hairuibo/ipc-contracts';
import { FormDialog } from '../shell/DialogKit';
import { useFeedback } from '../shell/FeedbackProvider';
import { useDatabase } from './DatabaseProvider';
import { fieldText } from './field-text';
import { LIBRARY_BY_KEY } from './library-meta';

export function CopyToWorkDialog({
  libraryKey,
  entryId,
  name,
  description,
  categoryPath = [],
  fields,
  tags = [],
  onClose,
}: {
  readonly libraryKey: LibraryKeyDto;
  readonly entryId?: string;
  readonly name: string;
  readonly description: string | null;
  readonly categoryPath?: readonly string[];
  readonly fields: Readonly<Record<string, unknown>>;
  readonly tags?: readonly string[];
  readonly onClose: () => void;
}): React.ReactElement {
  const db = useDatabase();
  const { toast } = useFeedback();
  const options = db.works.map((work) => ({ value: work.storyId, label: work.title }));
  return (
    <FormDialog
      title="复制到作品"
      lead={name}
      fields={[{
        id: 'work',
        label: '目标作品',
        type: 'select',
        options: [{ value: '', label: '请选择作品' }, ...options],
      }]}
      okLabel="复制"
      check={(values) => options.some((option) => option.value === values['work'])
        ? null
        : '请选择目标作品。'}
      onSubmit={async (values) => {
        const workId = values['work'] ?? '';
        if (!db.projectId || db.readOnly || !options.some((option) => option.value === workId)) {
          throw new Error('当前项目或目标作品不可用。');
        }
        const copiedFields: Record<string, string> = {};
        for (const field of LIBRARY_BY_KEY.get(libraryKey)?.fields ?? []) {
          const value = fieldText(field, fields[field.key]);
          if (value) copiedFields[field.key] = value;
        }
        let summary = description;
        if (libraryKey === 'SCENE') {
          const scene = entryId
            ? (await window.hairuiboAPI.listGlobalSceneTemplates({})).find((item) => item.entryId === entryId)
            : undefined;
          summary = scene?.description ?? description;
          const sceneDescription = fields['sceneDescription'];
          const lightingNote = fields['lightingNote'];
          const promptDescription = fields['promptDescription'];
          for (const [key, value] of Object.entries({
            sceneDescription: scene?.architecture ?? sceneDescription ?? summary,
            lightingNote: scene?.baseEnvironmentJson ?? lightingNote,
            promptDescription: scene?.visualTraitsJson ?? promptDescription,
          })) {
            if (typeof value === 'string' && value.trim()) copiedFields[key] = value;
          }
        }
        const added = await window.hairuiboAPI.createWorkEntry({
          projectId: db.projectId,
          workId,
          libraryKey,
          entry: { name, description: summary, categoryPath, fields: copiedFields, tags },
        });
        db.go({ key: libraryKey, group: 'project', categoryPath: [], selected: added.id, workId });
        void db.reloadWorkCounts();
        toast('已复制到作品');
      }}
      onClose={onClose}
    />
  );
}
