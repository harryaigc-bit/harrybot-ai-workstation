/** Text and small derivations of the unified panel (task lists, details, import steps). */
import type { ExecutionTaskView } from '@hairuibo/ipc-contracts';

export const WORK_KIND: Readonly<Record<string, string>> = { MOVIE: '电影', SHORT_DRAMA: '短剧' };
export const MEDIA_KIND: Readonly<Record<string, string>> = {
  IMAGE: '图片',
  VIDEO: '视频',
  AUDIO: '音频',
};

export const timeText = (value: string | null): string =>
  value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '—';

export const sizeText = (bytes: number): string =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;

/** The design's status chip class of each task status. */
export function statusClass(status: ExecutionTaskView['status']): string {
  switch (status) {
    case 'RUNNING':
      return 'run';
    case 'PROCESSING_OUTPUT':
      return 'out';
    case 'COMPLETED':
      return 'done';
    case 'FAILED':
      return 'fail';
    case 'CANCELLED':
      return 'cxl';
    default:
      return '';
  }
}

export function runtimeHint(task: ExecutionTaskView): string | null {
  if (task.status !== 'RUNNING') return null;
  if (task.runtime.phase === 'QUEUED')
    return task.runtime.queuePosition !== null
      ? `ComfyUI 排队中（前面还有 ${task.runtime.queuePosition} 个）`
      : 'ComfyUI 排队中';
  return task.runtime.phase === 'EXECUTING' ? 'ComfyUI 正在生成' : null;
}

export const ACTIVE_STATUSES: readonly string[] = ['COMPLETED', 'FAILED', 'CANCELLED'];
/** Tasks that are neither finished nor failed nor cancelled (the badge on the tab). */
export const activeCount = (tasks: readonly ExecutionTaskView[]): number =>
  tasks.filter((task) => !ACTIVE_STATUSES.includes(task.status)).length;
