import { expect, it } from 'vitest';
import type { ComfyVideoGenerateRequest } from '@hairuibo/ipc-contracts';
import { telaPayloadForPreview, type VideoPreview } from './portfolio-video-preview';

const request: ComfyVideoGenerateRequest = {
  projectId: 'p',
  label: '镜头',
  prompt: '<Picture 1> 与 <Picture 2>',
  durationSeconds: 3,
  aspectRatio: '16:9',
};
const base: VideoPreview = {
  request,
  preset: null,
  parts: [],
  referenceList: [],
  first: undefined,
  last: undefined,
  issues: [],
  windowedFrames: 0,
};
const first = {
  assetId: 'head',
  assetVersionId: 'head-v2',
  label: '首帧',
  type: 'IMAGE' as const,
  mimeType: 'image/png',
};
const last = { ...first, assetId: 'tail', assetVersionId: 'tail-v1', label: '尾帧' };
it('keeps the exact ordered reference versions and does not submit unused frame slots', () => {
  const referenceList = [
    { ...first, assetId: 'a', assetVersionId: 'a-v3' },
    { ...last, assetId: 'b', assetVersionId: 'b-v1' },
  ];
  const result = telaPayloadForPreview({ ...base, first, last, referenceList });
  expect(result.mode).toBe('r2v');
  expect(result.referenceAssets).toEqual([
    { assetId: 'a', assetVersionId: 'a-v3', label: '首帧' },
    { assetId: 'b', assetVersionId: 'b-v1', label: '尾帧' },
  ]);
  expect(result.firstFrameAssetId).toBeUndefined();
});
it('uses the two exact frame versions for a frame-only shot', () => {
  expect(telaPayloadForPreview({ ...base, first, last })).toMatchObject({
    mode: 'fl2v',
    firstFrameAssetId: 'head',
    firstFrameAssetVersionId: 'head-v2',
    lastFrameAssetId: 'tail',
    lastFrameAssetVersionId: 'tail-v1',
  });
});
it('preserves a single first or last frame in its original slot', () => {
  expect(telaPayloadForPreview({ ...base, first })).toMatchObject({
    mode: 'fl2v', firstFrameAssetVersionId: 'head-v2',
  });
  expect(telaPayloadForPreview({ ...base, last })).toMatchObject({
    mode: 'fl2v', lastFrameAssetVersionId: 'tail-v1',
  });
  expect(telaPayloadForPreview({ ...base, last })).not.toHaveProperty('firstFrameAssetId');
});
