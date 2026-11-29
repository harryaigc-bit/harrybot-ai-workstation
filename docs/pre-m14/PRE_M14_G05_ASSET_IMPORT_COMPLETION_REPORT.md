# PRE-M14 — G-05 Asset Import Completion Report

> **Status note (CR-06c):** the 3D statements below describe this milestone. Since CR-06c Main reports
> `capabilities.view3d: READY`, which means exactly the read-only 3D terrain preview inside the World Map page (DEC-09b).
> `terrainEditing3d` is still `NOT_IMPLEMENTED`; there is no 3D editor. See `PRE_M14_CR06C_VIEW3D_CAPABILITY.md`.

| Item   | Value                                                                                                    |
| ------ | -------------------------------------------------------------------------------------------------------- |
| Branch | `pre-m14-g05-asset-import` (worktree `hairuibo-pre-m14-reservation`)                                     |
| Base   | `9534de9` (verified Pre-M14 interface reservation); `pre-m14-interface-reservation` is left untouched    |
| Scope  | G-05 asset import / replace / relink / temporary-promote placeholders. **Not M14, no 3D engine, no UI.** |

## 1. Final flags

Status: **READY for review.**

```
G05_REAL_ASSET_IMPORT=PASS              (real external files → verified project copy; service, IPC, Electron)
G05_REAL_ASSET_REPLACEMENT=PASS         (new version + new file; old bytes kept; UNCHANGED for identical content)
ASSET_VERSION_BYTES_PROTECTED=PASS      (pinned / previous version files re-hashed after replace; overwrite impossible)
TERRAIN_SOURCE_BINDING=PASS             (imported file → bind → normalize → TerrainVersion pins the import's version)
WORLD_MAP_INTERFACE_COMPATIBILITY=PASS  (9 channels unchanged; their native + handler suites pass; used in the G-05 Electron run)
PROJECT_LIFECYCLE_PASS=PASS             (close/reopen, clone, export → import with production services)
ELECTRON_RUNTIME_PASS=PASS              (built app; dialog RESULT injected, see §5.5)
FULL_REGRESSION_PASS=PASS               (104/104 tasks, 0 cached, exit 0, 5517 passed / 0 failed)
HISTORICAL_SEALS_PRESERVED=PASS
3D_RENDERER_IMPLEMENTED=NO
3D_TERRAIN_EDITOR_IMPLEMENTED=NO
REAL_3D_GEOMETRY_CONVERSION=NOT_IMPLEMENTED
```

## 2. Defect root cause

The audit finding (G-05) was confirmed and found to be broader. The M04 IPC handlers never touched a file: they passed Renderer-supplied paths and literal placeholders straight into the database.

| Channel                   | Before (`m13-final` … `9534de9`)                                                                                                                                                           |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `asset:import`            | `AssetService.import(projectId, request.filePath, name, '', 0, '', type, request.filePath, …)`: mime `''`, size `0`, hash `''`, the user's original path stored as `storage_path`, no copy |
| `asset:replace`           | `AssetService.replace(projectId, assetId, request.filePath, '', 0, '')`: same, as a new version                                                                                            |
| `asset:relink`            | stored any Renderer path as `storage_path`, with no content check                                                                                                                          |
| `asset:create-temporary`  | stored any Renderer `tempPath`                                                                                                                                                             |
| `asset:promote-temporary` | created a formal Asset with `storage_path ''`, size `0`, hash `''`, mime `''`                                                                                                              |

A comment in the handlers left the copy, hash and size to "the caller", and no such caller exists. The Renderer could therefore make the database point at any path on the machine, and every record was false. A related gap: `AssetHealthService` checked `existsSync(storagePath)` against the process working directory, so every project-relative path (the M04-mandated form) would have been reported MISSING.

## 3. What changed

### 3.1 Real file pipeline (`packages/asset-core`)

`AssetImportService` (new, main process only) implements M04 §11 / §13 / §42:

