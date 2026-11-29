/** Exact envelope of validated Float32/validity bytes; no NoData-to-zero fill. */
export function pagedElevationRange(bytes: Uint8Array): { min: number; max: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let min = Infinity,
    max = -Infinity;
  for (let i = 0; i < bytes.length; i += 5)
    if (bytes[i + 4] === 1) {
      const value = view.getFloat32(i, true);
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  return min === Infinity ? null : { min, max };
}
