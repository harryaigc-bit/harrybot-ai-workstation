/** The eight Writing Desk tabs in the approved order (ids match the device workspace-state contract). */
import type { WritingWorkspaceTabDto } from '@hairuibo/ipc-contracts';

export type WritingTabId = WritingWorkspaceTabDto;

export const WRITING_TABS: readonly { readonly id: WritingTabId; readonly label: string }[] = [
  { id: 'story', label: '作品简介' },
  { id: 'outline', label: '大纲' },
  { id: 'script', label: '剧本' },
  { id: 'cast', label: '人物' },
  { id: 'world', label: '世界观' },
  { id: 'assets', label: '资料' },
  { id: 'timeline', label: '时间线' },
  { id: 'analysis', label: '统计' },
];

export const DEFAULT_WRITING_TAB: WritingTabId = 'story';

export function isWritingTab(value: unknown): value is WritingTabId {
  return WRITING_TABS.some((tab) => tab.id === value);
}

/** Category labels of a work (the category is `null` until the first, final choice). */
export const CATEGORY_LABELS = { MOVIE: '电影', SHORT_DRAMA: '短剧' } as const;