```
native dialog (main) → validate: absolute path, exists, regular file, not a link, allowed extension, size limit, not empty
→ stream into temp/asset-staging/<uuid>.part while hashing → fsync
→ byte count must equal the size seen before copying (file changed while copying → refused)
→ re-read and re-hash the STORED copy (must equal the streamed hash)
→ content signature must match the extension (PNG/JPEG/GIF/WEBP/WAV/PDF/GLB/MP4)
→ duplicate check by SHA-256 → never auto-decided
→ rename into assets/objects/<uuid>.<ext> (fresh name, never overwrites; size re-checked)
→ ONE transaction: t_asset + t_asset_version (v1, IMPORT, metadata_snapshot) + current_version_id + tags
→ any failure: staged / moved file removed (compensation), no row written
```

The other operations reuse the same pipeline:

- **Replace:** a verified copy under a new object path, then `AssetService.replace` and the version snapshot in one transaction. Identical content returns `UNCHANGED` with no version created; an inactive asset is refused.
- **Relink:** the chosen file must have exactly the recorded SHA-256 and size. A verified copy is made, and the Asset plus its current version (when it pointed at the same file) are moved onto it.
- **Temporary results:** `registerTemporaryFile` accepts only regular files inside the project's `temp/`, never in staging, and records size and SHA-256. `promoteTemporary` re-verifies the hash and creates the Asset plus version 1 (PROMOTE) from a verified copy.
- **Duplicates:** with no decision, `importStaged` returns `DUPLICATE_DECISION_REQUIRED`, keeps the verified staged copy, and writes no record. `SKIP` returns the existing asset, `KEEP_BOTH` creates a new asset and file, and `REPLACE` writes a new version (`SKIPPED_DUPLICATE` if the content is identical).
- **Diagnostics:** `cleanupStaging()` removes leftover `.part` files from an interrupted run (called once per project session). `listOrphanObjects()` lists object files that no row references (a crash between move and commit); nothing is deleted.

Other properties:

- **Provenance:** the immutable `t_asset_version.metadata_snapshot.source` holds `{operation, originalName, extension, storedAt, completeness, dependencies}`. The external path is **never** stored, and the user-editable `t_asset.metadata` is not used.
- **Project boundary:** every project-side path is canonicalized and contained. No `..`, and no symlink or junction on any component under the project root.
- **Allow-list** (`asset-media-types.ts`):
  - Image: png, jpg, jpeg, gif, webp (256 MiB).
  - Audio: mp3, wav, ogg, flac, m4a (2 GiB).
  - Video: mp4, mov, webm, mkv (8 GiB).
  - Document: pdf, txt, md (256 / 64 MiB).
  - Workflow: json (64 MiB).
  - 3D: glb, gltf, obj, fbx, stl, plus companion bin and mtl (2 GiB).
  - PNG, GIF and JPEG dimensions are read from the header. Audio/video duration is not probed (null).

`AssetService.import/replace` (service API) are unchanged. `AssetHealthService` takes an optional `projectRoot`, so relative paths resolve inside the project; absolute legacy paths behave as before. The terrain replace guard from `9534de9` is kept.

### 3.2 3D source compatibility (no geometry work)

`inspectMap3DSourceDependencies` (new, pure, `world-map-core`) reuses the B06 reference policy and never follows a reference:

- **GLTF / GLB:** `buffers[].uri` and `images[].uri` (GLB from its JSON chunk).
- **OBJ:** every `mtllib`.
- **STL:** standalone.
- **FBX:** `NOT_INSPECTED`. FBX may embed or reference media, and there is no parser here, so it is never claimed self-contained.

The import records each reference as `EMBEDDED`, `PRESENT` (a regular file beside the source), `MISSING` or `UNSAFE` (URL, absolute path, traversal). The file's completeness is `SELF_CONTAINED`, `HAS_EXTERNAL_DEPENDENCIES`, `NOT_INSPECTED` or `NOT_APPLICABLE`. Companion files are **not** imported implicitly; the user imports them as their own Assets (`bin` and `mtl` are allowed). Malformed content is `NOT_INSPECTED`, never "self-contained". Stored originals are what B06 binding reads, so the existing adapters validate them unchanged.

