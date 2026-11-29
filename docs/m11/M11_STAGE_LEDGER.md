# M11 work-package ledger

Plan: `docs/m11/M11_IMPLEMENTATION_PLAN.md`. Specification: exact supplied `docs/m11/M11_MASTER_INSTRUCTION_EN.txt`, SHA256 `0152136753f847c40245f98d864133f0e8ee455747e42e54d1ac89b6edcc46f18`.

## Authority and pre-flight

User authorized sequential M11-A00 through M11-A12 development, real tests and commits, with no final M11 seal. Worktree `D:/hairuibo-worktrees/hairuibo-m11`; branch `integration/m11`; sealed base `45f129bb7fbb993a2f934d74db59713ac4910bd2`. Developer instructions and explicit authorization supersede routine skill reapproval gates. Execution is inline; final independent review remains A11.

| Shared boundary                       | Producer → consumer                   | Pre-flight result                                                                                                                  |
| ------------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Immutable source and exact identities | M09/M10/Asset public owners → A01/A04 | Actual public types and methods inspected; no new upstream fact owner. Version/generation ambiguity and role gaps must block.      |
| Template content and mappings         | A02 → A03 → A05                       | Preserve original JSON/format/hash; verify input paths and negative semantics before reuse; never invent UI→API conversion.        |
| Snapshot and compiled instances       | A04 → A05 → A06                       | Source snapshot remains detached; compiler consumes declared per-unit provenance; writer revalidates bytes and guards publication. |
| Scoped persistence and authority      | A06/A07 → A08/A09                     | Project-only records/templates; shared ProjectSession; Main-owned dialogs/paths; no renderer business storage.                     |
| Production claims                     | A01-A09 → A10/A11/A12                 | Native/IPC/UI unit tests are distinct from actual Electron/target load/vendor execution. Final flags require actual evidence.      |

Ruling: use a directory package with a machine-readable manifest, Chinese README, explicit ComfyUI staging instructions and SHA256 rather than adding a ZIP dependency — the specification expressly permits ZIP or directory — cost if wrong: an additional archive serializer, never a source-owner rewrite.

Ruling: source snapshots require exact captured AssetVersion metadata and authoritative generation/package adoption; missing or conflicting evidence blocks — this preserves M09/M10 contract ownership — cost: some old incomplete records cannot export until corrected upstream.

Ruling: use only approved non-Desktop output roots while the exact named restriction text is unavailable; its path was requested asynchronously — frozen master supplies the mandatory prohibition independently — cost: a later stricter restriction could require additional output-path tightening.

## Checkpoints

