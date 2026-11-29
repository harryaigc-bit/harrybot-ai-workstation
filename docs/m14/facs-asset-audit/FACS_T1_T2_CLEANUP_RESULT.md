# FACS art-head cleanup — T1 + T2 executed (result)

Authorized by the user in chat (verbatim record: `FACS_T1_T2_AUTHORIZATION.json`, bound to the manifest SHA-256 `d5af1c03…b952` and the exact file-list
SHA-256 `b959aa80…6421`). Scope: the **411 files of T1 (175) and T2 (236)** of the audit at `f5c8882`, 438,824,720 bytes. T3, T4, every BLOCKED and
MUST_RETAIN file, `main`, user databases and UI code were not touched. No file was added to `D:/hairuibo-3d-assets`; the receipt lives in this repository.

## Result

| Item                                                                   | Result                                                                                                           |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Files deleted                                                          | **411** (T1 175, T2 236) — the executor's receipt and an independent before / after inventory name the same 411  |
| Directories removed                                                    | **30**, non-recursive, only because the deletion emptied them (list in the receipt)                              |
| Directory deliberately kept                                            | `temp/skill-selftest/` — now empty (see "Dependency findings")                                                   |
| `facs-head` files                                                      | 9,422 → **9,011**; remaining: 75 MUST_RETAIN, 6,004 BLOCKED, 2,932 SAFE-but-unapproved (T3 7 + T4 2,925)         |
| Every other file                                                       | **0 added, 0 changed** (SHA-256, size, mtime) among the 13,216 files of `facs-head` + `facs-data` + `validation` |
| Junction `temp/d2-setup-audit/python/cpython-3.11-windows-x86_64-none` | never entered or touched; still a junction to `…cpython-3.11.16-…`, target present                               |
| Executor problems                                                      | none (`ok: true`, `problems: []`)                                                                                |

## Checks that ran before the first deletion (all PASS; any failure would have aborted with nothing deleted)

1. Manifest: exactly 411 T1/T2 rows, clean relative paths, none in `production/`, `references/` or the tool environment, authorization bound to the manifest and file-list hashes.
2. Whole tree: 9,422 files on disk, every one classified by the audit, size + SHA-256 identical to the audit; exactly one link (the junction) found and not entered.
3. Each listed file: classified `SAFE_TO_DELETE`, hash-identical to the manifest, not below a link.
4. `KEEP_MANIFEST.txt` (unchanged, hash recorded): protection lifted only for the 411 listed files — 404 `HOLD_SCOPE_REVIEW` and 7 `HOLD_NON_DERIVED` whose reason is a tool self-test; any `ABSOLUTE_PROTECT` or MCP-environment status would have aborted.
5. Production: the 36 hashes of `production/SHA256.json` match; the 51 production files are in the whole-tree check.
6. External: `6.fbx`, `socket_precision_candidate.blend` and the Codex `config.toml` hashed and unchanged.
7. No Blender, MCP or Python process was running; nothing referenced the asset folder.
8. Dependency scan of all 411 files (retained tool environment, retained records, `facs-data`, `validation`, this repository, the `hairuibo-3d` worktree, `~/.codex`): see below.

## Verification after deletion

| Check                                                                            | Result                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Executor's own after-inventory (every remaining file re-hashed)                  | 9,011 files, no problem                                                                                                                                                                                                                                                                                                                                                         |
| Independent re-inventory (separate script, all 13,627 → 13,216 files)            | removed set == the 411 manifest paths exactly; 0 added; 0 changed                                                                                                                                                                                                                                                                                                               |
| `production/` (51 files)                                                         | all present, hashes unchanged; `verify_manifest.py` on a fresh copy: **PASS 36 formal files and immutable `6.fbx`**                                                                                                                                                                                                                                                             |
| Blender (`D:\blender`) `validate_production.py` on a fresh copy of `production/` | structure PASS (107,376 vertices, 0 refs), semantics **84/84**, drivers PASS (16 poses, 0 broken refs), readback PASS (meshes, UV corners, morphs, textures, 8 animations), exit 0                                                                                                                                                                                              |
| FACS runtime compatibility                                                       | `src/canonical-facs` suite with `CF01_PRODUCTION_GLB` = the real production GLB: **16/16 pass** (incl. `cf01-asset-compatibility`); desktop `production-head.test.ts` 3/3 pass                                                                                                                                                                                                  |
| Production GLB vs the repository's bundled copy                                  | identical (`0d5f6e66…ef03`)                                                                                                                                                                                                                                                                                                                                                     |
| Cleanup records and protected material                                           | `KEEP_MANIFEST`, `DELETE_MANIFEST`, `CLEANUP_DRY_RUN_REPORT` unchanged; `6.fbx` `22dc49db…dae` and Codex `config.toml` `b3443dd0…6d7d` unchanged                                                                                                                                                                                                                                |
| B1 / B2 / E1, live MCP chain, disc image, T3 / T4                                | all present and unchanged (covered by the inventory diff)                                                                                                                                                                                                                                                                                                                       |
| Executor tests (synthetic trees only)                                            | 11/11: preflight writes nothing; exact-file deletion; read-only cleared on listed files only; emptied directories only; keep-dir; junction never followed; aborts on missing / incomplete authorization, changed listed file, changed retained file, unclassified or vanished file, protected KEEP status, non-SAFE class, protected or escaping path, production hash mismatch |

Not run (not part of this task): the full software regression, the packaged app, and starting the Codex Blender MCP server (no MCP file, config or tool-environment file was changed; verified by inventory and the config hash).

## Dependency findings (disclosed, judged not blocking)

Three T1/T2 files are named by **retained one-shot setup scripts** of the tool environment (themselves SAFE tranche T4, not configured or running anywhere):
`finalize_setup.py` asserts `temp/skill-selftest/selftest.json` and reads `handoff/professional-facial-artist-v001/reference-files.json` (a completed Sep-30 setup finalizer);
`start_fixture_gui.py` / `mcp_connectivity_test.py` **write** `temp/skill-selftest/mcp-cube.blend`. They are not the configured MCP server (`config.toml` points only at
`mcp-venv`, `runtime-data` and the folder), so the active-tool check passed. Consequence: re-running those three helper scripts would now fail on missing inputs. To keep their
save target valid the empty directory `temp/skill-selftest/` was kept. If you want those inputs back or the scripts retired, say so; the removed files are listed with hashes in the receipt.

Other mentions are record-only (the retained provenance / licence JSONs and the candidate-A record cite hashes or paths of rejected or re-obtainable material), a coincidental basename
in a third-party skill document, and pasted-text attachments in `~/.codex`; `facs-data`, `validation`, this repository and the `hairuibo-3d` worktree mention none.

## Files in this directory / repository

`scripts/facs-cleanup/t1-t2-cleanup.mjs` (executor) · `t1-t2-cleanup.test.mjs` (11 tests) · `make-authorization.mjs` · `FACS_T1_T2_AUTHORIZATION.json` · `FACS_T1_T2_DELETION_RECEIPT.json`
(411 deleted paths, 30 removed directories, checks) · this report. `KEEP_MANIFEST.txt` now lists 411 files that no longer exist; it was left unedited on purpose.

## Next (not authorized)

T3 (7 files, 1,168.6 MB, `references/…/recovery/_temp`) and T4 (2,925 tool-environment files) remain proposed only; B1 / B2 / E1 / the live MCP chain remain BLOCKED pending your decisions.
