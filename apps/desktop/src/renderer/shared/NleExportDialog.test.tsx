// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NleExportPreviewResponse, NleExportRunResponse } from '@hairuibo/ipc-contracts';
import { NleExportDialog } from './NleExportDialog';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe('NleExportDialog', () => {
  let host: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
    }
    host.remove();
    vi.restoreAllMocks();
  });

  it('loads preview, invokes runNleExport without host path fields, and shows EXDEV fallback summary', async () => {
    const previewRes: NleExportPreviewResponse = {
      workTitle: '夜市谜案',
      sequenceName: '夜市谜案',
      fps: 24,
      aspectRatio: '2.39:1',
      width: 2048,
      height: 858,
      sceneCount: 1,
      segmentCount: 1,
      primaryClipCount: 1,
      overlayClipCount: 1,
      missingSegmentCount: 0,
      totalMarkerCount: 1,
      estimatedDurationMs: 3000,
      missingMediaCount: 0,
      warnings: [],
    };
    const runRes: NleExportRunResponse = {
      cancelled: false,
      outputDirName: '夜市谜案_20261206_NLE',
      fcpxmlFileName: '夜市谜案.fcpxml',
      otioFileName: '夜市谜案.otio',
      manifestFileName: 'nle-export-manifest.json',
      primaryClipCount: 1,
      overlayClipCount: 1,
      copiedCount: 0,
      hardlinkedCount: 0,
      fallbackCopiedCount: 2,
      referencedCount: 0,
      missingMediaCount: 0,
      warnings: ['硬链接因跨盘符降级为完整拷贝 2 个媒体文件'],
    };

    const previewNleExport = vi.fn().mockResolvedValue(previewRes);
    const runNleExport = vi.fn().mockResolvedValue(runRes);
    vi.stubGlobal('hairuiboAPI', { film: { previewNleExport, runNleExport } });

    await act(async () => {
      root?.render(
        <NleExportDialog
          projectId="proj-1"
          workId="work-1"
          workTitle="夜市谜案"
          onClose={vi.fn()}
        />,
      );
    });
    await settle();

    expect(previewNleExport).toHaveBeenCalledTimes(1);
    const previewEl = document.body.querySelector('[data-testid="nle-export-preview"]');
    expect(previewEl?.textContent).toContain('2048×858 (2.39:1)');
    expect(previewEl?.textContent).toContain('V1 主轨 1 段');
    expect(previewEl?.textContent).toContain('多机位叠轨 1 条');

    const runBtn = document.body.querySelector<HTMLButtonElement>(
      '[data-testid="nle-export-run-btn"]',
    )!;
    await act(async () => {
      runBtn.click();
    });
    await settle();

    expect(runNleExport).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'proj-1',
        workId: 'work-1',
        formats: ['FCPXML', 'OTIO'],
      }),
    );
    const callArg = runNleExport.mock.calls[0]?.[0] as Record<string, unknown>;
    expect('exportDir' in callArg).toBe(false);
    expect('outputPath' in callArg).toBe(false);

    const resultEl = document.body.querySelector('[data-testid="nle-export-result"]');
    expect(resultEl?.textContent).toContain('导出完成：夜市谜案_20261206_NLE');
    expect(resultEl?.textContent).toContain('跨盘降级拷贝 2');
  });

  it('handles user directory selection cancellation cleanly', async () => {
    const previewNleExport = vi.fn().mockResolvedValue({
      workTitle: '夜市谜案',
      sequenceName: '夜市谜案',
      fps: 24,
      aspectRatio: '16:9',
      width: 1920,
      height: 1080,
      sceneCount: 1,
      segmentCount: 0,
      primaryClipCount: 0,
      overlayClipCount: 0,
      missingSegmentCount: 0,
      totalMarkerCount: 0,
      estimatedDurationMs: 0,
      missingMediaCount: 0,
      warnings: [],
    });
    const runNleExport = vi.fn().mockResolvedValue({
      cancelled: true,
      primaryClipCount: 0,
      overlayClipCount: 0,
      copiedCount: 0,
      hardlinkedCount: 0,
      fallbackCopiedCount: 0,
      referencedCount: 0,
      missingMediaCount: 0,
      warnings: [],
    });
    vi.stubGlobal('hairuiboAPI', { film: { previewNleExport, runNleExport } });

    await act(async () => {
      root?.render(<NleExportDialog projectId="proj-1" workId="work-1" onClose={vi.fn()} />);
    });
    await settle();

    const runBtn = document.body.querySelector<HTMLButtonElement>(
      '[data-testid="nle-export-run-btn"]',
    )!;
    await act(async () => {
      runBtn.click();
    });
    await settle();

    const resultEl = document.body.querySelector('[data-testid="nle-export-result"]');
    expect(resultEl?.textContent).toContain('已取消选择保存目录');
  });
});
