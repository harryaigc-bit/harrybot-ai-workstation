# M12-A01 Public contracts and trust model

## Added contracts

| File                                               | Content                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/workflow-domain/src/comfyui-contract.ts` | DTOs: `ComfyEndpoint`, `ComfyConnectionView` (5 statuses), `ComfyRect`, `ComfyImportProgress`, `ComfyImportUnitResult`, `ComfyImportOutcome` and 17 `ComfyImportFailureCode`s. Chinese message catalogs. Pure functions: `normalizeComfyEndpoint`, `comfyEndpointFromEnvironment`, `isComfyOriginUrl`, `summarizeComfyImport`, `clampComfyRect`, `placeComfyPopup`. |
| `packages/ipc-contracts/src/comfyui.ts`            | `COMFYUI_CHANNELS` (renderer: state/connect/reconnect/layout), `COMFYUI_EVENTS` (state push), `COMFYUI_OVERLAY_CHANNELS` (overlay only: context/frame/import-json/import-package/cancel), `COMFYUI_OVERLAY_EVENTS` (context and progress push), request/view/envelope maps, and `ComfyUiApi` / `ComfyOverlayApi`                                                    |
| `packages/error-codes/src/comfyui-error-codes.ts`  | `HAIRUIBO_CFY_E_0001`–`0004` (contract, invalid endpoint, sender rejected, operation failed)                                                                                                                                                                                                                                                                        |

The channels are deliberately **not yet** in `IPC_CHANNELS`. They are allowlisted in A03/A04 together with their handlers and preload methods, which keeps the existing preload↔handler parity test meaningful.

## Ownership (no duplicate fact owners)

| Fact                                                                         | Owner                                                 | M12 holds                                                                                           |
| ---------------------------------------------------------------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Graphs, tabs, queue, history, models, login/session                          | ComfyUI server and frontend                           | Nothing. M12 only reads back opened-workflow evidence for one import.                               |
| Endpoint                                                                     | Session (Main memory) or `HAIRUIBO_COMFYUI_HOST/PORT` | Normalized `ComfyEndpoint`, never persisted                                                         |
| M11 package bytes, manifest, checksums                                       | M11 writer / `verifyWorkflowPackage`                  | Verified result only, used for one import                                                           |
| Prompt and negative prompt, unit identity, order, model/parameter provenance | M09/M10/M11 owners via package files                  | Read-only. Graph changes are limited to rewriting input-file references to the actual staged names. |
| Ball position                                                                | Overlay page memory                                   | In-session only (Amendment D)                                                                       |

## Trust model

1. **The remote ComfyUI page is untrusted.** It gets no preload, no IPC and no Node. It runs `sandbox`ed with `contextIsolation`, in its own partition. It may navigate only within the exact endpoint origin (`isComfyOriginUrl`). New windows, downloads and permission requests are denied by default (enforced in A02/A04).
2. **Main renderer.** It may call only the `COMFYUI_CHANNELS` state/connect/reconnect/layout channels. It cannot start imports or touch files. It never parses ComfyUI JSON (ARCHITECTURE §4.4).
3. **Overlay renderer (workstation-owned local file).** It may call only `COMFYUI_OVERLAY_CHANNELS`. Main accepts these only when `event.sender` is the overlay view's `webContents`. Dialog paths never reach any renderer; outcomes carry Chinese labels, never absolute paths.
4. **Main.** It owns the dialogs, file reads, package verification, uploads and frontend load calls. Before and after every await it checks that the import's endpoint revision equals the live revision and that the mirror URL is still on the endpoint origin. Otherwise the import ends with `TARGET_CHANGED`.
5. **Endpoint rules.** Only `http(s)` is accepted. Credentials, query strings and fragments in the URL are refused. Plain http is allowed only for loopback and private addresses; public hosts require https. Error messages never echo the input.
6. **Truthful outcome.** `summarizeComfyImport` returns `SUCCEEDED` only when every unit is `OPENED` (read-back confirmed). It returns `PARTIAL` when some unit failed or was not attempted, `FAILED` when none opened, and keeps cancellation distinct.

## Ruling

Ruling: the import ball runs in a second workstation-owned `WebContentsView`, not in React DOM. A native child view paints above the renderer, so React z-index cannot cover it, and the ball may not be injected into ComfyUI. Cost if wrong: if A02 shows that resizing an overlay view mid-gesture is unreliable, only the overlay frame protocol (`FRAME` BALL/EXPANDED) changes; the channels and DTOs stay.

## Verification

Commands were run per package from `packages/<pkg>`: `npx tsc -b`, `npx eslint src/`, `npx vitest run`, and `prettier --check` on all three `src` trees. Log: `.tmp/m12/logs/a01-focused-final.log`.

| Package         | Tests          | Types / lint / format |
| --------------- | -------------- | --------------------- |
| workflow-domain | 38/38 (28 new) | exit 0                |
| ipc-contracts   | 39/39 (2 new)  | exit 0                |
| error-codes     | 8/8 (1 new)    | exit 0                |

Dependents: `turbo run typecheck lint build test --force --concurrency=1` filtered to the three packages and every dependent (desktop, workflow-production, prompt-workspace, database and others): **81/81 tasks, 0 cached, exit 0, 19m18.163s**. Log: `.tmp/m12/logs/a01-dependents.log`.

The first run of the new domain tests was already green (`.tmp/m12/logs/a01-domain-tests.log`), so no RED phase is claimed. Initial lint failures (`no-undef` on `URL`, `no-control-regex`, prettier/CRLF) were fixed and are recorded in `a01-focused.log`.
