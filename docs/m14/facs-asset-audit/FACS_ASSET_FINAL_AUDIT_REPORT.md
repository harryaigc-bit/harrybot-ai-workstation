# FACS art-head assets — final cleanup audit (read-only)

Baseline: `integration/m14` @ `10ba826`. **Nothing was deleted, moved, renamed or modified** under `D:/hairuibo-3d-assets` (or on `C:`). A full
SHA-256 / size / mtime inventory of all 13,627 files under `facs-head`, `facs-data` and `validation` taken before and after the audit is identical
(0 added, 0 removed, 0 changed). `main` was not touched, nothing was pushed or released, no real user database was opened. Remaining UI issues are
deferred and not treated as accepted. Machine-readable results are next to this report (see §9).

## 1. Result

| Class                                  |     Files |       Size | What it is                                                                                                                         |
| -------------------------------------- | --------: | ---------: | ---------------------------------------------------------------------------------------------------------------------------------- |
| **SAFE_TO_DELETE**                     | **3,343** | 1,773.7 MB | rejected-candidate material, working data, declared temporary copies, tool-environment leftovers; in four tranches T1–T4 (§6)      |
| **MUST_RETAIN**                        |    **75** | 1,576.9 MB | the final head + validation set, canonical FACS references, the disc image, cleanup records, the licence / provenance records (§5) |
| **BLOCKED**                            | **6,004** |   294.3 MB | a live tool dependency (5,969), two undocumented third-party packages (32), the purchased E1 original and its derivatives (3) (§7) |
| **Total** (`facs-head`, junction-free) | **9,422** | 3,644.9 MB | every file is classified exactly once                                                                                              |

If every blocker is resolved to "delete", `facs-head` shrinks to the **75 MUST_RETAIN files (1,576.9 MB)** — the minimum set (§5).

## 2. Final head — rechecked

| Check                                         | Result                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Files in `production/`                        | 51, all present; `SHA256.json` lists 36 deliverables — **36/36 match**; the 51-file snapshot in `KEEP_MANIFEST.txt` shows no drift                                                                                                                                                                                         |
| Immutable source                              | `C:\…\3D_ScanStore_FemaleHead\FBX\6.fbx` exists, SHA-256 `22dc49db…dae` = recorded value (untouched)                                                                                                                                                                                                                       |
| Immediate ancestor                            | `Desktop\harryblender\cf01_final\socket_precision_candidate.blend` exists, SHA-256 `6d6eebe4…` = `geometry_provenance.json`                                                                                                                                                                                                |
| Runtime copy in the repository                | `apps/desktop/resources/facs-head/CF01_FACS_ART_HEAD_Production.glb` = production GLB (`0d5f6e66…ef03`); `correctives.json` (`1caa6419…`) = `production/eye_combination_corrective_mapping.json`                                                                                                                           |
| Runtime references to `D:/hairuibo-3d-assets` | **none at run time.** The app reads only its own bundled `resources/facs-head`. The only strings that name the folder are two provenance paths of the FACS 2002 PDFs in `production-dataset.ts` (metadata, with SHA-256) and test fixtures; the optional asset test takes `CF01_PRODUCTION_GLB`                            |
| Dependencies of the head                      | no file in `production/` names any candidate, ICT, E1 or any file in `exports/`, `handoff/`, `manifests/`, `source/`, `temp/`; its scripts read only `production/` (plus the `hairuibo-3d` worktree, see §7)                                                                                                               |
| Executed on a **copy** of `production/`       | `verify_manifest.py` PASS (36 files + immutable `6.fbx`); Blender (`D:\blender`) `validate_production.py`: structure PASS (107,376 vertices, 0 refs), semantics 84/84, drivers PASS (16 poses, 0 broken refs), readback PASS (meshes, UV corners, morphs, textures, 8 animations); `cf01-asset-compatibility.test.ts` PASS |
| Integrity of retained records                 | `KEEP_MANIFEST.txt`, `DELETE_MANIFEST.txt`, `CLEANUP_DRY_RUN_REPORT.txt` unchanged                                                                                                                                                                                                                                         |

### Licences and provenance of the head