### 3.3 IPC / preload (`apps/desktop`)

`asset-file-handlers.ts` (new) owns the five file channels; `asset-handlers.ts` keeps the other 22 and registers this module. The channel names and preload method names are unchanged; only the request and response types changed (no UI consumed them).

| Channel                            | Request                                                                                | Response                                                                                                                                        |
| ---------------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `hairuibo:asset:import`            | `{projectId, name?, description?, tags?, duplicateDecision?, stagingId?}`: **no path** | `CANCELLED` / `DUPLICATE_DECISION_REQUIRED{stagingId, duplicateInfo}` / `IMPORTED` / `REPLACED_DUPLICATE` (+`storedFile`) / `SKIPPED_DUPLICATE` |
| `hairuibo:asset:replace`           | `{projectId, assetId}`                                                                 | `CANCELLED` / `REPLACED{previousVersionId, storedFile}` / `UNCHANGED`                                                                           |
| `hairuibo:asset:relink`            | `{projectId, assetId}`                                                                 | `CANCELLED` / `RELINKED`                                                                                                                        |
| `hairuibo:asset:create-temporary`  | `{projectId, tempPath (inside temp/), type, …}`                                        | temp result                                                                                                                                     |
| `hairuibo:asset:promote-temporary` | `{projectId, tempResultId, name, …}`                                                   | asset + `storedFile`                                                                                                                            |

The native dialog opens in the main process on the requesting window (Chinese title and button, filters from the allow-list). Cancelling is a typed `CANCELLED`, never an error. A duplicate's staged copy is kept under a `stagingId` for a decision without a second dialog. It is dropped on project close, on a session change, or when the decision is made.

Every one of the five channels checks, in this order, **before any dialog or file access**:

1. trusted sender (an app `BrowserWindow`);
2. request object and `projectId`;
3. open project;
4. same project;
5. not read-only;
6. field shapes.

Errors reach the Renderer as `AssetIpcError`, an Error whose message is the JSON `{code, message (Simplified Chinese), context}`.

New codes (`HAIRUIBO_ASSET_E_0021` to `0026`): `ASSET_TYPE_UNSUPPORTED`, `ASSET_FILE_TOO_LARGE`, `ASSET_READ_ONLY`, `ASSET_IPC_SENDER_INVALID`, `ASSET_REQUEST_INVALID`, `ASSET_IMPORT_STAGING_NOT_FOUND`.

No migration was needed: `t_asset`, `t_asset_version` and `t_temporary_asset_result` already have every column. `@hairuibo/world-map-core` moved from asset-core's devDependencies to dependencies (lockfile: one entry moved).

### 3.4 Other corrections

- `AssetHealthService` resolves project-relative storage paths against the open project root (see §2).
- An M13 test (`execution-production/tests/repository.test.mjs`) was reviewed per instruction §8; see §5.6.
- The database layer's English errors (for example `Failed to create asset: FOREIGN KEY…`) no longer reach the user. Every database failure surfaces as the Chinese rollback message, with the original error in `context`.

## 4. Not implemented / not changed

| Item                                           | Status                                                                                                             |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 3D renderer / Three.js / WebGL / UE5 / Blender | **NOT IMPLEMENTED**                                                                                                |
| 3D terrain editor                              | **NOT IMPLEMENTED**                                                                                                |
| Geometry conversion / mesh processing          | **NOT IMPLEMENTED.** Originals are stored as-is; only references are listed.                                       |
| Automatic import of GLTF/OBJ companion files   | not done by design (reported; the user imports them explicitly)                                                    |
| FBX reference inspection                       | `NOT_INSPECTED` (honest)                                                                                           |
| Audio / video duration probing                 | not implemented (null)                                                                                             |
| Asset UI / Open Design pages                   | unchanged (no Renderer screen calls these channels yet)                                                            |
| Terrain bind / normalize over IPC              | still service-level (not exposed); the chain is proven with real files at service level and after the Electron run |

## 5. Evidence

