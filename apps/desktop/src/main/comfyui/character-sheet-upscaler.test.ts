import { expect, it, vi } from 'vitest';
vi.mock('electron', () => ({ nativeImage: {} }));
import { installedUpscaleModels } from './character-sheet-upscaler';
it('reads both legacy list widgets and current COMBO option schemas from the real SR loader', () => {
  const body = (model_name: unknown[]) => ({
    UpscaleModelLoader: { input: { required: { model_name } } },
  });
  expect(installedUpscaleModels(body([['4x-UltraSharp.pth']]))).toEqual(['4x-UltraSharp.pth']);
  expect(
    installedUpscaleModels(
      body(['COMBO', { options: ['4x-UltraSharp.pth', 'RealESRGAN_x4plus.pth'] }]),
    ),
  ).toHaveLength(2);
  expect(installedUpscaleModels(body(['COMBO', { options: ['../secret', 42] }]))).toEqual([]);
  expect(installedUpscaleModels(null)).toEqual([]);
});
