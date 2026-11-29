export const IMAGE_TASKS_CHANGED = 'hairuibo:agent:image-tasks-changed';

export interface WorkflowImageTask {
  readonly id: string;
  readonly title: string;
  readonly provider: string;
  readonly status: 'running' | 'done' | 'failed' | 'cancelled';
  readonly updatedAt: string;
  readonly imageId?: string;
  readonly assetId?: string;
}