All logs and artifacts are in `.tmp/pre-m14-impl/` (gitignored). The rules file `开发临时文件桌面生成限制.txt` could not be found on this machine (searched the Desktop, `开发指令文件`, the user profile and `D:\`). The rule applied is the one already in force: temporary output only in the worktree's `.tmp/` (M08 rule #8), and nothing generated on the Desktop.

### 5.1 Focused suites (final code)

| Suite                                                                   | Infrastructure                                                                                    | Result |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------ |
| `asset-core/src/pre-m14-g05-asset-import.native.test.ts`                | file-backed better-sqlite3, production migrations, real files                                     | 13/13  |
| `desktop/.../asset-file-handlers.native.test.ts`                        | real handlers + real `AssetImportService` + real DB/files (`ipcMain` and dialog result faked)     | 8/8    |
| `desktop/.../pre-m14-g05-lifecycle.native.test.ts`                      | real `ProjectDuplicateService`, `ProjectExportService` → `ProjectImportService`, all contributors | 3/3    |
| `world-map-core/src/pre-m14-g05-source-dependencies.test.ts`            | pure                                                                                              | 4/4    |
| `desktop/.../asset-handlers.test.ts` (other 22 channels + registration) | handler wiring                                                                                    | 31/31  |
| `execution-production/tests/repository.test.mjs`                        | real schema                                                                                       | 5/5    |

### 5.2 Real file import, rejection and rollback

- **Import:** a PNG with a Chinese name gets stored at `assets/objects/<uuid>.png`. The stored bytes are re-hashed from disk, and SHA-256, size, MIME and width/height match on `t_asset` and on version 1 (`IMPORT`, `current_version_id` set). `metadata_snapshot.source.originalName` is kept. The external path appears in no row, and deleting the external original leaves the project copy valid. JPEG dimensions are read from SOF0.
- **Rejected inputs**, each with no row, no staging file and no object:

  | Input                  | Message                            |
  | ---------------------- | ---------------------------------- |
  | `.exe`                 | 不支持的文件类型：.exe             |
  | no extension           | 不支持没有扩展名的文件             |
  | renamed text as `.png` | 文件内容与扩展名 .png 不符         |
  | empty file             | 所选文件为空                       |
  | missing file           | 找不到所选文件，可能已被移动或删除 |
  | directory              | 所选路径不是文件                   |
  | over the size limit    | 文件过大：…                        |

- **Link escape:** `assets/` replaced by a Windows **junction** pointing outside the project is refused (路径不安全：项目目录中存在符号链接), with nothing written outside. A file-symlink _source_ is refused by code, but its test could not create a symlink on this machine (EPERM without the Windows privilege), so that test is vacuous here. The junction test is the effective proof.
- **Rollback**, each leaving 0 rows, 0 objects and 0 staging files:

  | Failure                                  | Message                              |
  | ---------------------------------------- | ------------------------------------ |
  | interrupted copy (partial write + throw) | 复制文件失败，导入已取消             |
  | source changed while copying             | 文件在复制过程中发生变化，导入已取消 |
  | failed move                              | 移动文件到项目素材目录失败，已取消   |
  | real database failure (FK)               | 写入素材记录失败，导入已回滚         |

### 5.3 AssetVersion byte protection

- **Replace:** a new version 2 under a new file, and `previousVersionId` = version 1. Version 1's row (path and hash) is unchanged and its file still hashes to the original. Identical content returns `UNCHANGED`; a recycled asset is refused (素材不处于可用状态，无法执行此操作).
- **Relink:** different content is refused (所选文件与素材记录的内容不一致，无法重新链接). The identical file found elsewhere is re-attached through a verified copy; the Asset and its current version point at it and health is HEALTHY.
- **Temporary results:** only `temp/` files register (an outside file, `assets/…`, `temp/../…` and staging are refused). Promotion creates version 1 (`PROMOTE`) from a verified copy. A temp file modified after registration is refused (临时结果文件已被修改，不能转为正式素材), and a second promotion is refused.
- **Legacy records:** a placeholder record (`''` hash, 0 size, outside path) is left exactly as it was. It can get real content only through a verified replace (version 1 by REPLACE) and can never be relinked to arbitrary content. `LEGACY_UNPINNED` terrains are unchanged (no rewrite).
- **Diagnostics:** a leftover `.part` is removed by `cleanupStaging`; an unreferenced object file is reported by `listOrphanObjects`.

### 5.4 Terrain source chain (real files)

The chain is: external STL → `importFile` → B06 `bindSource` → B07 `normalizeTerrain`.

- The TerrainVersion pins **the import's own version 1**: same version id, hash and size. No extra `TERRAIN_SOURCE_PIN` row is needed any more.
- Validation: READY / PINNED / `contentVerified`.
- `replaceFromFile` → v1 bytes intact, terrain still at version 1 on the v1 asset version, warning `ASSET_REPLACED_AFTER_PIN` (never redirected).
- Re-bind + `renormalizeTerrain` → TerrainVersion 2 pins asset version 2, and version history hashes are [v1, v2].
- 3D sources:
  - GLTF reports `mesh.bin` PRESENT, the data-URI buffer EMBEDDED, `textures/rock.png` MISSING and an `https://` image UNSAFE; dependencies are not auto-imported.
  - GLB is SELF_CONTAINED.
  - OBJ: `scene.mtl` PRESENT, `missing.mtl` MISSING.
  - FBX is NOT_INSPECTED, STL is SELF_CONTAINED, and a 16-bit heightmap PNG reads as 65×65.
  - A fake `.glb` is refused.

### 5.5 IPC, security and Electron runtime

**IPC against real services** (8/8):

- registration: exactly the 5 file channels;
- cancel → `CANCELLED` with no row; import → `IMPORTED` with a verified copy, and no external path in the response;
- duplicate → `DUPLICATE_DECISION_REQUIRED` with a staged copy, then a decision by `stagingId` with **no second dialog**. A missing decision, or a stale `stagingId` (待确认的导入已失效，请重新选择文件), is refused;
- the staged copy is discarded on project close and on a session change;
- replace and relink through the dialog;
- temporary register and promote.

For all 5 channels, these are rejected **before any dialog**, with no row written:

| Case               | Code / message                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------ |
| untrusted sender   | `ASSET_IPC_SENDER_INVALID`, 请求来源无效                                                               |
| another project    | `ASSET_PROJECT_MISMATCH`, 请求的项目不是当前打开的项目                                                 |
| non-object request | `ASSET_REQUEST_INVALID`                                                                                |
| read-only project  | `ASSET_READ_ONLY`, 当前项目为只读，无法修改素材                                                        |
| no open project    | 当前没有打开的项目                                                                                     |
| bad fields         | 请求无效：缺少字段 assetId; 重复文件的处理方式只能是 SKIP、KEEP_BOTH 或 REPLACE; tags 必须是字符串数组 |

**Electron runtime smoke: PASS.** Scripts: `scripts/pre-m14/g05-{prepare-runtime,runtime-smoke,verify-runtime}.mjs`; results in `.tmp/pre-m14-impl/artifacts/g05-*.json`.

- **Setup:** the built app (real Main, Preload and sandboxed Renderer), a project created by `ProjectService` with an isolated userData, and real external files outside the project. Automation cannot click a native dialog, so only the _return value_ of `dialog.showOpenDialog` is set in the main process. The handler still calls it, and every call was owned by the requesting window.
- **In the app:**
  - cancel → `CANCELLED`;
  - import of a real STL and a PNG (hashes equal the external files, stored bytes re-hashed, width 48, no external path);
  - duplicate → staged → `SKIP`;
  - `.exe` → `E_0021` 不支持的文件类型：.exe;
  - a missing field → 请求无效：缺少字段 assetId;
  - replace → version 2 (v1 bytes still on disk);
  - health deep-verify HEALTHY (project-relative path resolved);
  - `loadWorldMapRendererView` works (view3d NOT_IMPLEMENTED);
  - read-only project → `E_0023` 当前项目为只读，无法修改素材, with **no dialog opened**;
  - no staging file left; pageErrors 0, consoleErrors 0, fatal 0.
- **After the app closed** (Node ABI restored): the version rows `[1 IMPORT, 2 REPLACE]` carry the external files' SHA-256 and the files on disk match. The IPC-imported asset was bound and normalized: TerrainVersion 1 pins the IPC-created version 2, and validation is READY / PINNED / `contentVerified` with no issues.

### 5.6 Project lifecycle (production services)

- **Close and reopen:** 2 assets and 3 versions; every path is relative and resolves inside the project with its recorded hash; deep health HEALTHY; terrain READY / PINNED.
- **Clone and export → import:**
  - new asset and version ids, versions joined to the copied assets, current pointers resolve;
  - all 5 paths are relative, **inside the copy**, with matching hashes (no cross-project file reference);
  - `foreign_key_check` is empty;
  - the pinned TerrainVersion points at the copied version 1 and validates READY against the copy;
  - in the copy, health goes HEALTHY → CORRUPT (same size, different bytes) → MISSING (deleted);
  - the source's rows and files are unchanged.

### 5.7 M13 migration-order test review (§8)

The earlier change pinned the list _after_ M13 to exactly `[pre_m14_world_map_integration]`. That enforced history but would have broken on the next additive migration. It now asserts:

1. `m13_a02_execution` is still at index 31 (migration 32): nothing was inserted before it.
2. It directly follows `m11_a07_workflow`.
3. Every later migration sorts after `m13_a02_execution`, which is the order the runner applies.

The sealed intent ("appends the execution tables after M11 without touching history") is enforced exactly, and future milestones may append. No other historical assertion was changed.

### 5.8 Full forced regression

`npx turbo run build typecheck lint test --force --concurrency=1` (log `.tmp/pre-m14-impl/g05-full-regression.log`)

| Run           | Result                                     | Cause / action                                                                                                                                                                 |
| ------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1             | exit 1 at 1162s, 99/103 tasks              | `@hairuibo/desktop#lint`: an unnecessary type assertion and a type-parameter name in the new `asset-file-handlers.ts`; fixed (log `g05-full-regression-run1-desktop-lint.log`) |
| **2 (final)** | **104/104 tasks, 0 cached, exit 0, 1235s** | 5517 passed, 0 failed                                                                                                                                                          |

| Package                    |  M13 A09 | Pre-M14 (`9534de9`) |     G-05 | Failed |                          Δ vs Pre-M14 |
| -------------------------- | -------: | ------------------: | -------: | -----: | ------------------------------------: |
| `@hairuibo/asset-core`     |      231 |                 238 |      251 |      0 |                                   +13 |
| `@hairuibo/desktop`        |      563 |                 600 |      606 |      0 | +6 (−6 placeholder tests, +1, +8, +3) |
| `@hairuibo/world-map-core` |      349 |                 391 |      395 |      0 |                                    +4 |
| `@hairuibo/database`       |     1322 |                1333 |     1333 |      0 |                                     0 |
| `@hairuibo/ipc-contracts`  |       42 |                  43 |       43 |      0 |                                     0 |
| other 21 packages          |     2889 |                2889 |     2889 |      0 |                                     0 |
| **Total**                  | **5396** |            **5494** | **5517** |  **0** |                               **+23** |

No package is below baseline. Lint warnings: 0. Prettier is clean (the pre-commit hook enforces `prettier --check .`).

### 5.9 Historical preservation

| Check                                                                                                                                 | Result                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| M09–M13 seal tags and m09–m13 final tags                                                                                              | identical tag objects and targets (`.tmp/pre-m14-impl/tags-g05.txt`) |
| `integration/m13`, `pre-m14-interface-reservation`                                                                                    | `ab82902` and `9534de9`, untouched                                   |
| Migrations, B14 package spec, Director Core / prompt-engine, M10 Portfolio, M11 workflow, M12 ComfyUI, M13 execution source, renderer | 0 files changed versus `9534de9`                                     |
| FACS                                                                                                                                  | not merged                                                           |
| M14 / Open Design / 3D engine                                                                                                         | not started                                                          |

## 6. Remaining limitations

1. **No Renderer UI calls the asset channels yet.** M14 binds them; the contract is typed and tested.
2. **The native dialog cannot be driven by automation.** The Electron run injects the dialog's result in the main process; everything after it (handler, copy, verification, records) is real.
3. GLTF/OBJ companion files must be imported explicitly. The report tells the user which are present, missing or unsafe. FBX references are not inspected.
4. Audio/video duration is not probed (null). WebP dimensions are not read.
5. Very large files are streamed (no full read), but there is no progress event yet.
6. The file-symlink _source_ test is vacuous on this machine (no symlink privilege); the junction escape test is effective.
7. Terrain bind / normalize are still service-level. Exposing them is a thin wrapper now that real assets exist (audit R-3/R-4), and is not part of G-05.
8. The other 22 asset channels keep the M04 error transport (the G-01 envelope work is separate).

## 7. M14 readiness

| M14 UI operation                                      | Interface                                                         | State                                        |
| ----------------------------------------------------- | ----------------------------------------------------------------- | -------------------------------------------- |
| Import a reference / media / 3D source file           | `importAsset` (dialog in main; duplicate decision by `stagingId`) | READY                                        |
| Replace an asset's file (new version)                 | `replaceAsset`                                                    | READY                                        |
| Re-attach a missing file                              | `relinkAsset` (identical content only)                            | READY                                        |
| Asset health with real verification                   | `getAssetHealth` (project-relative paths fixed)                   | READY                                        |
| Promote a generated result from `temp/`               | `createTemporaryAsset` / `promoteTemporaryAsset`                  | READY (no generator writes temp results yet) |
| Show 3D source completeness                           | `storedFile.dependencyReport`                                     | READY                                        |
| World Map 9 channels                                  | unchanged                                                         | READY                                        |
| Bind an imported 3D file to a map terrain from the UI | B06/B07 services                                                  | service-level only (next: thin IPC wrappers) |
| 3D renderer / terrain editor / geometry conversion    | —                                                                 | NOT IMPLEMENTED (separate engine)            |

## 8. Commits

| Commit    | Content                                                 |
| --------- | ------------------------------------------------------- |
| `db9a4b5` | G-05 implementation and tests (the verified code state) |
| (next)    | This report                                             |

Branch `pre-m14-g05-asset-import`, based on `9534de9`. `9534de9` → `db9a4b5`: 25 files changed, 3642 insertions(+), 279 deletions(-).

- `A` apps/desktop/src/main/ipc/asset-file-handlers.native.test.ts
- `A` apps/desktop/src/main/ipc/asset-file-handlers.ts
- `M` apps/desktop/src/main/ipc/asset-handlers.test.ts
- `M` apps/desktop/src/main/ipc/asset-handlers.ts
- `A` apps/desktop/src/main/ipc/pre-m14-g05-lifecycle.native.test.ts
- `M` packages/asset-core/package.json
- `A` packages/asset-core/src/asset-file-ingest.ts
- `M` packages/asset-core/src/asset-health-service.ts
- `A` packages/asset-core/src/asset-import-service.ts
- `A` packages/asset-core/src/asset-media-types.ts
- `M` packages/asset-core/src/index.ts
- `A` packages/asset-core/src/pre-m14-g05-asset-import.native.test.ts
- `M` packages/asset-core/tsconfig.json
- `M` packages/error-codes/src/error-codes.ts
- `M` packages/execution-production/tests/repository.test.mjs
- `M` packages/ipc-contracts/src/index.ts
- `M` packages/ipc-contracts/src/requests.ts
- `M` packages/ipc-contracts/src/responses.ts
- `A` packages/world-map-core/src/import-3d/map-3d-source-dependencies.ts
- `M` packages/world-map-core/src/index.ts
- `A` packages/world-map-core/src/pre-m14-g05-source-dependencies.test.ts
- `M` pnpm-lock.yaml
- `A` scripts/pre-m14/g05-prepare-runtime.mjs
- `A` scripts/pre-m14/g05-runtime-smoke.mjs
- `A` scripts/pre-m14/g05-verify-runtime.mjs
