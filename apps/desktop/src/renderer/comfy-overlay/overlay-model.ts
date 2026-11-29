/** Pure state helpers for the M12 import overlay (no DOM, no IPC). */
import { clampComfyRect } from '@hairuibo/workflow-domain';
import type {
  ComfyImportKind,
  ComfyImportProgress,
  ComfyImportStatus,
  ComfyRect,
} from '@hairuibo/workflow-domain';
import type { ComfyOverlayContext } from '@hairuibo/ipc-contracts';

export const BALL_SIZE = 48;
export const SAFE_MARGIN = 16;
export const DEFAULT_INSET = 24;
/**
 * Default bottom inset. ComfyUI's own canvas toolbar (zoom, fit, minimap, link toggle) occupies the
 * bottom-right ~90 px of the page, so the unmoved ball rests just above it instead of covering it.
 */
export const DEFAULT_BOTTOM_INSET = 104;
export const DRAG_THRESHOLD = 5;
export const KEY_STEP = 16;
export const SUCCESS_AUTO_CLOSE_MS = 6000;

export type U3Size = ComfyOverlayContext['u3'];

export function u3Bounds(u3: U3Size): ComfyRect {
  return { x: 0, y: 0, width: u3.width, height: u3.height };
}

export function defaultBall(u3: U3Size): ComfyRect {
  return clampBall(
    {
      x: u3.width - DEFAULT_INSET - BALL_SIZE,
      y: u3.height - DEFAULT_BOTTOM_INSET - BALL_SIZE,
      width: BALL_SIZE,
      height: BALL_SIZE,
    },
    u3,
  );
}

export function clampBall(ball: ComfyRect, u3: U3Size): ComfyRect {
  return clampComfyRect(
    { ...ball, width: BALL_SIZE, height: BALL_SIZE },
    u3Bounds(u3),
    SAFE_MARGIN,
  );
}

/**
 * Resting position for the current U3: the default lower-right anchor until the user drops the
 * ball somewhere; afterwards the dropped position, clamped, so it returns there when U3 grows.
 */
export function restingBall(placed: ComfyRect | null, u3: U3Size): ComfyRect {
  return placed ? clampBall(placed, u3) : defaultBall(u3);
}

/** Move from a press origin by a screen-space delta, clamped inside U3. */
export function dragBall(origin: ComfyRect, dx: number, dy: number, u3: U3Size): ComfyRect {
  return clampBall({ ...origin, x: origin.x + dx, y: origin.y + dy }, u3);
}

export function exceedsDragThreshold(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) > DRAG_THRESHOLD;
}

export function unionRects(rects: readonly ComfyRect[]): ComfyRect {
  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Why the ball cannot import right now, or null when it can. */
export function disabledReason(context: ComfyOverlayContext | null): string | null {
  if (!context || context.connection.status !== 'CONNECTED') return '未连接 ComfyUI，暂时无法导入';
  if (!context.connection.frontendReady) return '正在等待 ComfyUI 页面就绪，暂时无法导入';
  if (context.importing) return '正在导入，请稍候';
  return null;
}

/** The ball opens the unified panel whatever the connection state; only importing needs ComfyUI. */
export function tooltipText(context: ComfyOverlayContext | null): string {
  return context?.importing ? '正在导入，请稍候' : '工作流与生成任务';
}

const STEP_LABELS: Record<ComfyImportProgress['step'], string> = {
  PREPARING: '准备导入',
  VERIFYING: '正在验证文件',
  UPLOADING: '正在上传素材',
  LOADING: '正在加载工作流',
};

export function progressTitle(progress: ComfyImportProgress): string {
  return `${STEP_LABELS[progress.step]}（${progress.stepNumber}/${progress.stepCount}）`;
}

export function progressHint(progress: ComfyImportProgress): string | null {
  if (progress.step !== 'PREPARING') return null;
  return progress.kind === 'JSON'
    ? '请在系统对话框中选择 .json 文件…'
    : '请在系统对话框中选择工作流包文件夹…';
}

export function resultTitle(status: Exclude<ComfyImportStatus, 'CANCELLED'>): string {
  return status === 'SUCCEEDED' ? '导入成功' : status === 'PARTIAL' ? '部分导入失败' : '导入失败';
}

/** The two import entries of the 工作流管理 tab (the M12 functions, in the approved panel's wording). */
export function importRows(): {
  kind: ComfyImportKind;
  title: string;
  hint: string;
  icon: 'file' | 'folder';
}[] {
  return [
    {
      kind: 'JSON',
      title: '导入到 ComfyUI（JSON）',
      hint: '在 ComfyUI 中打开单个 UI 格式工作流',
      icon: 'file',
    },
    {
      kind: 'PACKAGE',
      title: '导入完整工作流包',
      hint: '选择工作流导出的文件夹（不支持 ZIP）',
      icon: 'folder',
    },
  ];
}

export const PANEL_MAX_WIDTH = 408;
export const PANEL_MAX_HEIGHT = 600;
/** Gap between the ball and the panel or the status chip. */
export const BALL_GAP = 10;

/**
 * The unified panel opens beside the ball: on the side with more room (left when it fits), its bottom
 * edge level with the ball when the ball is in the lower half; at most 408 × 600, always inside U3.
 */
export function placePanel(ball: ComfyRect, u3: U3Size): ComfyRect {
  const width = Math.min(PANEL_MAX_WIDTH, u3.width - 2 * SAFE_MARGIN);
  const height = Math.min(PANEL_MAX_HEIGHT, u3.height - 2 * SAFE_MARGIN);
  const left = ball.x - BALL_GAP - SAFE_MARGIN;
  const right = u3.width - (ball.x + BALL_SIZE + BALL_GAP) - SAFE_MARGIN;
  const x =
    left >= width || left >= right ? ball.x - BALL_GAP - width : ball.x + BALL_SIZE + BALL_GAP;
  const y = ball.y + BALL_SIZE / 2 > u3.height / 2 ? ball.y + BALL_SIZE - height : ball.y;
  return {
    x: Math.round(Math.max(SAFE_MARGIN, Math.min(u3.width - width - SAFE_MARGIN, x))),
    y: Math.round(Math.max(SAFE_MARGIN, Math.min(u3.height - height - SAFE_MARGIN, y))),
    width: Math.round(width),
    height: Math.round(height),
  };
}

/** Which side of the ball a transient element (tooltip, status chip) sits on: away from the nearer edge. */
export function ballSide(ball: ComfyRect, u3: U3Size): 'left' | 'right' {
  return ball.x + BALL_SIZE / 2 > u3.width / 2 ? 'left' : 'right';
}
