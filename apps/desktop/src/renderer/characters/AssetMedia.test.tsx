// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { AssetMedia } from './AssetMedia';
import type { SlotAsset } from './use-state-assets';

const file = (id: string): SlotAsset => ({
  referenceId: `ref-${id}`,
  assetId: id,
  role: 'PORTRAIT',
  name: id,
  versionId: `v-${id}`,
  mimeType: 'image/png',
});
const picture = { mimeType: 'image/png', bytes: new Uint8Array([137, 80, 78, 71]) };
let url = 0;
beforeEach(() => {
  URL.createObjectURL = vi.fn(() => `blob:picture-${++url}`);
  URL.revokeObjectURL = vi.fn();
});
afterEach(cleanup);

it('discards late data for the previous character and releases the displayed Blob URL on unmount', async () => {
  let finish: ((value: typeof picture) => void) | undefined;
  const read = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise<typeof picture>((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValue(picture);
  window.hairuiboAPI = { readAssetVersionBytes: read } as unknown as typeof window.hairuiboAPI;
  const view = render(<AssetMedia projectId="project" asset={file('old')} label="旧角色" />);
  await waitFor(() => expect(read).toHaveBeenCalledOnce());
  view.rerender(<AssetMedia projectId="project" asset={file('new')} label="当前角色" />);
  await act(async () => finish?.(picture));
  await waitFor(() => expect(screen.getByAltText('当前角色')).toBeTruthy());
  expect(screen.queryByAltText('旧角色')).toBeNull();
  expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  const src = screen.getByAltText('当前角色').getAttribute('src');
  view.unmount();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith(src);
});

it('serializes distinct versions and shares an in-flight version requested by two visible regions', async () => {
  let active = 0,
    maximum = 0;
  const read = vi.fn(async () => {
    maximum = Math.max(maximum, ++active);
    await new Promise((r) => setTimeout(r, 10));
    active--;
    return picture;
  });
  window.hairuiboAPI = { readAssetVersionBytes: read } as unknown as typeof window.hairuiboAPI;
  render(
    <>
      <AssetMedia projectId="project" asset={file('same')} label="正面" />
      <AssetMedia projectId="project" asset={file('same')} label="特写" />
      <AssetMedia projectId="project" asset={file('side')} label="侧面" />
    </>,
  );
  await waitFor(() => expect(screen.getAllByRole('img')).toHaveLength(3));
  expect(maximum).toBe(1);
  expect(read).toHaveBeenCalledTimes(2);
  expect(read).toHaveBeenCalledWith({
    projectId: 'project',
    assetId: 'side',
    assetVersionId: 'v-side',
  });
});

it('does not display an old version while the replacement version is loading', async () => {
  let finish: ((value: typeof picture) => void) | undefined;
  const read = vi
    .fn()
    .mockResolvedValueOnce(picture)
    .mockImplementationOnce(
      () =>
        new Promise<typeof picture>((resolve) => {
          finish = resolve;
        }),
    );
  window.hairuiboAPI = { readAssetVersionBytes: read } as unknown as typeof window.hairuiboAPI;
  const view = render(<AssetMedia projectId="project" asset={file('same')} label="三视图" />);
  await waitFor(() => expect(screen.getByAltText('三视图')).toBeTruthy());
  view.rerender(
    <AssetMedia
      projectId="project"
      asset={{ ...file('same'), versionId: 'replacement' }}
      label="三视图"
    />,
  );
  expect(screen.queryByRole('img')).toBeNull();
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  await act(async () => finish?.(picture));
  await waitFor(() => expect(screen.getByAltText('三视图')).toBeTruthy());
});
