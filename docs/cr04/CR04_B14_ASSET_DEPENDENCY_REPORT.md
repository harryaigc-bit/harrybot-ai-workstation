# CR-04 B14 — asset dependency resolution report

## 1. Identity: exact SHA-256 (plus size), never name or project-local id

A dependency record (`assetDependencies`) names one exact asset version: `sha256`, `size_bytes`, plus descriptive `name`, `asset_type`, `mime_type`. Resolution in the target project (`WorldMapImportService.findExactAsset`):

```
ACTIVE, non-deleted asset of the TARGET project
  JOIN its asset versions WHERE hash_sha256 = ? AND size_bytes = ?
ORDER BY (asset id equals the package's asset id) DESC, asset created_at, asset id, version_number DESC
```

Deterministic; the same-id asset wins only as a tie-break among exact matches. Names are never consulted. Assets of another project, recycled/purged assets and assets with the same name/size but other bytes never match (tests: `F. asset dependencies by exact SHA-256`).

## 2. The five cases of the directive

| #   | Case                                                                  | Behaviour                                                                                                                                                                                                                                                                                                                       | Evidence                                                                                      |
| --- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| 1   | exact asset already in the destination project                        | `EXACT_MATCH_IN_PROJECT`; terrain sources, version sources, recipes and model references are remapped to that asset/version; **nothing is imported or duplicated**                                                                                                                                                              | service test (renamed assets match), asset-core test (re-import creates no file/row), E2E P06 |
| 2   | exact asset in another project "through the supported asset workflow" | **Not implemented — no such workflow exists in the application.** The only supported cross-project routes are project clone/import (which already remap assets) and bytes carried in the package. Such a dependency is `UNAVAILABLE` unless bytes are in the package. Documented limitation.                                    | test: other-project bytes never match                                                         |
| 3   | the package includes the bytes                                        | `BYTES_IN_PACKAGE`: verified at staging and again by the asset pipeline, then imported (see §3). An identical existing asset is always preferred (case 1)                                                                                                                                                                       | asset-core two-project test, E2E P02                                                          |
| 4   | the package references an asset whose bytes are unavailable           | no exact match and no bytes (or no asset importer) → `UNAVAILABLE` → **blocker**: only Cancel, commit refused (1311), nothing written. The package is described as **not self-contained**                                                                                                                                       | service + asset-core tests, E2E P05                                                           |
| 5   | referenced asset missing / bytes fail verification                    | export: an asset reference that cannot be pinned to an exact version with a valid SHA-256 **fails the export**; bytes unreadable or differing from the record fail it (1314). Import: bytes whose size or SHA-256 differ → `MAP_IMPORT_ASSET_BYTES_INVALID` (1312) at staging; tampering without re-signing → integrity failure | service tests (5 variants), asset-core corrupted-bytes test                                   |

Nothing is ever substituted ("similar", "same name") and no dependency becomes an empty reference: the legacy "drop the link and warn" behaviour exists **only** for `1.0.0` packages.

## 3. Bytes: export and import through the existing secure asset APIs

Seam (database package, no asset-core dependency): `world-map-package-asset-port.ts` — `PackageAssetBytesReader`, `PackageAssetImporter`, `PackageAssetPort`. Application wiring: `createAssetPackagePort(db, projectRoot)` in `packages/asset-core/src/asset-package-port.ts`, injected by `world-map-handlers.ts#createApp`.

- **Export with bytes** (`includeAssetBytes`): each version is read with `AssetVersionContentService.readExactVersion` (authorized against the project, project-root bounded reader, exact version — never "current", size and hash verified, shared read budget). The exporter checks size and SHA-256 again and refuses on any difference. Limits: 64 MiB per asset (`PACKAGE_ASSET_MAX_BYTES_PER_DEPENDENCY`), whole package ≤ 256 MiB JSON (base64 ≈ +33 %); exceeding either fails the export explicitly (never a partial package).
- **Import of carried bytes** is two-phase so the database part joins the import transaction (`AssetImportService`, new public API):
  1. `stageBytes` — type/size limits, SHA-256 and size equal to the declaration, stored copy re-read and re-hashed, content signature vs extension; written only inside the project's `temp/asset-staging` through the existing ingest helpers;
  2. `placeStagedFile` — moved to a fresh `assets/objects/<uuid>.<ext>`; **no row yet**;
  3. `registerPlacedFile` — **synchronous**, creates the Asset + AssetVersion rows **inside the single import transaction** (shared with the map rows);
  4. on any failure `removePlacedFile` deletes the files (compensation); the database part rolls back.
     Two dependencies with the same bytes share one imported asset. No unrestricted file-system access is introduced: all paths are created and contained by existing helpers; the renderer still exchanges JSON text only.
- Verified end to end on **two real file-backed projects** (`cr04-b14-package-assets.native.test.ts`): files exist with identical bytes, `readExactVersion` reads them back, a failed import leaves no file and no row, a corrupted package writes nothing.

## 4. Exact versions and the two-version asset model

An asset keeps at most two versions (current + previous). A package depends on exact **versions**, so an older version arrives as its **own asset** in the destination (bytes and SHA-256 exact; the lineage "same asset, version 1 of 2" is not recreated). Terrain history needs only the bytes, which is what is guaranteed (historical views in the destination report `availability: AVAILABLE` and identical placement/recipe grids — tested).

## 5. Limitations

- Case 2 above (no cross-project asset workflow exists).
- Multi-file assets (`.gltf` with external buffers/images): each companion file is its own asset and dependency is not tracked; a `.gltf` carried alone is imported with the existing dependency report (`HAS_EXTERNAL_DEPENDENCIES`). `.glb` and PNG are self-contained and covered.
- Per-asset 64 MiB / package 256 MiB ceilings; very large heightmaps or models cannot be packaged with bytes (the package can still be exported without bytes and imported where the exact assets exist).
- Asset `type` is taken from the destination media-type table (a GLB is `OTHER`), not from the package's descriptive `asset_type`.
