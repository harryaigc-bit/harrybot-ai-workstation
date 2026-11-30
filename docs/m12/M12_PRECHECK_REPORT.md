# M12 A00 Precheck Report

Design gate: **satisfied** by the user-submitted supplement (see [M12_APPROVED_DESIGN_ADDENDUM.md](M12_APPROVED_DESIGN_ADDENDUM.md)). Live-instance gate: **not satisfied** (see the last section).

## Git and sealed baseline

| Item                                   | Actual                                                                                                                         |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Worktree                               | `D:/hairuibo-worktrees/hairuibo-m12` (did not exist before; created with `git worktree add -b integration/m12 … m11-final^{}`) |
| Branch / start                         | `integration/m12` at `a7acea5a5ca25bbdeef2569d6683a4a7fc1aa5f1`                                                                |
| `m11-final^{}` = `M11-FINAL-SEALED^{}` | `a7acea5a5ca25bbdeef2569d6683a4a7fc1aa5f1`                                                                                     |
| `m10-final^{}`                         | `45f129bb7fbb993a2f934d74db59713ac4910bd2`, an ancestor of the M11 seal                                                        |
| M11 worktree                           | Clean on `integration/m11` at the seal; not modified                                                                           |
| M12 tags                               | None                                                                                                                           |
| Remotes                                | None configured; nothing pushed                                                                                                |

The pinned Director Core TGZ (`vendor/hairuibo-director-core-v2.1.1-m09-execution-final.tgz`) is installed from the lockfile unchanged.

## Install and baseline

- `pnpm install --frozen-lockfile --offline --store-dir <M11 .tmp store> --package-import-method copy` exited 1. The supply-chain policy check needed registry metadata (`ERR_PNPM_NO_OFFLINE_META`). Log: `.tmp/m12/logs/a00-install.log`.
- The same command without `--offline` exited 0 in 22.3 s with all packages reused (`downloaded 0`). Log: `.tmp/m12/logs/a00-install-online.log`. Copy import means nothing is hard-linked into M11.
- Full forced serial baseline at the A00 commit `459030a` in the isolated tree `.tmp/m12/baseline-tree`, using `turbo run test typecheck lint build --force --concurrency=1`: **96/96 tasks, 0 cached, exit 0, 19m24.384s**. Log: `.tmp/m12/logs/a00-baseline-serial.log`. Diagnostics are in the ledger.

## Production architecture inventory

| Area                    | Actual                                                                                                                                                                                                                                                                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Electron                | 33.4.11; `WebContentsView` declared and available                                                                                                                                                                                                                                                                               |
| Main window             | `apps/desktop/src/main/browser-window.ts`: `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webviewTag: false`, minimum 800×600, navigation restricted to self, `window.open` denied with links sent to the external browser                                                                               |
| Shell                   | `apps/desktop/src/renderer/App.tsx`: header, `nav.app-nav` (U1) and `main.app-main`. U1: 作品集, 提示词工作区, 工作流, 资料库, 表情, 动作, 对白, 场景位置, 世界地图. No "总设置" entry.                                                                                                                                         |
| IPC pattern             | One channel map per domain in `packages/ipc-contracts` (`WORKFLOW_CHANNELS`, `hairuibo:workflow:*`), with `{ ok, value } / { ok:false, error }` responses, a preload factory per domain (`createWorkflowApi`), Main handlers plus a boundary validator (`workflow-boundary.ts`), and `WORKFLOW_ERROR_CODES` (`HAIRUIBO_WF_E_*`) |
| Session ownership       | Workflow requests carry `{ projectId, sessionId, requestId }` and are guarded by the shared ProjectSession                                                                                                                                                                                                                      |
| Reusable M11 owners     | `analyzeWorkflowJson` (5 MiB, credential, prototype-key and UI/API format recognition), `verifyWorkflowPackage` (full integrity), `workflowAssetPath` (staging-path convention `hairuibo/<exportId>/<category>/<name>`)                                                                                                         |
| Architecture rules      | [ARCHITECTURE.md §4.4](../ARCHITECTURE.md) and [DEVELOPMENT_RULES.md](../DEVELOPMENT_RULES.md) specify that the UI must not parse or modify ComfyUI JSON, so all graph work stays in Main and engine packages. Error and log short code `CFY`. Environment prefix `HAIRUIBO_COMFYUI_`.                                                                                                          |
| ComfyUI endpoint config | None in production (0 matches in 621 files). `.env.example` has commented-out `HAIRUIBO_COMFYUI_HOST/PORT` only.                                                                                                                                                                                                                |

## Physical M11 packages (public verifier, read-only)

All five packages under `D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/electron-runtime/run-2lzcOR/exports/` pass `verifyWorkflowPackage`. Their manifest and checksum hashes are identical to `M11_EXPORT_PACKAGE_CONTRACT.md`. Each contains **5** `COMFYUI_UI` workflows, and `liveTargetLoad` is `NOT_TESTED`. The i2v package `6eb81a86-…` carries one real PNG, `d795cde0-…-05dd14c3….png`. Evidence: `.tmp/m12/artifacts/a00-precheck-evidence.json`, produced by `scripts/m12/precheck.mjs` (exit 0).

## Proposed embedding architecture (hypothesis — A02 must prove it)

React DOM cannot paint above a native child view. The proposal therefore uses two `WebContentsView`s owned by Main:

1. **Mirror view.** It loads the configured ComfyUI origin in a dedicated partition. It runs with `sandbox`, `contextIsolation`, no `nodeIntegration` and no preload. Navigation is restricted to the configured origin; new windows and downloads are denied; permission requests are denied by default. The renderer reports the U3 rectangle over IPC, and Main sets the view's bounds to it.
2. **Overlay view.** It is added after the mirror so it stacks on top. It loads a workstation-owned local page with a transparent background and a narrow preload exposing only overlay channels. Its bounds match the 48 px ball. While dragging, while the menu is open, or while a progress or result card is shown, the bounds grow to the needed U3 region; this is the handoff §4.3 mask. Outside the overlay bounds, input reaches ComfyUI unchanged.
3. **Load and verify.** Main reads files, verifies and uploads. Graph load and confirmation use the real frontend's own API. Main checks the mirror's origin immediately before every call, then reads back the opened workflows. The exact API is version-specific and must be audited on the real instance (A06/A09).

Alternatives rejected: an iframe in the renderer (frame-ancestors and X-Frame-Options risk, and it puts remote content in a privileged renderer); injecting the ball into ComfyUI (forbidden); a screenshot or static mirror (forbidden).

## Gates

| Gate                  | Status                                                                                                                                                                                                                      |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Git precheck          | PASS                                                                                                                                                                                                                        |
| Design handoff        | PASS: exact artifacts verified, addendum recorded                                                                                                                                                                           |
| Live ComfyUI instance | **BLOCKED.** `127.0.0.1:8188/8189/8000` are unreachable. `D:/comfyword/3.0.0` exists, but the supplement forbids starting or changing it without separate permission. No remote endpoint or credentials have been supplied. |

A00 and A01 (contracts) can proceed. A02 cannot be certified until a real instance is available.
