/**
 * Applies a device-workspace patch to the local copy at once, with the same rules the main process
 * applies when it stores it: a key that is not sent keeps its value, `null` removes a top-level key,
 * and `subView` / `scroll` merge key by key (the main process also accepts `null` inside them; the
 * typed patch does not express it, so the Renderer never sends it).
 */
import type { WritingWorkspacePatchDto, WritingWorkspaceStateDto } from '@hairuibo/ipc-contracts';

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? { ...value } : {};

export function applyWorkspacePatch(
  current: WritingWorkspaceStateDto,
  patch: WritingWorkspacePatchDto,
): WritingWorkspaceStateDto {
  const merged = asRecord(current);
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete merged[key];
    else if (key === 'subView' || key === 'scroll') {
      const nested = asRecord(merged[key]);
      for (const [name, item] of Object.entries(asRecord(value))) {
        if (item === null) delete nested[name];
        else nested[name] = item;
      }
      merged[key] = nested;
    } else merged[key] = value;
  }
  return merged;
}
