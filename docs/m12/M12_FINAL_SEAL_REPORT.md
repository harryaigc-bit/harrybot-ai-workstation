# M12 Final Seal Report — ComfyUI Embedded Mirror & Import Bridge

## Baseline

| Item                      | Value                                                                                                                                                                                                                                                             |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Branch                    | `integration/m12` (worktree `D:/hairuibo-worktrees/hairuibo-m12`)                                                                                                                                                                                                 |
| Seal candidate verified   | `391e29a707b5d0d38566ea33bdff8f477fdefbbd` (A12 completion)                                                                                                                                                                                                       |
| Last code change          | `8e7a094a3efcd97388d08bcc149d611fff08f212`. `8e7a094..391e29a` changes only five `docs/m12` files.                                                                                                                                                                |
| M12_FINAL_HEAD            | The documentation-only seal commit that adds this report on top of `391e29a`. `M12-FINAL-SEALED` and `m12-final` point to it. Its hash and the tag object hashes are recorded outside the commit in `.tmp/m12/seal/final-seal-evidence.json`, as in the M11 seal. |
| Upstream seals            | `m11-final^{}` = `M11-FINAL-SEALED^{}` = `a7acea5a5ca25bbdeef2569d6683a4a7fc1aa5f1`; `m10-final^{}` = `M10-FINAL-SEALED^{}` = `45f129bb7fbb993a2f934d74db59713ac4910bd2`                                                                                          |
| Git status before sealing | clean, no untracked files (`GIT_CLEAN=YES`)                                                                                                                                                                                                                       |

This seal is not development. No feature, refactor or architecture change was made; the seal commit adds only this report.

## Scope confirmed (diff `m11-final..391e29a`)

The changes fall in exactly these areas: `apps/desktop/src` (32 files: Main `comfyui/`, preloads, renderer `comfyui/` and `comfy-overlay/`, App navigation, tests), desktop build configs (overlay preload, multi-page renderer), additive registrations in `packages/{workflow-domain,ipc-contracts,error-codes}/src`, `scripts/m12/` and `docs/m12/`.

- **Included.** Real ComfyUI page in a secure `WebContentsView`, loaded from a local or remote endpoint, with origin-locked navigation. One floating import ball, limited to U3 with drag bounds and a click menu; it does not cover ComfyUI controls and steps aside during ComfyUI modals. Import of native ComfyUI UI-workflow JSON and of complete M11 directory packages (manifest and SHA256 via M11 `verifyWorkflowPackage`, path safety, tamper rejection).
- **Not included (verified absent).** Video generation, prompt queue submission (no `api/prompt`/queue calls in M12 code), model installation, cloud GPU or AutoDL management, ComfyUI node implementations, execution scheduling.

## Verification performed for this seal (fresh, at `391e29a`)

| Check                                                                                                                                                                                | Result                                   | Log                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------- | ------------------------------------- |
| Seal tags, ancestry, design/authority hashes, 5 physical M11 packages through `verifyWorkflowPackage` (`scripts/m12/precheck.mjs`)                                                   | exit 0                                   | `.tmp/m12/seal/precheck.log`          |
| History audit: no DB, migration, Prisma/SQL schema, M09–M11 owner, `vendor/` (Director Core) or sealed-doc changes; no M12 tags before sealing (`scripts/m12/persistence-audit.mjs`) | exit 0                                   | `.tmp/m12/seal/persistence-audit.log` |
| `prettier --check .`                                                                                                                                                                 | exit 0                                   | `.tmp/m12/seal/prettier.log`          |
| `apps/desktop` typecheck / eslint `src/` / vitest                                                                                                                                    | exit 0 / exit 0 / **535/535** (60 files) | `.tmp/m12/seal/desktop-*.log`         |
| `workflow-domain`, `ipc-contracts`, `error-codes` typecheck and tests                                                                                                                | 39/39, 40/40, 8/8                        | `.tmp/m12/seal/contracts.log`         |

## Evidence re-verified (not re-executed)

| Evidence                                                                      | Re-verified content                                                                                                                                                                                                                                                                                                                       |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Full regression                                                               | **NOT_RERUN** for this seal. Existing record: `turbo run test typecheck lint build --force --concurrency=1` at `8e7a094`: 96/96 successful, 0 cached, 19m34.299s, exit 0 (`.tmp/m12/logs/a11-full-regression.log`). No code changed afterwards.                                                                                           |
| Electron `offline` phase                                                      | `pass: true`, 7 steps, 0 page errors, 0 fatal (`.tmp/m12/artifacts/a10/offline-result.json`)                                                                                                                                                                                                                                              |
| Electron `live` phase on the remote ComfyUI 0.3.67 / frontend 1.28.8          | `pass: true`, 18 steps (mirror connected, sandbox, navigation/window blocked, reload, ball covers no control, JSON imports, modal yield, package refusal before upload, tamper refusal, three window sizes), 0 page errors, 0 fatal (`live-remote-result.json`; mirror screenshots `live-mirror-page.png`, `live-json-core-imported.png`) |
| Real-mouse / composited screenshots (computer-use, user-approved test window) | 13 files in `.tmp/m12/artifacts/a10/computer-use/`; two `interactive` runs ended `RESULT PASS`, exit 0                                                                                                                                                                                                                                    |
| Chinese UI                                                                    | `m12-boundary.test.ts` within the 535 desktop tests above; screenshots 01–13                                                                                                                                                                                                                                                              |