- **ICT-FaceKit (MIT)** is the donor of candidates C1 / D1 / D2 only. The head is `6.fbx`-derived and contains no ICT data, so it carries no ICT notice. The MIT
  notice (one canonical `LICENSE`), the ICT README, credits and the pinned-commit decision record are all retained (§5).
- **Finding L-1 — licence of the head's own source is not recorded.** The head derives from the `3D_ScanStore_FemaleHead` pack. No licence / EULA / readme exists
  in that Desktop folder (only `FBX`, `Blender`, `Marmoset`, `OBJ`, `Textures`, `ZTL`) and none in `production/` or anywhere in `facs-head` (a search for
  "licen / purchase / copyright" in the production records finds nothing). The head is shipped as an app resource, so the purchase licence should be archived. This
  does not depend on any deletion and I did not invent a record.
- **Finding L-2 — two provenance inputs are unrecoverable.** `production/validation/source_integrity.json` names `Candidate_B_final_repair_candidate_v028.blend`
  (`3ea3aee6…8f7c`) and `source/CF01_FACS_PRODUCTION.blend` (`041a3419…dc81`); neither exists, and none of the 9,422 files has either hash. Documented only.
- **FACS 2002 manual and guide** (Ekman / Friesen / Hager, © 2002): retained as local references only; the canonical dataset cites them by path and SHA-256. They are
  not part of the shipped package.

## 3. Reconciliation with the current filesystem

- **9,422 files** under `facs-head` (PowerShell and the earlier audit agree). A naive recursive walk reports **13,405** because
  `temp/d2-setup-audit/python/cpython-3.11-windows-x86_64-none` is a **directory junction** to `…/cpython-3.11.16-windows-x86_64-none` (3,983 files seen twice). Any
  deletion tool must not follow it (§8).
- **No drift since the cleanup of 2026-10-07:** newest modification time is `CLEANUP_DRY_RUN_REPORT.txt`; every file is listed in `KEEP_MANIFEST.txt` with an unchanged
  size; none of the 7,730 files of `DELETE_MANIFEST.txt` exists any more. `KEEP_MANIFEST` statuses: production `ABSOLUTE_PROTECT` (51), references `HOLD_NON_DERIVED` (16),
  `temp/` tool environment `HOLD_NON_DERIVED` "active Blender MCP environment and third-party skill repository" (8,901), and `HOLD_SCOPE_REVIEW` for 451 files
  (`exports` 5, `handoff` 176, `manifests` 2, `source` 140, `temp` 128) — **this audit is that scope review**.
- **The 183 previously classified files** (167 SAFE / 6 MUST_RETAIN / 10 BLOCKED): all 183 present with unchanged SHA-256. Now:

| Previous → now            | Files | Why                                                                                                                                   |
| ------------------------- | ----: | ------------------------------------------------------------------------------------------------------------------------------------- |
| SAFE → SAFE               |   166 | unchanged                                                                                                                             |
| SAFE → MUST_RETAIN        |     1 | `handoff/…/ict-official-readme.md`: now the single retained copy of the ICT README (its twin in `source/C1` is proposed for deletion) |
| MUST_RETAIN → MUST_RETAIN |     6 | unchanged                                                                                                                             |
| BLOCKED → SAFE            |     9 | the 8 hash / integrity indexes (their referents are now all decided) and `manifests/d1-temp-morph-manifest-v0.json`                   |
| BLOCKED → MUST_RETAIN     |     1 | `manifests/candidate-a-rejected-archive.json`: the compact decision record of rejected candidate A                                    |

Result for the former 183: **175 SAFE, 8 MUST_RETAIN, 0 BLOCKED** (`FACS_PRIOR_183_RECONCILIATION.csv`).

## 4. Classification of `source/` and `temp/` (the outstanding audit)

How each file was judged: (1) no retained text file and no hash in `production/`, `references/`, `facs-data/`, `validation/` or the repository cites it; (2) it is not in
the lineage `6.fbx → socket_precision_candidate.blend → head`; (3) it carries no unique licence / provenance duty; (4) it is not a live dependency of anything configured on
this machine (the Codex configuration was searched for paths into the folder); (5) a duplicate is SAFE only while one identical copy is retained.

