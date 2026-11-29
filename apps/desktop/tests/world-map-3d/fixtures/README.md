# TEST_ONLY original glTF 2.0 fixtures

All files in this directory were generated from original numeric data by
`../generate-test-only-fixtures.mjs` for WM-R02A. License: **CC0-1.0**. No downloaded
or commercial model, production seed, Terrain or business asset is included.

- `pyramid.glb`: self-contained glTF 2 binary, indexed pyramid, embedded PNG.
- `pyramid.gltf`: the same scene, referencing controlled `geometry.bin` and `color.png`.
- Geometry: 5 positions, 18 unsigned-short indices (6 triangles), UV coordinates.
- Material: double-sided core metallic/roughness PBR, 2×2 orange/yellow PNG texture.
- Parent transform: translation (3,1,-2), Y rotation 90°, scale (2,1,1).
- Child mesh local translation: (0,1,0).
- Expected world bounds: min (2,2,-4), max (4,4,0), size (2,2,4), center (3,3,-2).

Generation does not create a Three BoxGeometry or bypass parsing. Both files are
read as bytes and parsed by the real Three GLTFLoader. Unit tests fake only image
decoding/GPU where Node lacks those APIs; Electron smoke decodes PNG and draws the
actual loaded model in WebGL2. Regenerate with:

```powershell
node apps/desktop/tests/world-map-3d/generate-test-only-fixtures.mjs
```
