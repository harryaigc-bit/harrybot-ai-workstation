import { describe, expect, it } from 'vitest';
import type { ComfyOverlayContext } from '@hairuibo/ipc-contracts';
import {
  clampBall,
  defaultBall,
  disabledReason,
  dragBall,
  exceedsDragThreshold,
  importRows,
  ballSide,
  placePanel,
  progressHint,
  progressTitle,
  restingBall,
  resultTitle,
  tooltipText,
  unionRects,
} from './overlay-model';

const hasHan = (text: string): boolean => /\p{Script=Han}/u.test(text);
function context(
  overrides: Partial<ComfyOverlayContext['connection']> = {},
  importing = false,
): ComfyOverlayContext {
  return {
    u3: { width: 824, height: 704 },
    importing,
    connection: {
      status: 'CONNECTED',
      endpoint: '127.0.0.1:8188',
      source: 'SESSION',
      revision: 1,
      frontendReady: true,
      frontendVersion: '1.45.21',
      message: null,
      ...overrides,
    },
    theme: 'light',
  };
}

describe('overlay model', () => {
  it('places the 48px ball at the lower right, 24px from the right and above the ComfyUI canvas toolbar', () => {
    expect(defaultBall({ width: 824, height: 704 })).toEqual({
      x: 752,
      y: 552,
      width: 48,
      height: 48,
    });
  });
  it('keeps the ball inside U3 with the 16px safety margin at every acceptance size', () => {
    for (const [width, height] of [
      [824, 704],
      [1166, 704],
      [1720, 1016],
    ] as const) {
      const u3 = { width, height };
      expect(dragBall(defaultBall(u3), -5000, -5000, u3)).toMatchObject({ x: 16, y: 16 });
      expect(dragBall(defaultBall(u3), 5000, 5000, u3)).toMatchObject({
        x: width - 16 - 48,
        y: height - 16 - 48,
      });
    }
    expect(
      clampBall({ x: 900, y: 900, width: 48, height: 48 }, { width: 500, height: 400 }),
    ).toEqual({
      x: 436,
      y: 336,
      width: 48,
      height: 48,
    });
  });
  it('keeps the default anchored lower-right and restores a dropped position when U3 grows', () => {
    expect(restingBall(null, { width: 776, height: 628 })).toMatchObject({ x: 704, y: 476 });
    expect(restingBall(null, { width: 1672, height: 940 })).toMatchObject({ x: 1600, y: 788 });
    const placed = { x: 900, y: 500, width: 48, height: 48 };
    expect(restingBall(placed, { width: 776, height: 628 })).toMatchObject({ x: 712, y: 500 });
    expect(restingBall(placed, { width: 1672, height: 940 })).toMatchObject({ x: 900, y: 500 });
  });
  it('separates click from drag with a 5px threshold', () => {
    expect(exceedsDragThreshold(3, 4)).toBe(false);
    expect(exceedsDragThreshold(4, 4)).toBe(true);
  });
  it('unions frame parts', () => {
    expect(
      unionRects([
        { x: 10, y: 20, width: 48, height: 48 },
        { x: 0, y: 0, width: 20, height: 10 },
      ]),
    ).toEqual({ x: 0, y: 0, width: 58, height: 68 });
  });
  it('explains in Chinese why importing is unavailable', () => {
    expect(disabledReason(null)).toBe('未连接 ComfyUI，暂时无法导入');
    expect(disabledReason(context({ status: 'UNREACHABLE' }))).toBe('未连接 ComfyUI，暂时无法导入');
    expect(disabledReason(context({ frontendReady: false }))).toBe(
      '正在等待 ComfyUI 页面就绪，暂时无法导入',
    );
    expect(disabledReason(context({}, true))).toBe('正在导入，请稍候');
    expect(disabledReason(context())).toBeNull();
    expect(tooltipText(context())).toBe('工作流与生成任务');
    expect(tooltipText(context({}, true))).toBe('正在导入，请稍候');
  });
  it('uses the approved Chinese labels for menu, progress and results', () => {
    expect(importRows().map((item) => item.title)).toEqual([
      '导入到 ComfyUI（JSON）',
      '导入完整工作流包',
    ]);
    expect(progressTitle({ kind: 'PACKAGE', step: 'UPLOADING', stepNumber: 3, stepCount: 4 })).toBe(
      '正在上传素材（3/4）',
    );
    expect(progressTitle({ kind: 'JSON', step: 'PREPARING', stepNumber: 1, stepCount: 3 })).toBe(
      '准备导入（1/3）',
    );
    expect(progressHint({ kind: 'JSON', step: 'PREPARING', stepNumber: 1, stepCount: 3 })).toBe(
      '请在系统对话框中选择 .json 文件…',
    );
    expect(
      progressHint({ kind: 'PACKAGE', step: 'LOADING', stepNumber: 4, stepCount: 4 }),
    ).toBeNull();
    expect([resultTitle('SUCCEEDED'), resultTitle('FAILED'), resultTitle('PARTIAL')]).toEqual([
      '导入成功',
      '导入失败',
      '部分导入失败',
    ]);
    for (const item of importRows()) expect(hasHan(item.hint)).toBe(true);
  });
  it('opens the unified panel beside the ball, on the roomier side, inside U3 at every acceptance size', () => {
    for (const [width, height] of [
      [824, 704],
      [1166, 704],
      [1720, 1016],
    ] as const) {
      const u3 = { width, height };
      const ball = defaultBall(u3);
      const panel = placePanel(ball, u3);
      // lower-right ball: panel on its left, bottom edge level with the ball (within the safety margin), never past 408 × 600
      expect(panel.width).toBeLessThanOrEqual(408);
      expect(panel.height).toBeLessThanOrEqual(600);
      expect(panel.x + panel.width).toBeLessThanOrEqual(ball.x - 10);
      // (when the 600 px panel would leave U3 at the top it is clamped inside the 16 px margin instead)
      expect(Math.abs(panel.y + panel.height - (ball.y + 48))).toBeLessThanOrEqual(16);
      for (const placed of [
        placePanel({ x: 16, y: 16, width: 48, height: 48 }, u3),
        placePanel({ x: width - 64, y: 16, width: 48, height: 48 }, u3),
        placePanel({ x: 16, y: height - 64, width: 48, height: 48 }, u3),
      ]) {
        expect(placed.x).toBeGreaterThanOrEqual(16);
        expect(placed.y).toBeGreaterThanOrEqual(16);
        expect(placed.x + placed.width).toBeLessThanOrEqual(width - 16);
        expect(placed.y + placed.height).toBeLessThanOrEqual(height - 16);
      }
    }
    // a ball at the left edge opens the panel to its right
    const u3 = { width: 1166, height: 704 };
    const left = placePanel({ x: 16, y: 300, width: 48, height: 48 }, u3);
    expect(left.x).toBe(74);
    expect(ballSide({ x: 16, y: 300, width: 48, height: 48 }, u3)).toBe('right');
    expect(ballSide(defaultBall(u3), u3)).toBe('left');
  });
});