| Group                                              |           Files |     Size | Class             | Basis                                                                                                                                                                                                      |
| -------------------------------------------------- | --------------: | -------: | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `source` candidate A (MPFB/MakeHuman)              |              36 |  56.3 MB | SAFE              | 15 rejected iterations + open-source upstream originals / licence texts; record kept in `candidate-a-rejected-archive.json`                                                                                |
| `source` C1 (ICT-FaceKit, MIT)                     |    58 (+1 MUST) | 138.5 MB | SAFE              | 56 model files re-obtainable (repo + commit `da5f95a6…` + 59 included files recorded in the retained `c1-license-decision.json`); `LICENSE` / `README` are duplicates; `CREDITS.md` retained               |
| `source` D1, D2                                    | 2 + 4 (+3 MUST) |   5.7 MB | SAFE              | failed candidates; the unique provenance JSONs (3) are retained; `LICENSE` copies are duplicates of the canonical one                                                                                      |
| `source` B1 ("Rain v3.3" zip + 22 files)           |              24 | 135.5 MB | **BLOCKED**       | no source / licence / purchase record anywhere → re-obtainability cannot be shown                                                                                                                          |
| `source` B2 (char.blend + morphs)                  |               8 |  28.7 MB | **BLOCKED**       | same                                                                                                                                                                                                       |
| `source` E1 (purchased "Human Rig Face")           |           1 + 2 |  12.1 MB | **BLOCKED**       | commercial terms not archived (user statement only); the two derived blends are pinned by hash in the retained `source-model-reference.md`; the identical `working/` copy (4.0 MB) is SAFE                 |
| `temp` working data (candidate A, D2, E1, scratch) |             135 | 179.0 MB | SAFE              | 92 top-level files + `candidate-d2`, `candidate-e1-preflight-v001`, `e1-handoff-v001`, `handoff-v002`, `f01-smoke`, `skill-selftest`, `__pycache__`; nothing cites them                                    |
| `temp/d2-setup-audit` **live MCP chain**           |       **5,969** | 118.0 MB | **BLOCKED**       | `~/.codex/config.toml [mcp_servers.blender]` runs `mcp-venv/Scripts/mcp-for-blender.exe` with `APPDATA=runtime-data`, `TEMP/TMP=temp/d2-setup-audit`; the venv's interpreter is `python/cpython-3.11.16-…` |
| `temp/d2-setup-audit` rest                         |           2,925 | 166.2 MB | SAFE (tranche T4) | uv / pip caches, wheels, downloaded third-party skill repositories and zips, setup scripts, candidate autosaves — not referenced by the configuration; regenerable                                         |

**Other findings of the scan.** Retained records that name SAFE files: only `candidate-a-rejected-archive.json` (129 hashes), the three ICT provenance JSONs (56–58 hashes
each, ICT originals), and one line of the media recovery report — all are _records about_ rejected / re-obtainable / reproducible material, not consumers; deleting the
material leaves them intact and hash-verifiable against upstream. No SAFE file is byte-identical to a file in `production/` or `references/`; no retained record's hash
resolves to a proposed file other than those record-only citations. 224 files are marked read-only (candidates A, B1, B2, C1, a few in `temp`), which a deleter must handle.
`references/…/recovery/_temp` (7 files, 1,168.6 MB) is declared temporary by the recovery report itself.

## 5. Minimum retained set (75 files, 1,576.9 MB)

| Group                           | Files |     Size | Why it is needed                                                                                                                                                                                                     |
| ------------------------------- | ----: | -------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `production/` (all)             |    51 | 364.9 MB | the head, its runtime / validation set, 51-file standing protection (2 `.pyc` files and the `.vite` cache are regenerable but protected by the snapshot — not worth a separate decision)                             |
| `references/facs2002` canonical |     3 | 358.1 MB | Manual + Investigator's Guide PDFs cited with SHA-256 by the canonical dataset; media recovery report                                                                                                                |
| `references/facs2002/cd`        |     6 | 844.5 MB | the only controlled archive of the original disc image (integrity **unknown**: one invalid sector); a second copy sits on the Desktop, outside the archive. Largest saving _if_ you decide the Desktop copy suffices |
| root records                    |     3 |   9.0 MB | `KEEP_MANIFEST`, `DELETE_MANIFEST`, `CLEANUP_DRY_RUN_REPORT` — never edited; a deletion receipt is written as a new file                                                                                             |
| ICT licence / provenance        |     5 |   0.2 MB | `CREDITS.md`, `ict-official-readme.md`, `D1` original + derivative provenance, `D2` provenance                                                                                                                       |
| handoff records                 |     6 |   0.0 MB | canonical MIT `LICENSE`, `c1-license-decision.json`, two `provenance` documents, E1 status, E1 source-model pin                                                                                                      |
| manifests                       |     1 |   0.2 MB | `candidate-a-rejected-archive.json`                                                                                                                                                                                  |

