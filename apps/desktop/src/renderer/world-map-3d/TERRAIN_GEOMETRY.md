# WM-R02B-1 local sampled terrain

This module converts actual numeric elevation samples into a static triangle mesh.
It does not bind a production TerrainSource/AssetVersion or change shared coordinates.
`TerrainHeightGrid` and `R16HeightInput` are internal display-module contracts only.

All samples, origin coordinates and horizontal spacing use the explicit unit
`local-display-unit`. One numeric unit is one Three display unit; there is no
implicit meter conversion or GIS interpretation. For row `r`, column `c`:

```
i = r * width + c
X = origin[0] + c * spacingX
Y = origin[1] + samples[i]
Z = origin[2] + r * spacingZ
```

Inputs are read only. Positions and decoded samples use Float32; normal finite
rounding applies. Overflow, collapsed horizontal positions or degenerate/nonfinite
normals fail explicitly rather than producing a damaged ready mesh. No NoData
interpolation, filling, vertex jitter, random relief, scaling or row/axis swapping.

`decodeR16HeightGrid` accepts raw unsigned 16-bit little-endian ArrayBuffer bytes
with explicit encoding/byteOrder, dimensions, spacing, origin, unit, positive
finite heightScale and finite heightOffset. Each sample is
`getUint16(i*2, true) * heightScale + heightOffset`, stored in a new Float32Array.
Byte length must be exactly `width*height*2`, including no trailing bytes.
This is not a GeoTIFF/PNG decoder and does not inspect extensions or perform IO.

Both dimensions are integers 2..257. The hard cap gives at most 66,049 vertices,
131,072 triangles and about 3.52 MiB of position/normal/uv/index payload per block
at the maximum (without object/GPU overhead). This bounds synchronous preview work;
it is not a global terrain standard. Larger input is rejected, never truncated.
Spacing must be finite and positive; all samples and origin components finite.
The builder validates Float32 output and derived normals/bounds before success.

Every cell uses `a=r*w+c`, `b=a+1`, `c0=a+w`, `d=c0+1`, then triangles
`(a,c0,b)` and `(b,c0,d)`. Their XZ projection faces +Y. Normals are area-weighted
vertex normals computed from those actual triangles. UV is `(column/(w-1),row/(h-1))`.
Index storage switches to Uint32 when maximum index is **>=65535**, including
256×256 grids: WebGL2 reserves 65535 for fixed primitive restart. Below that
boundary Uint16 is used, matching pinned Three's index-selection rule.

BoundingBox/BoundingSphere come from generated vertices. Plain `TerrainBounds`
includes min/max/size/center, dimensions, counts and min/max sample elevation.
Sample min/max precede origin.y; display Y bounds already include it. No mutable
Three object crosses the renderer's plain-data port.

`renderer.setTerrain(grid)` synchronously returns idle/ready/failed status. Failed
replacement keeps the previous terrain and its bounds. Successful replacement
attaches the new mesh then disposes the old exclusive geometry/material. There is
one independent `TerrainDisplay`, alongside ModelSlot in the existing Scene,
with no second WebGLRenderer, async queue or claim of preemptible cancellation.
`unloadTerrain()` is idempotent and returns idle; unmount/destroy unload both
independent owners. Terrain has one FrontSide MeshStandardMaterial and no texture.

`focusTerrain()` and `focusModel()` share the existing display-only bounding-sphere
framing math. Each targets its own bounds. Camera clipping/distance limits expand
for large previews. Focus does not move vertices, write camera state to a project,
or translate official TerrainPlacement coordinates. Orbit/Pan/Zoom/Reset and the
R01 context/RAF/listener cleanup remain in the existing renderer.

Fixtures are TEST_ONLY original CC0 numeric data, including actual encoded R16
hills/peak/basin, negative elevations, rectangular and flat cases. They are never
imported by production renderer code. See the independent harness README.

Not implemented: GIS/projected/survey data import, GeoTIFF/PNG heightmaps, Terrain
Normalize integration, AssetVersion reads, LOD/streaming, sculpting, surface texture
editing, providers, persistence, placement conversion or final M14 UI. Three
resource counters plus disposal tests are not driver-level exact VRAM measurement.