| Stage   | State | Commit                                     | Evidence                                                                                                                                                                                                               |
| ------- | ----- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M11-A00 | PASS  | `7687506fe11e0df39046cff35d0eecb85d382aa9` | Structural audit exit 0, 14 real local UI graphs; actual tag/archive hashes verified. Initial full baseline timeout retained; isolated file 15/15. Complete force/no-cache serial baseline 88/88 tasks, exit 0.        |
| M11-A01 | PASS  | `1bc5c69801155350d4c5e29e32d857ee2d8b2531` | 10/10 focused, Prompt 14/14, Portfolio 23/23; 8/8 forced tasks; exit 0.                                                                                                                                                |
| M11-A02 | PASS  | `48b6f4bfc2010a3c04153523fdcd7558bcda28de` | 13/13 import tests, 14 genuine graphs, 9/9 forced tasks, exit 0.                                                                                                                                                       |
| M11-A03 | PASS  | `6901747cb05b05d2e41b16fb40bae10c250dab29` | 23/23 mapping/import tests, 9/9 forced tasks, exit 0.                                                                                                                                                                  |
| M11-A04 | PASS  | `447f7e031155cee6fa9c1633931c155318858330` | 64/64 tests; 27/27 forced tasks, exit 0. A04_REPORT.md.                                                                                                                                                                |
| M11-A05 | PASS  | `0a80acb5edef74ac52e1834972844597dca550fa` | 54 distinct tests; 24/24 forced tasks; final compiler checks exit 0. A05_REPORT.md.                                                                                                                                    |
| M11-A06 | PASS  | `e3750a56c1758939dc0bc3089279da7e56e9be54` | 16/16 final tests; typecheck/build/lint exit 0; actual physical package/material integrity and rollback. A06_REPORT.md.                                                                                                |
| M11-A07 | PASS  | `5355edfaba36863b1fa6105599e3894c784fa48a` | 1324/1324 tests; actual lifecycle and 48 historical migration definitions unchanged; checks exit 0. A07_REPORT.md.                                                                                                     |
| M11-A08 | PASS  | `698f0aeab7f2b287507353460e8b17afbe0f5ea6` | 450/450 broad Desktop, 33/33 final wire/parity, 5/5 native/parameters, real check race, 37 IPC and 7 error-code tests; final checks exit 0. A08_REPORT.md.                                                             |
| M11-A09 | PASS  | `35cf7e00199403456d37e5fc117da73a28df7b4a` | 466/466 Desktop tests, 24/24 forced tasks, 14/14 UI focused; types/lint/build exit 0. A09_REPORT.md.                                                                                                                   |
| M11-A10 | PASS  | `bf900e33f73a18847cdcdc506641e57ddf333308` | 53/53 native; 13 actual Electron scenarios, 8 native dialogs, 5 physical packages; post-exit DB/owner/hash audit and 15 UI tests pass. A10_REPORT.md.                                                                  |
| M11-A11 | PASS  | `da2b701c250da07e81676c04c790b6741114ee91` | 5216/5216 tests, 96/96 forced tasks, 0 cached; Core 1483/1483, 6 actual views/24 screenshots, independent review and preservation audit. All exits 0. A11_REPORT.md.                                                   |
| M11-A12 | PASS  | `8e9e065b7382397819399e55d456001e8bf94f15` | Completion/package/UI/regression reports; 18-item qualified matrix and flags; 5 real packages reverified; format/preservation/handoff audits exit 0; no M11 seal at handoff. A12_REPORT.md and a12-handoff-final.json. |

## A00 diagnostics and evidence locations

- `a00-install.log`: frozen isolated install exit 0; mirror download/deprecation notices recorded.
- `a00-baseline-full.log`: interrupted setup-only attempt without explicit store flags, exit 1, not a test result.
- `a00-install-reconcile.log`: offline isolated store reconciliation exit 0.
- `a00-baseline-verified.log`: fresh concurrency-2 full baseline exit 1; actual named test timeout recorded in source audit.
- `a00-timeout-repro.log`: unchanged focused model-selection tests 15/15, exit 0.
- `a00-baseline-serial.log`: fresh force/no-cache concurrency-1 full baseline, 88/88 tasks, zero cached, exit 0, 19m1.346s.
- `a00-structural-audit.log` / `a00-precheck-evidence.json`: actual sealed object/ancestor/archive/graph-shape evidence, exit 0; no target execution claim.
- Actual Open Design source and screenshots inspected; prototype data explicitly excluded. Visual acceptance of production UI is not yet verified.
- Real H3 UI JSON and source schemas located. `LIVE_COMFYUI_LOAD_EXECUTION=NOT_TESTED`.

All logs/artifacts above are under `.tmp/m11/`. The pinned ZIP verifier's byte-identical input copy stays in the pre-existing equivalent `.tmp/m09/artifacts/` path. No Desktop output generated; no M11 seal tags created.

Ruling: add only a public read-only Prompt owner revision witness to close the async load/publication race; immutable facts and existing load/save behavior stay owned upstream. Details and cost are recorded in M11_SOURCE_CONTRACT_AUDIT.md.

## Subsequent final seal authorization

After the read-only independent final audit, the user explicitly submitted the M11 Final Seal instruction. It authorizes a documentation-only seal commit and two annotated tags, `M11-FINAL-SEALED` and `m11-final`, at that commit. The A00–A12 history and original no-seal witnesses above remain unchanged. Scope, limitations and terminal verification are in [M11_FINAL_SEAL_REPORT.md](D:/hairuibo-worktrees/hairuibo-m11/docs/m11/M11_FINAL_SEAL_REPORT.md); the exact resulting commit and tag objects are captured outside their own commit in `.tmp/m11/final-seal/final-seal-evidence.json`. No M12 work is authorized.
