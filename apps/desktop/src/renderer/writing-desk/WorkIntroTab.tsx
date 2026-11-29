/**
 * 作品简介 tab of the 写作台 — the SAME page the 作品集 shows under 作品总览 › 作品简介 (see
 * work-intro/WorkIntroPage.tsx): one component, one stored copy of the data. The 写作台 supplies its own save
 * indicator and its `renameWork` (which keeps the bound 角色库合集 and 作品集作品 in step). It is already the
 * writing desk, so the page's 在写作台修改 button is not offered here.
 */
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
