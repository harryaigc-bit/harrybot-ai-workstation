/** Card thumbnail: the current 2D display, scaled down, as PNG bytes (≤ 64 KiB or nothing). */
import type { WorldEditor } from './WorldEditor';

export async function makeThumbnailPng(ed: WorldEditor): Promise<Uint8Array | null> {
  const source = ed.dom?.two;
  if (!source || source.width < 8 || source.height < 8) return null;
  ed.redraw();
  for (const width of [640, 480, 320, 240, 160]) {
    const height = Math.max(1, Math.round((width * source.height) / source.width));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const g = canvas.getContext('2d');
    if (!g) return null;
    g.imageSmoothingQuality = 'high';
    g.drawImage(source, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (blob && blob.size <= 64 * 1024) return new Uint8Array(await blob.arrayBuffer());
  }
  return null;
}