Needed **outside** `facs-head` (never in scope): `C:\…\6.fbx`, `Desktop\harryblender\cf01_final\socket_precision_candidate.blend`, `Desktop\facs` (disc image, PDFs),
`D:\blender`, the `D:\hairuibo-worktrees\hairuibo-3d` worktree (see §7), the repository copies of the GLB and `correctives.json`, and `facs-data/` + `validation/` (222 files, not classified).

## 6. Exact proposed deletion manifest (needs your approval)

`FACS_PROPOSED_DELETE_MANIFEST.csv` lists every file (path, bytes, SHA-256, group, rule) per tranche; `FACS_PROPOSED_DELETE_DIRECTORIES.txt` lists the 902 directories that
become empty (non-recursive removal, deepest first).

| Tranche | Content                                                                                                     | Files |       Size | Risk                                                                                                                 |
| ------- | ----------------------------------------------------------------------------------------------------------- | ----: | ---------: | -------------------------------------------------------------------------------------------------------------------- |
| **T1**  | `exports/` 5, `handoff/` 161 + 8 hash indexes, `manifests/` 1 (the former 167-file list, adjusted)          |   175 |    55.3 MB | lowest; delete the 8 indexes only together with T2                                                                   |
| **T2**  | `source/` A, C1, D1, D2, E1-duplicate and `temp/` working data                                              |   236 |   383.5 MB | rejected candidates; ICT / MIT records stay                                                                          |
| **T3**  | `references/facs2002/recovery/_temp` (declared temporary: disc-image copy, two PDF extractions, 4 previews) |     7 | 1,168.6 MB | none (IMG and guide are byte-identical to retained files; Manual extraction is reproducible from the retained image) |
| **T4**  | `temp/d2-setup-audit` tool leftovers (optional; not referenced by the Codex configuration)                  | 2,925 |   166.2 MB | re-test the Blender MCP start afterwards                                                                             |
| Total   |                                                                                                             | 3,343 | 1,773.7 MB |                                                                                                                      |

Expected state after T1–T4: **6,079 files** (75 MUST_RETAIN + 6,004 BLOCKED); after the blockers are also approved: **75 files**.

**Why removing these files cannot affect the head, the FACS runtime, validation or licensing** — each statement was checked, not assumed: (1) the app reads only its bundled
copy and no path into `facs-head` at run time (§2); (2) `production/` and its validators reference nothing in the proposed set and passed on an isolated copy of `production/`
alone; (3) the 36 manifest hashes, `6.fbx` and the ancestor blend are unchanged and outside the set; (4) no SHA-256 or path in `production/`, `references/`, `facs-data/`,
`validation/`, the retained records or the repository (docs, sources, scripts, tests) resolves to a proposed file except the five _record-only_ citations of §4; (5) every
retained licence / provenance record is kept, and the head contains no third-party licence obligation that depends on a deleted file (open item L-1 is independent of deletion).

## 7. Blockers

