import { describe, expect, it } from 'vitest';
import { getPresetModelSpecs, parseModelsSummaryFromOutput } from './colab-models';
import { verifyColabVideoEndpoint } from './colab-readiness';
import { vi } from 'vitest';

function summary(files: unknown[], readyForVideo = true): string {
  return 'HAIRUIBO_MODELS_JSON=' + JSON.stringify({
    preset: 'minimax_h3_turbo', localModelsDir: '/content/local-models',
    driveModelsDir: '/content/drive/MyDrive/ComfyUI-Cloud/models', files, readyForVideo,
  });
}

const completeFiles = () => getPresetModelSpecs('minimax_h3_turbo').map((spec) => ({
  ...spec, inDrive: true, driveBytes: 1000, inLocalSsd: true, localBytes: 1000, synced: true,
}));

describe('Colab video readiness', () => {
  it('rejects an HTTP server that lacks the H3 video nodes', async () => {
    const fetcher = vi.fn(async () => new Response('{}'));
    await expect(verifyColabVideoEndpoint(fetcher, 'http://127.0.0.1:18188', 'minimax_h3_turbo'))
      .rejects.toThrow('节点');
  });

  it('requires every preset model even when the remote flag claims readiness', () => {
    expect(parseModelsSummaryFromOutput(summary([]), 'now')?.readyForVideo).toBe(false);
    expect(parseModelsSummaryFromOutput(summary(completeFiles().slice(0, 1)), 'now')?.readyForVideo).toBe(false);
    expect(parseModelsSummaryFromOutput(summary(completeFiles()), 'now')?.readyForVideo).toBe(true);
  });

  it('rejects partial copies and preserves a remote not-ready result', () => {
    const files = completeFiles();
    files[0]!.localBytes = 10;
    expect(parseModelsSummaryFromOutput(summary(files), 'now')?.readyForVideo).toBe(false);
    expect(parseModelsSummaryFromOutput(summary(completeFiles(), false), 'now')?.readyForVideo).toBe(false);
  });

  it('allows complete ephemeral local models without Drive copies', () => {
    const files = completeFiles().map((file) => ({ ...file, inDrive: false, driveBytes: 0 }));
    expect(parseModelsSummaryFromOutput(summary(files), 'now')?.readyForVideo).toBe(true);
  });
});
