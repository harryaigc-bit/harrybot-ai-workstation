/** Pixel-centre barycentric rasterization avoids Canvas antialias cracks between triangles. */
export function rasterTriangle(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  vertices: readonly (readonly number[])[],
  colors: readonly (readonly number[])[],
): void {
  const a = vertices[0],
    b = vertices[1],
    c = vertices[2];
  if (!a || !b || !c) return;
  const ax = a[0] ?? 0,
    ay = a[1] ?? 0,
    bx = b[0] ?? 0,
    by = b[1] ?? 0,
    cx = c[0] ?? 0,
    cy = c[1] ?? 0;
  const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
  if (!Number.isFinite(den) || den === 0) return;
  for (
    let y = Math.max(0, Math.floor(Math.min(ay, by, cy)));
    y < Math.min(height, Math.ceil(Math.max(ay, by, cy)));
    y++
  )
    for (
      let x = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
      x < Math.min(width, Math.ceil(Math.max(ax, bx, cx)));
      x++
    ) {
      const u = ((by - cy) * (x + 0.5 - cx) + (cx - bx) * (y + 0.5 - cy)) / den;
      const v = ((cy - ay) * (x + 0.5 - cx) + (ax - cx) * (y + 0.5 - cy)) / den,
        w = 1 - u - v;
      if (u < -1e-10 || v < -1e-10 || w < -1e-10) continue;
      const offset = (y * width + x) * 4;
      for (let k = 0; k < 3; k++)
        pixels[offset + k] =
          (colors[0]?.[k] ?? 0) * u + (colors[1]?.[k] ?? 0) * v + (colors[2]?.[k] ?? 0) * w;
      pixels[offset + 3] = 255;
    }
}