| #   | Blocker                                                                                                                      | Files | Decision / evidence needed                                                                                          |
| --- | ---------------------------------------------------------------------------------------------------------------------------- | ----: | ------------------------------------------------------------------------------------------------------------------- |
| B1  | Live Blender MCP chain (Codex `config.toml` lines 25, 29, 36, 37 point into `temp/d2-setup-audit`)                           | 5,969 | keep, or retire the `[mcp_servers.blender]` block first (then these become SAFE; remove the junction as a link, §8) |
| B2  | Candidate B1 "Rain v3.3" — no provenance / licence record                                                                    |    24 | confirm it is abandoned and re-obtainable / licensed elsewhere                                                      |
| B3  | Candidate B2 — no provenance / licence record                                                                                |     8 | same                                                                                                                |
| B4  | Candidate E1 purchased original + 2 derived blends (terms not archived, hashes pinned in a retained record)                  |     3 | confirm re-obtainable / terms held elsewhere, or that E1 is dropped                                                 |
| B5  | `KEEP_MANIFEST` is a standing protection list ("HOLD entries remain protected")                                              | 3,343 | explicit approval that this audit lifts HOLD for the listed files (the manifest itself stays unedited)              |
| B6  | L-1: licence of the `3D_ScanStore` source of the shipped head is not archived                                                |     — | provide the purchase licence; not a deletion blocker                                                                |
| B7  | L-2: two provenance inputs of `source_integrity.json` unrecoverable                                                          |     — | accept as documented, or authorise a new addendum file (no manifest is edited)                                      |
| B8  | `validate_workstation.mjs` / `validation_browser` hard-code `D:\hairuibo-worktrees\hairuibo-3d` (exists, clean at `017778b`) |     — | keep that worktree until the validator is ported; maintenance note                                                  |
| B9  | Disc image integrity unknown (one out-of-volume sector)                                                                      |     6 | kept; decide whether the Desktop copy may replace the archived one (would free 844.5 MB)                            |

## 8. Pre- and post-deletion verification plan

**Before (all must pass, any failure aborts):**

1. Written approval of tranches and of B5; Blender, the Codex MCP and anything holding the folder closed.
2. Re-inventory with SHA-256: file count 9,422 (junction excluded), every file in the manifest present with the recorded hash, no unlisted extra file.
3. Production: 51 names / hashes vs the `KEEP_MANIFEST` snapshot; `verify_manifest.py` on a copy; production GLB = repository GLB.
4. `~/.codex/config.toml` unchanged; nothing under `mcp-venv/`, `runtime-data/`, `python/cpython-3.11.16-…` in the list.
5. Optional safety net: archive T1 + T2 (439 MB) elsewhere first; T3 is reproducible from the retained image.

**Execution:** per-file exact-path deletion from the manifest only (clear the read-only attribute on listed files only); directories with a **non-recursive** `rmdir`, deepest first;
never use recursive delete, never follow or touch the junction; stop at the first failure; one receipt per tranche; do not run T4 until T1–T3 verified.

**After each tranche:** file count = 9,422 − (deleted so far); listed files absent, unlisted files unchanged (re-inventory diff); the 51 production hashes and 36 manifest
hashes; Blender `validate_production.py` on a copy; `cf01-asset-compatibility.test.ts` with `CF01_PRODUCTION_GLB`; repository tests `production-head.test.ts` and the FACS /
canonical-dataset suites in `database-entry-core`; packaged GLB hash `0d5f6e66…ef03`; `KEEP_MANIFEST`, `DELETE_MANIFEST`, `CLEANUP_DRY_RUN_REPORT` byte-identical; `6.fbx`, the
ancestor blend and `Desktop\facs` untouched. After T4: start `mcp-for-blender.exe` with the configured environment. Write a **new** `DELETION_RECEIPT_<date>.txt`; edit no existing record.

## 9. Files delivered (this directory)

`FACS_ASSET_CLASSIFICATION_FULL.csv` (all 9,422 files: class, group, rule, `KEEP_MANIFEST` status, SHA-256) · `FACS_RULES.csv` (reason per rule) ·
`FACS_PROPOSED_DELETE_MANIFEST.csv` (3,343) · `FACS_PROPOSED_DELETE_DIRECTORIES.txt` · `FACS_RETAINED_MANIFEST.csv` (75) · `FACS_BLOCKERS.csv` (4 groups, 6,004 files) ·
`FACS_PRIOR_183_RECONCILIATION.csv`.

## 10. Limits of this audit

- The Codex configuration was read only for lines naming the asset folder; other tools on the machine that might use the tool environment were not enumerated beyond the
  Codex / Claude / agents configuration roots (no links into the folder were found there).
- `facs-data/` (220 files) and `validation/` (2 files) are outside the cleanup scope and were only scanned for references to the proposed files (none).
- Re-obtainability of A / C1 is judged from the recorded upstream sources; nothing was downloaded.
