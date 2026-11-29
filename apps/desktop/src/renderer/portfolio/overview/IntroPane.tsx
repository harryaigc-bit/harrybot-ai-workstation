/**
 * 作品简介 of the 作品总览 — the SAME page the 写作台 shows as its 作品简介 tab (work-intro/WorkIntroPage.tsx): one
 * component and one stored copy of the data, editable from here as well. This entrance supplies its own save tracker
 * (shown in the U3 top bar) and `renameWork`, and offers 在写作台修改, which opens that same page in the 写作台.
 */
import { emitStructureChanged } from '../../shell/structure-events';
import { WorkIntroPage } from '../../work-intro/WorkIntroPage';
import { useSaveTracker } from '../../work-intro/use-save-tracker';
import type { IntroSaveStatus } from '../../work-intro/use-save-tracker';
import { useEffect } from 'react';
import type { WorkCategoryDto } from '@hairuibo/ipc-contracts';

export function IntroPane({
  projectId,
  storyId,
  category,
  readOnly = false,
  onOpenWriting,
  onRenamed,
  onSaveStatus,
}: {
  readonly projectId: string;
  readonly storyId: string;
  readonly category?: WorkCategoryDto;
  readonly readOnly?: boolean;
  readonly onOpenWriting: () => void;
  /** The title changed here: the 作品集 re-reads the names it shows. */
  readonly onRenamed?: () => void;
  readonly onSaveStatus?: (status: IntroSaveStatus) => void;
}): React.ReactElement {
  const { status, trackSave } = useSaveTracker();
  useEffect(() => {
    onSaveStatus?.(status);
  }, [status, onSaveStatus]);
  return (
    <WorkIntroPage
      host="portfolio"
      projectId={projectId}
      storyId={storyId}
      category={category}
      readOnly={readOnly}
      trackSave={trackSave}
      onOpenWriting={onOpenWriting}
      renameWork={async (title) => {
        await trackSave(window.hairuiboAPI.renameWork({ projectId, storyId, title }));
        onRenamed?.();
        // the 写作台 and the 角色库 read the new name at once
        emitStructureChanged({ projectId, storyId, scope: 'work', source: 'portfolio' });
      }}
    />
  );
}
