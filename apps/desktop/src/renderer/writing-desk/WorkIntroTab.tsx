import type { WorkDto } from '@hairuibo/ipc-contracts';
import { WorkIntroPage } from '../work-intro/WorkIntroPage';
import { useWritingDesk } from './WritingDeskProvider';
export function WorkIntroTab({ work }: { readonly work: WorkDto }): React.ReactElement {
  const { projectId, readOnly, trackSave, renameWork } = useWritingDesk();
  return (
    <WorkIntroPage
      host="writing"
      projectId={projectId}
      storyId={work.storyId}
      category={work.category}
      readOnly={readOnly}
      trackSave={trackSave}
      renameWork={(title) => renameWork(work.storyId, title)}
    />
  );
}
