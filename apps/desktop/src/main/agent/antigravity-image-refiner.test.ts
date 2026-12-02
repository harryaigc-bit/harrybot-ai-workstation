import { describe, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

vi.mock('electron', () => {
  const image = (data: { width: number; height: number; source?: string }): unknown => ({
    isEmpty: () => false,
    getSize: () => ({ width: data.width, height: data.height }),
    toPNG: () => Buffer.from(JSON.stringify(data)),
    crop: (rect: { x: number; y: number; width: number; height: number }) =>
      image({ ...rect, source: `${data.source ?? 'raw'}:${rect.x}:${rect.y}` }),
  });
  return {
    nativeImage: { createFromBuffer: (bytes: Buffer) => image(JSON.parse(bytes.toString())) },
  };
});

import {
  buildNanoCliArgs,
  buildNanoCliEnv,
  buildNanoRefinePrompt,
  extractRefinedImagePath,
  refineCharacterSheetBytes,
  NANO_REFINER_MODEL,
  NANO_REFINER_SETTINGS,
} from './antigravity-image-refiner';

it('preserves scene and prop composition when Nano denoises a production reference', () => {
  const prompt = buildNanoRefinePrompt('reference.png', 'reference');
  expect(prompt).toContain('remove digital noise');
  expect(prompt).toContain('exact scene layout or prop geometry');
  expect(prompt).not.toContain('facial identity');
});

describe('Antigravity Nano CLI image refiner', () => {
  it('extracts valid output path from CLI JSON, falls back to conversation dir, and rejects outside paths', () => {
    const root = mkdtempSync(join(tmpdir(), 'hrb-nano-extract-'));
    try {
      const brainBase = join(root, 'brain');
      const convId = 'conv-123';
      const convDir = join(brainBase, convId);
      const jobDir = join(root, 'job');
      const outsideDir = join(root, 'outside');
      mkdirSync(convDir, { recursive: true });
      mkdirSync(jobDir, { recursive: true });
      mkdirSync(outsideDir, { recursive: true });

      const validImg = join(convDir, 'refined_123.jpg');
      const newerImg = join(convDir, 'refined_456.jpg');
      const outsideImg = join(outsideDir, 'secret.png');
      writeFileSync(validImg, 'img1');
      writeFileSync(newerImg, 'img2');
      writeFileSync(outsideImg, 'outside');
      utimesSync(validImg, new Date(1_700_000_000_000), new Date(1_700_000_000_000));
      utimesSync(newerImg, new Date(1_700_001_000_000), new Date(1_700_001_000_000));

      // 1. Explicit path inside brain/<convId>
      const explicitStdout = JSON.stringify({
        conversation_id: convId,
        status: 'SUCCESS',
        response: `Done.\n${validImg}\n`,
      });
      expect(extractRefinedImagePath(explicitStdout, brainBase, jobDir)).toBe(validImg);

      // 2. Fallback to brain/<convId> newest image when response omits path
      const fallbackStdout = JSON.stringify({
        conversation_id: convId,
        status: 'SUCCESS',
        response: 'Completed image generation.',
      });
      expect(extractRefinedImagePath(fallbackStdout, brainBase, jobDir)).toBe(newerImg);

      // 3. Rejects image outside brain/<convId> and jobDir when convDir has no matching path inside allowed roots
      const emptyConvDir = join(brainBase, 'conv-empty');
      mkdirSync(emptyConvDir, { recursive: true });
      const outsideStdout = JSON.stringify({
        conversation_id: 'conv-empty',
        status: 'SUCCESS',
        response: outsideImg,
      });
      expect(extractRefinedImagePath(outsideStdout, brainBase, jobDir)).toBeNull();

      // 4. Rejects traversal conversation_id
      const traversalStdout = JSON.stringify({
        conversation_id: '../outside',
        status: 'SUCCESS',
        response: outsideImg,
      });
      expect(extractRefinedImagePath(traversalStdout, brainBase, jobDir)).toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('refines sheet + closeup in sheet_and_closeup mode and crops front/side/back from refined sheet', async () => {
    const master = Buffer.from(
      JSON.stringify({ width: 1536, height: 1024, source: 'gpt-master' }),
    );
    const closeup = Buffer.from(
      JSON.stringify({ width: 658, height: 1024, source: 'gpt-closeup' }),
    );
    const calledViews: string[] = [];
    const runImage = vi.fn(async (bytes: Buffer, view: string) => {
      calledViews.push(view);
      const parsed = JSON.parse(bytes.toString()) as { width: number; height: number };
      return Buffer.from(
        JSON.stringify({
          width: parsed.width,
          height: parsed.height,
          source: `nano-${view}`,
        }),
      );
    });

    const result = await refineCharacterSheetBytes(master, closeup, {
      mode: 'sheet_and_closeup',
      workRoot: tmpdir(),
      signal: new AbortController().signal,
      runImage,
    });

    expect(result.model).toBe(NANO_REFINER_MODEL);
    expect(calledViews).toEqual(['sheet', 'closeup']);
    expect(result.images).toHaveLength(5);
    expect(JSON.parse(result.images[0]!.bytes.toString()).source).toBe('nano-sheet');
    expect(JSON.parse(result.images[1]!.bytes.toString()).source).toBe('nano-closeup');
    expect(JSON.parse(result.images[2]!.bytes.toString()).source).toContain('nano-sheet:');
  });

  it('refines all 5 views individually when mode is all_views', async () => {
    const master = Buffer.from(
      JSON.stringify({ width: 1536, height: 1024, source: 'gpt-master' }),
    );
    const calledViews: string[] = [];
    const runImage = vi.fn(async (bytes: Buffer, view: string) => {
      calledViews.push(view);
      const parsed = JSON.parse(bytes.toString()) as { width: number; height: number };
      return Buffer.from(
        JSON.stringify({
          width: parsed.width,
          height: parsed.height,
          source: `nano-${view}`,
        }),
      );
    });

    const result = await refineCharacterSheetBytes(master, null, {
      mode: 'all_views',
      workRoot: tmpdir(),
      signal: new AbortController().signal,
      runImage,
    });

    expect(calledViews.sort()).toEqual(['back', 'closeup', 'front', 'sheet', 'side']);
    expect(result.images.map((item) => item.view)).toEqual([
      'sheet',
      'closeup',
      'front',
      'side',
      'back',
    ]);
    for (const item of result.images) {
      expect(JSON.parse(item.bytes.toString()).source).toBe(`nano-${item.view}`);
    }
  });

  it('locks CLI args to useG1Credits=false, strips forbidden env vars, and preserves custom crop regions', async () => {
    const args = buildNanoCliArgs('test prompt');
    expect(args).toContain('--model=gemini-3.8-flash');
    expect(args).toContain(`--settings=${NANO_REFINER_SETTINGS}`);
    expect(JSON.parse(NANO_REFINER_SETTINGS)).toMatchObject({ useG1Credits: false, toolPermission: 'strict' });
    expect(args).not.toContain('--dangerously-skip-permissions');
    expect(args).toContain('--output-format=json');
    expect(args).toContain('--print=test prompt');

    const cleanedEnv = buildNanoCliEnv({
      PATH: 'x',
      GEMINI_API_KEY: 'a',
      GOOGLE_API_KEY: 'b',
      GOOGLE_GEMINI_BASE_URL: 'c',
      GOOGLE_GENAI_USE_VERTEXAI: '1',
      NODE_OPTIONS: 'd',
      ELECTRON_RUN_AS_NODE: '1',
    });
    expect(cleanedEnv['PATH']).toBe('x');
    for (const key of [
      'GEMINI_API_KEY',
      'GOOGLE_API_KEY',
      'GOOGLE_GEMINI_BASE_URL',
      'GOOGLE_GENAI_USE_VERTEXAI',
      'NODE_OPTIONS',
      'ELECTRON_RUN_AS_NODE',
    ]) {
      expect(cleanedEnv[key]).toBeUndefined();
    }

    const master = Buffer.from(
      JSON.stringify({ width: 1536, height: 1024, source: 'gpt-master' }),
    );
    const runImage = vi.fn(async (bytes: Buffer, view: string) => {
      const parsed = JSON.parse(bytes.toString()) as { width: number; height: number };
      return Buffer.from(
        JSON.stringify({ width: parsed.width, height: parsed.height, source: `nano-${view}` }),
      );
    });
    const customRegions = {
      closeup: { x: 0, y: 0, width: 625 / 1536, height: 1 },
      front: { x: 625 / 1536, y: 0, width: 324 / 1536, height: 1 },
      side: { x: 949 / 1536, y: 0, width: 249 / 1536, height: 1 },
      back: { x: 1198 / 1536, y: 0, width: 338 / 1536, height: 1 },
    };
    const result = await refineCharacterSheetBytes(master, null, {
      mode: 'sheet_and_closeup',
      workRoot: tmpdir(),
      signal: new AbortController().signal,
      regions: customRegions,
      runImage,
    });
    const front = result.images.find((item) => item.view === 'front');
    const side = result.images.find((item) => item.view === 'side');
    const back = result.images.find((item) => item.view === 'back');
    expect(front?.rect).toEqual({ x: 625, y: 0, width: 324, height: 1024 });
    expect(side?.rect).toEqual({ x: 949, y: 0, width: 249, height: 1024 });
    expect(back?.rect).toEqual({ x: 1198, y: 0, width: 338, height: 1024 });
  });

  it('includes anti-glare wet-cloth physics and canonical facial-mark anchoring in Nano prompts', () => {
    const basePrompt = buildNanoRefinePrompt('C:/tmp/input.png', 'sheet');
    expect(basePrompt).toContain('semi-matte frosted');
    expect(basePrompt).toContain('dandruff-like sparkle');
    expect(basePrompt).toContain('excess invented dark cheek dots');

    const anchoredPrompt = buildNanoRefinePrompt(
      'C:/tmp/outfit.png',
      'closeup',
      'keep wet raincoat matte',
      'C:/tmp/identity-face.png',
    );
    expect(anchoredPrompt).toContain('C:/tmp/identity-face.png');
    expect(anchoredPrompt).toContain('canonical character identity reference');
    expect(anchoredPrompt).toContain('stray dark moles, earlobe dots');
    expect(anchoredPrompt).toContain('keep wet raincoat matte');
  });
});
