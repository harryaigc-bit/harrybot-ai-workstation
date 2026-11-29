# Unified WorldMap performance evidence

Source: `c2d0fa078915f451569652ee32f7b13f3a65bcf4`. Gate **PARTIAL**:
the 100 ms candidate p95 remains unmet. No saved resolution, slow sample or integrity
check was removed. GPU presentation is NOT_MEASURED.

## Same original fixture

Actual standalone Electron 33.4.11,768×768 cells/769² samples,16 owner pages, nine
terrain display tiles,19 semantic objects, two 560² canvases. Twelve alternating real
2D/3D mouse brushes at the same coordinates, radius 8/strength 2. Wall-clock time spans
pointer dispatch through the unchanged both-view revision polling. All 12 samples
remain, so the stated nearest-rank p95 is the maximum of this small sample.

Hardware: Ryzen 9 8945HX,32 logical CPUs,33,521,246,208 RAM bytes, Windows 10.0.26200,
RTX 5070Ti Laptop via ANGLE/D3D11; viewport 1366×937, DPR 1.5. Runs were sequential on
the same machine, without simultaneous builds/tests during the final measurements.

| Metric                      | Reproduced gap-closure baseline | Final committed source |
| --------------------------- | ------------------------------: | ---------------------: |
| Both-view brush p95         |                     118.6882 ms |            117.9413 ms |
| Relative improvement        |                               — |                0.6293% |
| Explicit Save               |                     315.3308 ms |            287.9485 ms |
| CPU renderer submission p95 |                        20.30 ms |               19.40 ms |
| Verified load, final        |                               — |               66.80 ms |
| Sampled JS heap used        |                         86.4 MB |                81.4 MB |

The prior accepted report's131.5596 ms and the original pre-gap759.6881 ms are historical
measurements, not substituted baselines. The new pre-change reproduction was118.6882 ms.
The 0.63% change is small and not evidence of a statistically established speedup.
The final 117.94 ms is still above the candidate target.

Final twelve samples, ms:
117.9413,112.6013,106.7767,98.9866,99.8007,92.2749,
98.9539,93.0354,99.1422,103.3688,97.0055,95.3452.

Command: `node scripts/world-map-v2-gap-performance.mjs`, exit 0. The script was not
changed to produce this result. The baseline ran on the accepted pre-change built
implementation; the final build and repeat ran on the exact committed source.
Artifacts: `.tmp/unified/baseline-performance/results.json` and
`.tmp/unified/same-fixture-final/{results,stage-metrics}.json` plus PNG.

## Larger scene-bearing paged fixture

1536×1024 cells,1537×1025=1,575,425 samples,35 immutable backing owner pages, at most
8 resident/2.5 MiB sample pages,19 semantic objects. The 2D viewport contains nine
tiles; the actual union with 3D visibility contains 12 tiles. These extra visible
tiles are retained, not excluded to manufacture a faster result. Same two 560²
surfaces,12 alternating real brushes, same pointer/poll latency definition.

| Metric                              | Before bounded window copy | Final committed source |
| ----------------------------------- | -------------------------: | ---------------------: |
| Both-view brush p95                 |                188.2343 ms |            184.8954 ms |
| Relative improvement                |                          — |                1.7738% |
| Save                                |               1089.2786 ms |           1118.3950 ms |
| Verified load                       |                  120.40 ms |              136.50 ms |
| Sampled JS heap used /total         |                 103/123 MB |             109/131 MB |
| CPU rendering submission p95, final |                          — |               29.30 ms |

Save/load did not improve in this final larger run. The small p95 improvement may
include normal run variance. An intermediate184.3040 ms run is retained separately;
the reported184.8954 ms was repeated on the final committed source, without selecting
the best run or discarding slow samples.

Final twelve samples, ms:
173.2011,184.8954,162.6701,174.7675,169.2634,170.5219,
173.5532,172.8542,169.0426,177.8510,163.1655,182.4513.

Separate observed p95 stages (do not sum independently sampled p95 values):

| Stage                                         | Final p95 |
| --------------------------------------------- | --------: |
| Brush page acquisition + exact planning       |   0.80 ms |
| Authoritative patch validation/mutation       |   0.70 ms |
| Projection page load/validation/halo snapshot | 108.80 ms |
| Worker execution round trip                   |  39.20 ms |
| Worker mesh/normals/contours CPU              |  38.80 ms |
| Changed2D tile raster                         |  12.80 ms |
| 2D composition                                |   6.40 ms |
| Total2D draw                                  |  17.30 ms |
| 3D replacement preparation CPU                |   0.90 ms |
| Last3D renderer submission CPU                |   0.50 ms |

Each local edit rebuilt one tile and reused eleven. Its derivative window caused
eight verified page loads at p95. Main trusted-root/resource validation, page reads,
hash/validity checks and the exact halo copy dominate the paged path. They remain
enabled. Window copying removed per-vertex owner grouping; existing seam/NoData
tests match exact original snapshot, mesh, normal and contour output even at one
resident page. Raster and geometry caches now reuse unchanged buffer identities
after revision retagging. Neither optimization changes authoritative samples.

Separate queue waiting versus IO/hash/halo subdivisions, unified undo-bookkeeping
versus patch allocation, and GPU upload completion are not independently timed.
The original normal-session metrics still report history bookkeeping, but they are
not substituted for missing unified timings. Actual GPU presentation is unmeasured;
`render()` timing is CPU submission. Heap samples exclude peak/native/total process
memory; resident bytes exclude explicit bounded snapshot/IPC copies.

Command: `node scripts/world-map-v2-unified-performance.mjs`, exit 0. Artifacts:
`.tmp/unified/paged-performance-before-window/results.json`,
`.tmp/unified/paged-performance-intermediate/results.json`, and final
`.tmp/unified/paged-performance/results.json` plus actual PNG. This larger fixture
is not a replacement for the original same-fixture comparison.

Three actual unified remounts measured 1461.36/1468.54/1469.31 ms, returning12 uploaded
geometries and zero textures in those reset viewports. Full visible final fixture
used 31 geometries, including scene objects. These observations and final disposal
are not a long-run leak proof or proof that every offscreen resource was uploaded.

## Broader interaction and limits

The 32-check workflow also measured a four-owner seam brush at 806.2021 ms. It rebuilds
multiple tiles and is retained as a slower scenario, not mixed into or removed from
the fixed-center benchmark. Its complete Save 957.81 ms, promotion+first views2124.22 ms,
restart/recovery+views1560.42 ms are in `.tmp/unified/runtime/results.json`. Differences
from the 19-object performance fixture are documented; no100 ms claim uses these.

The source's disk benchmark and crash/quota regressions remain enabled, but their
shared-test-run throughput is not presented as quiet physical disk bandwidth. Old
and current throughput samples depend on OS caches. Further safe performance work
would need separate IO/security-stage profiling or a verified scheduling design;
this delivery does not bypass validation or promise unlimited resident terrain/LOD.

Reproduce from the isolated worktree root:

```powershell
node scripts/world-map-v2-workbench.mjs --build-only
node scripts/world-map-v2-gap-performance.mjs
node scripts/world-map-v2-unified-performance.mjs
```

`final-runtime-perf.json` records exact committed-source command exits;
`performance-summary.json` collects the raw results. Do not run builds or broad
tests concurrently when comparing performance. No production performance acceptance,
GPU-frame guarantee or universal hardware guarantee is asserted.
