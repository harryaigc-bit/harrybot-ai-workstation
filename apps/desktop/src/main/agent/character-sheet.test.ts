import { afterEach, expect, it, vi } from 'vitest';
vi.mock('electron', () => {
  const image = (data: { width: number; height: number; source?: string }): unknown => ({
    isEmpty: () => false,
    getSize: () => ({ width: data.width, height: data.height }),
    toPNG: () => Buffer.from(JSON.stringify(data)),
    crop: (rect: { x: number; y: number; width: number; height: number }) =>
      image({ ...rect, source: `${rect.x}:${rect.y}` }),
  });
  return {
    nativeImage: { createFromBuffer: (bytes: Buffer) => image(JSON.parse(bytes.toString())) },
  };
});
import { prepareCharacterSheet, registerSheetUpscaler } from './character-sheet';
const master = Buffer.from(
  JSON.stringify({ width: 1536, height: 1024, source: 'unchanged-master' }),
);
let remove: (() => void) | undefined;
afterEach(() => {
  remove?.();
  remove = undefined;
});
it('keeps the master bytes untouched, crops four views, then calls the dedicated SR engine four times', async () => {
  const sources: string[] = [];
  remove = registerSheetUpscaler(async () => ({
    model: '4x-model',
    run: async (bytes) => {
      const d = JSON.parse(bytes.toString());
      sources.push(d.source);
      return Buffer.from(JSON.stringify({ ...d, width: d.width * 4, height: d.height * 4 }));
    },
  }));
  const result = await prepareCharacterSheet(master, new AbortController().signal);
  expect(result.images).toHaveLength(5);
  expect(result.images[0]?.bytes).toBe(master);
  expect(sources).toHaveLength(4);
  expect(new Set(sources).size).toBe(4);
  expect(result.upscale).toEqual({ status: 'complete', model: '4x-model' });
});
it('preserves all raw crops and reports pending if no SR engine exists; never silently interpolates', async () => {
  const result = await prepareCharacterSheet(master, new AbortController().signal);
  expect(result.upscale.status).toBe('pending');
  expect(result.images).toHaveLength(5);
  expect(JSON.parse(result.images[1]!.bytes.toString()).height).toBe(1024);
});
it('rejects a portrait image instead of accepting a legacy independent front view as the sheet', async () => {
  await expect(
    prepareCharacterSheet(
      Buffer.from(JSON.stringify({ width: 1024, height: 1536 })),
      new AbortController().signal,
    ),
  ).rejects.toMatchObject({ code: 'SHEET_INVALID' });
});
it('does not claim SR completion when the backend returned unscaled pixels', async () => {
  remove = registerSheetUpscaler(async () => ({ model: 'wrong', run: async (bytes) => bytes }));
  expect((await prepareCharacterSheet(master, new AbortController().signal)).upscale.status).toBe(
    'pending',
  );
});