## Verification flags

```
M12_REAL_MIRROR_PASS=PASS
M12_SECURE_EMBED_PASS=PASS
M12_FLOATING_BALL_PASS=PASS
M12_JSON_IMPORT_PASS=PASS
M12_M11_PACKAGE_IMPORT_PASS=PASS          (manifest, SHA256, path safety and tamper rejection live and in tests;
                                           refusal before upload on an incompatible target live; full open path in
                                           fixture tests. Live open of the H3 t2v/i2v packages NOT_TESTED: the user's
                                           ComfyUI environment lacks the required core nodes. See the note below.)
M12_CHINESE_UI_PASS=PASS
M12_ELECTRON_RUNTIME_PASS=PASS
```

## Explicit limitations (unchanged)

```
LIVE_COMFYUI_LOAD=PASS
LIVE_REMOTE_CONNECTION=PASS
LIVE_VENDOR_GENERATION=NOT_EXECUTED
LIVE_VIDEO_GENERATION=NOT_EXECUTED
USER_ENVIRONMENT_SETUP_OUT_OF_SCOPE=YES
COMFYUI_ENVIRONMENT_COMPATIBILITY_NOTE=the user's remote ComfyUI 0.3.67 lacks MiniMaxH3ImageToVideo, ComfyMathExpression,
  ResolutionSelector and CLIPLoader type "minimax" (core nodes in ComfyUI v0.33.4); environment maintenance is outside M12
```

Further limits:

- OS drag-and-drop of JSON from File Explorer was not exercised; M12 does not intercept it.
- New windows from the ComfyUI page are blocked by design.
- ComfyUI browser-side drafts last for the app session only.
- Package scope is the M11 `hairuibo-h3-ui/1` UI format with image media only; no ZIP.

Details: [M12_COMPLETION_REPORT.md](M12_COMPLETION_REPORT.md), [M12_FINAL_REGRESSION_REPORT.md](M12_FINAL_REGRESSION_REPORT.md), [M12_ELECTRON_RUNTIME_REPORT.md](M12_ELECTRON_RUNTIME_REPORT.md), [M12_COMFYUI_IMPORT_REPORT.md](M12_COMFYUI_IMPORT_REPORT.md), [M12_REMOTE_COMFYUI_COMPATIBILITY.md](M12_REMOTE_COMFYUI_COMPATIBILITY.md).

## Seal

Annotated tags **`M12-FINAL-SEALED`** and **`m12-final`** are created on M12_FINAL_HEAD only after the checks above passed. Both tag objects and their targets are verified after creation (evidence: `.tmp/m12/seal/final-seal-evidence.json`). M10 and M11 tags are unchanged. Nothing is pushed or merged. M13 is not started.

## FINAL FLAGS

```
M12_FINAL_SEAL_PASS=YES
M12_FINAL_SEALED=YES
GIT_CLEAN=YES
M10_HISTORY_PRESERVED=YES
M11_HISTORY_PRESERVED=YES
NEW_FUNCTIONAL_REGRESSION=0
CRITICAL_BLOCKERS=0
M12_PRECHECK_PASS=YES
M12_DESIGN_HANDOFF_VERIFIED=YES
M12_REAL_MIRROR_PASS=PASS
M12_SECURE_EMBED_PASS=PASS
M12_FLOATING_BALL_PASS=PASS
M12_JSON_IMPORT_PASS=PASS
M12_M11_PACKAGE_IMPORT_PASS=PASS
M12_T2V_IMPORT_LIVE_OPEN=NOT_TESTED        (user environment compatibility note)
M12_I2V_IMPORT_LIVE_OPEN=NOT_TESTED        (user environment compatibility note)
M12_CHINESE_UI_PASS=PASS
M12_ELECTRON_RUNTIME_PASS=PASS
M12_FULL_REGRESSION=PASS (96/96 at 8e7a094; NOT_RERUN for seal; lightweight seal checks PASS)
M12_DB_AND_HISTORY_PRESERVED=YES
M10_SEAL_UNCHANGED=YES
M11_SEAL_UNCHANGED=YES
LIVE_COMFYUI_LOAD=PASS
LIVE_REMOTE_CONNECTION=PASS
LIVE_VENDOR_GENERATION=NOT_EXECUTED
LIVE_VIDEO_GENERATION=NOT_EXECUTED
USER_ENVIRONMENT_SETUP_OUT_OF_SCOPE=YES
M12_SEALED=YES (M12-FINAL-SEALED, m12-final)
M13_STARTED=NO
```
