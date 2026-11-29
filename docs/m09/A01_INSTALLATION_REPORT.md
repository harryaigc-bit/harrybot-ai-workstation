# A01 Director Core installation acceptance

Worktree `D:/hairuibo-worktrees/hairuibo-m09`, branch `integration/m09`. Original initial HEAD/CLEAN evidence is `.tmp/m09/artifacts/initial-baseline.json`: exact M08 `9b5b0a1f242eae2d24ed529880a96aaf71c48970`. Accepted PRECHECK `daeaaf347c389c1079129e7d1894ace5ef4c805e` is incorporated without changing M08 history or seals. Preparation commit `44b945a` records accepted A01–A14 design/plan and HIGH gates.

## Installation identity and boundary

- Product/packaged Skill: Hairuibo Director Core2.1.1, identity `hairuibo-director-core`. Technical import ID `@prompt-skills/h3-prompt-director` remains compatible.
- Core source `16361fb78faae4bfc268e6d0315b44544ecc9f1b`; original ZIP SHA256 `588566a53eb934fe01fe518cb671e36ec5f4a56a2cb0e9c542257c29191d01d1` rehashed before extraction.
- Complete unchanged ZIP contents are wrapped under npm `package/` in `vendor/hairuibo-director-core-v2.1.1.tgz`, SHA256 `cf0ed77e9c3c598a274369dba0ed14d5e90ab2e1df688e1c2eecd6c64e403139`. Package includes source as normal dependency content; no Core production source was copied into workstation source.
- `@hairuibo/prompt-engine` pins the exact file dependency; pnpm lock records version2.1.1 and container SHA512. `metadata/M09_CORE_DEPENDENCY.json` records independent source/ZIP/container/schema/Skill pins.
- Package version2.1.1 and FINAL metadata match, no RC/prerelease. Installed1683 inventory byte/SHA entries, six sealed knowledge ZIPs and exact338 runtime exports all verified. README/SKILL remain the sealed package's documents; later ChatGPT acceptance does not rewrite them.
- `loadDirectorCore` uses native package-root dynamic import. `loadDirectorCoreSkills` reads the actual Core registry: quick/director/professional/precision, runtime implementation provenance1.16.0 separate from product2.1.1. No workstation planner or duplicate registry definitions.
- Production imports contain no Core src/dist/internal/private/test paths. Private-path negative resolution probes fail closed. Core is not yet consumed by Renderer or bundled into CJS Main; native external Main wiring belongs to A11 and actual Electron acceptance to A14.
- Audit before installation found no previous workstation Core/Skill consumer. The external Codex Skill directory remains legacy1.1.3 and is not the workstation's dependency or selected runtime; no global tool directory was overwritten.

## Fresh executable acceptance

| Gate                                                   | Actual result                                                                                                                                                                                                              |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Missing install/public runtime/host loader RED         | Three assertions fail, exit1, `a01-core-install-red.log`                                                                                                                                                                   |
| Installed package/root contracts/registry/loader GREEN | 3/3, fail/cancelled/skipped/todo0, exit0, `a01-core-install-green.log`; independent verifier repeats3/3                                                                                                                    |
| Actual installed neutral generation                    | 2/2, fail/cancelled/skipped/todo0, exit0, `a01-installed-neutral-planning.log`; six modes, intact61s facts/reference/profile/qualified knowledge, same IR toH3/Seedance with no new planning calls, private paths rejected |
| Fresh official sealed Core full suite                  | 1479/1479, fail/cancelled/skipped/todo0, exit0; all79 files, concurrency8, duration998605.193ms, `a01-core-official-full.log`                                                                                              |
| Fresh M02–M08 affected baseline                        | Database1300 + Project243 + Asset231 + Character133 + Story261 + Script563 + Location103 + Desktop329 =3163/3163,0 failures/skips, exit0, `a01-m02-m08-baseline.log`                                                       |
| Prompt-engine build/typecheck/lint                     | All exit0; `a01-build.log`, `a01-typecheck.log`, `a01-lint.log`                                                                                                                                                            |
| Scoped formatting/package verification                 | PASS/exit0; `a01-format-check.log`, `a01-package-verification.log`                                                                                                                                                         |

The fresh full official suite exercises MOVIE/SHORT_DRAMA/omitted profile, four depths, three token modes, six modes, Base/Ref2VA, FACS observable performance, continuity, bounded repair, Script Parser/Intelligence, Drama/PK01/PK02/PK03, neutral planning, H3-only downstream rules, Variant key2, GenerationExecutionPackage and public Provider APIs. Tests use deterministic transport; they are not live cloud/video support claims.

The official suite ran from an independently extracted exact ZIP with installed package inventory equality proven separately. All inventoried bytes stayed frozen. Tooling used the existing readonly Core TSX loader; TEMP/TMP/TMPDIR and outputs/cache stay in this worktree. Workspace installation uses own pnpm store with scripts ignored; better-sqlite3 NodeABI137 was provisioned only after checking its physical directory is inside this worktree. No Desktop-root output or shared native binary mutation.

## Stage flags

```text
CORE_211_PACKAGE_VERIFIED=YES
CORE_211_INSTALLED=YES
CORE_VERSION_PINNED=YES
PRIVATE_CORE_IMPORTS=0
M09_A01_PASS=YES
PREDEV_HIGH_RISKS_REMAINING=0
STAGE_OWNED_HIGH_REMAINING=4
M09_MODULE_COMPLETE=NO
```

H08 installation portion passes; H08 remains HIGH pending A07/A11 and actual Electron A14. H05/H06/H07 remain HIGH in their assigned stages. Continue automatically to A02 after the exact required A01 checkpoint and CLEAN check.
