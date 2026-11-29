# Gap-closure performance evidence

Source implementation commit: 07ac4addc28e3d537b6add4a9ebff39b6302cbdb.
Worktree: `D:/hairuibo-worktrees/hairuibo-worldmap-v2-gap-closure`.
Gate: **PARTIAL**. The candidate 100 ms p95 was not met.

## Reproduced baseline and final comparison

Both runs use actual standalone Electron 33.4.11, 768×768 cells, 769×769 samples,
16 owner pages, nine full display tiles, nineteen semantic objects, two 560×560
canvases, twelve alternating 2D/3D mouse strokes, and revision convergence polling.
All twelve samples are retained, including slow initial strokes. No fixture,
terrain accuracy, polling interval or p95 definition was reduced.

Hardware: Ryzen 9 8945HX, 32 logical CPUs, 33,521,246,208 bytes RAM; Windows
10.0.26200; RTX 5070 Ti Laptop GPU through ANGLE D3D11; DPR 1.5; viewport1366×937.
Node24.19.0 ABI137; Electron native SQLite ABI130 is a separate isolated binding.

| Measurement                  | Reproduced baseline | Final quiet run |
| ---------------------------- | ------------------: | --------------: |
| Brush → both views p95       |         759.6881 ms |     131.5596 ms |
| Improvement                  |                   — |        82.6824% |
| CPU rendering submission p95 |            20.10 ms |        23.60 ms |
| Explicit immutable Save      |           293.48 ms |       349.17 ms |
| Verified load                |            62.40 ms |        60.20 ms |
| JS heap used, sampled        |            116.0 MB |         72.2 MB |
| JS heap total, sampled       |            139.0 MB |         91.7 MB |

Save/load and CPU-submission improvement are **not** claimed. The final Save was
slower; no integrity validation was removed to improve that result. Heap samples
are neither peak process memory nor a leak proof. GPU completion/presentation is
NOT_MEASURED; renderer submission is explicitly a CPU timing.

Final twelve convergence measurements, ms:
131.5596, 107.4456, 115.8667, 109.2392, 108.5237, 101.7269,
109.4989, 97.1942, 107.6119, 99.9819, 106.3838, 99.6709.

## Profile and targeted changes

The original built renderer was CPU-profiled before optimization. Of 8448.862 ms
sampled renderer self time, 54.52% was 2D raster preparation, 5.01% triangle
rasterization and 20.14% sparse sample/page access. Worker CPU was a separate
isolate and was not included in that baseline CPU profile.

- `document-dirty.ts`: exact per-sample difference bits against acknowledged Save;
  compare only changed vertices after patches, full exact comparison on structural
  restore/acknowledgement. Signed zero and validity remain distinct.
- `document-session.ts`, scene readers and direct controllers: detached scene
  metadata access avoids terrain capture merely to inspect a scene or poll state.
- `sparse-pages.ts`: clean eviction no longer rewrites already committed backing.
- `contour-range-cache.ts`: exact per-tile extrema, including removal of former
  extrema, replace full-world scans after a small dirty region.
- `tile-raster-cache.ts`: retain unchanged tile pixels; compute each changed tile
  vertex's display coordinates/colors once in Float64 working arrays; reuse
  triangle scratch arrays. Pixel parity against the original raster is tested.
- Existing 3D tile identity reuse was preserved; it was already implemented.

## Final measured stages

These p95 values describe separate samples and must not be summed into a synthetic
end-to-end latency. Full traces are in `stage-metrics.json`.

| Stage                                           |                      Final p95 |
| ----------------------------------------------- | -----------------------------: |
| Pointer-up handler inclusive CPU                |                       33.20 ms |
| Undo-budget bookkeeping                         |                        0.60 ms |
| Authoritative patch validation/mutation/receipt |                        0.70 ms |
| Incremental saved-content comparison            | below exposed timer resolution |
| Tile snapshot + derivative halo copy            |                       15.00 ms |
| Worker execution round trip                     |                       40.70 ms |
| Worker tile mesh/normals/contours build         |                       40.10 ms |
| Changed tile 2D raster                          |                       17.20 ms |
| 2D composition                                  |                       10.10 ms |
| Total 2D draw                                   |                       27.90 ms |
| 3D replacement preparation CPU                  |                        0.20 ms |
| Last 3D renderer submission CPU                 |                        1.00 ms |

One tile rebuilt and eight reused for every measured local edit. Execution round
trip includes worker messaging; subtracting independently sampled p95 values does
not measure queue delay. Queue waiting, contour versus hillshade worker substeps,
scene attachment rebuilding, and command planning versus patch allocation are
not independently instrumented in this run. Pointer time includes planning,
dirty-range resolution and synchronous snapshot preparation. Those remaining
instrumentation gaps are recorded rather than reported as zero.

Worker build, exact halo reads, initial 2D raster/GC and CPU submission remain
optimization candidates. No preview LOD, sample decimation or saved precision
reduction was introduced. Three remounts returned bounded GPU resource counts;
the final benchmark also disposed the session. Exact measurements are retained in
`results.json` rather than extrapolated into a long-run memory guarantee.

## Reproduction and retained runs

From the worktree root:

```powershell
node scripts/world-map-v2-workbench.mjs --build-only
node scripts/world-map-v2-final-performance.mjs
node scripts/world-map-v2-gap-performance.mjs
```

All completed commands above exited0. Original baseline artifacts:
`.tmp/gap/baseline-evidence/results.json` and PNG. Final artifacts:
`.tmp/gap/performance/{results,stage-metrics,summary}.json` and PNG.
The original baseline command was run before source changes, on parent
`a30cee88b6445b9130d3445512d5893860a5d21b`. Running that same script on the
gap-closure HEAD measures the optimized implementation; it does not reproduce
the parent implementation. A fresh baseline comparison requires a separate
isolated checkout of that parent and redirected outputs inside the authorized
gap-closure worktree `.tmp/`; do not reset either existing worktree.
Original profiler: `.tmp/gap/profile/{cpu-profile,analysis}.json`, with the original
built JS retained beside it. Optional profiling command:
`$env:WMV2_CPU_PROFILE='1'; node scripts/world-map-v2-gap-performance.mjs`.

Intermediate results are retained: 150.8760 ms initial optimization,
144.6021 ms intermediate, and 164.9747 ms while typecheck/lint competed for CPU
(`.tmp/gap/performance-contended`). The146.0233ms pre-commit quiet run is also retained in `.tmp/gap/performance-precommit`. The final run above was repeated on the committed source HEAD, and is not a selected
subset of those samples. This is single-machine engineering evidence, not a
universal performance guarantee.

Disk paging throughput and its larger bounded fixture are recorded separately in
`GAP_CLOSURE_STREAMING_REPORT.md`. Production performance approval remains open.

GPU upload completion is not independently measured; deferred driver upload occurs during renderer submission. No GPU timestamp-query or presentation benchmark is claimed.
