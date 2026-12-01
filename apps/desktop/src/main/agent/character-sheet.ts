import { nativeImage } from 'electron';
import {
  SHEET_VIEWS,
  pixelSheetRegions,
  type SheetRegions,
  type SheetView,
  type SheetRect,
} from '../../shared/character-sheet';
import { AgentError } from './contracts';

export interface SheetImage {
  view: SheetView | 'sheet';
  bytes: Buffer;
  rect?: SheetRect;
}
export interface SheetPrepared {
  images: SheetImage[];
  upscale: { status: 'complete' | 'pending'; model?: string; reason?: string };
}
export interface SheetUpscaler {
  model: string;
  run(bytes: Buffer, signal: AbortSignal): Promise<Buffer>;
}
let provider: ((signal: AbortSignal) => Promise<SheetUpscaler | null>) | null = null;
export function registerSheetUpscaler(next: NonNullable<typeof provider>): () => void {
  provider = next;
  return () => {
    if (provider === next) provider = null;
  };
}
export async function prepareCharacterSheet(
  bytes: Buffer,
  signal: AbortSignal,
  regions?: SheetRegions,
  upscaler: typeof provider = provider,
): Promise<SheetPrepared> {
  signal.throwIfAborted();
  const master = nativeImage.createFromBuffer(bytes);
  const size = master.getSize();
  if (
    master.isEmpty() ||
    size.width < 1024 ||
    size.height < 768 ||
    size.width * size.height > 32_000_000 ||
    size.width <= size.height
  )
    throw new AgentError(
      'SHEET_INVALID',
      '四视图总图应为横向图片，至少 1024×768，且不超过 3200 万像素。',
    );
  const bounds = pixelSheetRegions(size.width, size.height, regions);
  const raw: SheetImage[] = SHEET_VIEWS.map((view) => ({
    view,
    bytes: master.crop(bounds[view]).toPNG(),
    rect: bounds[view],
  }));
  let upscale: SheetPrepared['upscale'];
  let views = raw;
  try {
    const engine = await upscaler?.(signal);
    if (!engine)
      throw new AgentError(
        'UPSCALER_UNAVAILABLE',
        '未连接带超分模型的 ComfyUI，已保留总图与原始裁片。',
      );
    const enhanced: SheetImage[] = [];
    for (const image of raw) {
      signal.throwIfAborted();
      const output = await engine.run(image.bytes, signal);
      const decoded = nativeImage.createFromBuffer(output);
      const s = decoded.getSize(),
        source = nativeImage.createFromBuffer(image.bytes).getSize();
      if (
        decoded.isEmpty() ||
        s.width <= source.width ||
        s.height <= source.height ||
        s.width * s.height > 40_000_000 ||
        Math.abs(s.width / s.height - source.width / source.height) > 0.01
      )
        throw new AgentError('UPSCALE_INVALID', '超分结果尺寸或比例不正确，已保留原始裁片。');
      enhanced.push({ ...image, bytes: decoded.toPNG() });
    }
    views = enhanced;
    upscale = { status: 'complete', model: engine.model };
  } catch (error) {
    signal.throwIfAborted();
    upscale = {
      status: 'pending',
      reason: error instanceof AgentError ? error.message : '超分没有完成，已保留总图与原始裁片。',
    };
  }
  return { images: [{ view: 'sheet', bytes }, ...views], upscale };
}
