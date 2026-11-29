# M12 Approved Design Addendum

## Authority

| Source                                                                 | Role                                                                                                                                                                                                                                              | SHA256                                                             |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [M12_MASTER_INSTRUCTION_EN.txt](M12_MASTER_INSTRUCTION_EN.txt)         | Original M12 instruction v1.0. Precedence on security, verification and out-of-scope features.                                                                                                                                                    | `7bf78c0b025c35086f95f335552ce4199578e131f9644494c697b137ee0b0e0a` |
| [M12_DESIGN_GATE_SUPPLEMENT_EN.txt](M12_DESIGN_GATE_SUPPLEMENT_EN.txt) | Design Review Acceptance and A00 Gate Resolution, Supplement v1.0. The user submitted it deliberately to Claude Code on 2026-10-11. It approves the reviewed design with amendments A–F and takes precedence over conflicting prototype behavior. | `4ae6dc00e07c46fe3d0a666a24ce81e4dcacaf34b38870f83bb2711a1c99c6f1` |

Both texts are byte-identical copies of the user-supplied files in `C:/Users/MECHREVO/Downloads/`.

## Reviewed design artifacts

Location: the local Open Design project `C:/Users/MECHREVO/AppData/Roaming/Open Design/namespaces/release-stable-win/data/projects/6bae1512-840e-4d80-b926-c17eeaedd9a4/`. These are the same files the supplement names from the user-supplied ZIP; their hashes match.

| File                               | SHA256                                                                                  |
| ---------------------------------- | --------------------------------------------------------------------------------------- |
| `m12-comfyui-handoff.md`           | `03bdcd101f1710254227aede2eab44ded16389fbf3b6eb197eb2a84d39760aaa` (matches supplement) |
| `comfyui.html`                     | `ae0194c2f5a5fdab77eb61a389ddc75df62fde2df6c955165ee5877a8b8d469e` (matches supplement) |
| `screenshots/m12-1-connection.png` | `e9cad86bfb33ed5d283cc3a43d7bf29601b8a82f83577fdbc449adb3e2c08057`                      |
| `screenshots/m12-2-mirror.png`     | `cd6aa64c8de072e49a51075224e1d91a2b91a512442e3fbd04b72c2bc11037ad`                      |
| `screenshots/m12-3-import.png`     | `5f0fb2408efafd0291366e362a1fc094e9948049faa1484d23724e9a95cdb0d7`                      |
| `screenshots/m12-4-results.png`    | `e105bfabfbf5a55680c5d23ec67b320e0df7d449cc0b93ac41c97c088f3aa4ad`                      |
| `screenshots/m12-5-sizes.png`      | `f11b1dc87ce9337cb203b85d9976747287bbd04acab14289e7d764fef76995cd`                      |
| `screenshots/m12-6-button.png`     | `881a9905ee85d72aba95d736f8bb0bf355ef412dc544f2dcd8bfc3874add7fb2`                      |

The handoff's own status line still reads "状态：UI/UX 原型，等待审阅" because it predates the external review. It was not edited. Approval comes only from the user's submission of the supplement. The prototype source was read and never modified.

## Approved page design (binding)

1. U1 stays visible. "ComfyUI" is inserted directly after "工作流". U2 is hidden on this route. The rest of the area (U3) shows the actual ComfyUI website.
2. There is no product toolbar, extra navigation strip, custom node canvas, model panel, queue, history, workflow list or workstation-owned workflow tab.
3. Exactly one 48 px circular workstation-owned import ball sits above the mirror. It starts at the lower right with a 24 px inset, has a 16 px minimum safety margin, and can be dragged only within U3. A 5 px threshold separates click from drag, and a drag never imports. Its position is clamped on resize. It supports keyboard focus, Escape and arrow-key movement in 16 px steps.
4. One click opens a compact two-item menu: "导入工作流 JSON" and "导入完整工作流包". The menu flips and is clamped to stay in U3. Clicking outside, pressing Escape or choosing an item closes it.
5. Progress and result feedback uses the handoff §7 Chinese copy and stays inside U3. Success is shown only for a ComfyUI-confirmed load.
6. A minimal transient connection card is allowed only for the unconfigured, loading, unreachable and authorization-error states. While connected, the page shows only the mirror and the ball.
7. The prototype's 1180 px global minimum width is not carried over. Layout is verified at 1024×768, 1366×768 and 1920×1080.
8. The prototype placeholder ("原型占位"), fake nodes and simulated import success never ship.

## Amendments and how M12 realizes them

**A. Endpoint configuration.** Production has no "总设置" entry and no ComfyUI endpoint setting. The A00 scan found zero matches across 621 source files. The only prior convention is the commented-out `HAIRUIBO_COMFYUI_HOST` / `HAIRUIBO_COMFYUI_PORT` in `.env.example`, which no code reads.

Decision:

- Main holds one **session-scoped** endpoint in memory. It is never written to SQLite, the Registry or settings files, and it is lost when the app exits.
- Source 1: if both environment variables are set and pass validation, Main uses them as the configured endpoint. This applies the documented `HAIRUIBO_COMFYUI_` convention, and the renderer never reads `process.env`.
- Source 2: otherwise the unconfigured card shows one URL field and a "连接 ComfyUI" action. The failure and authorization-error cards offer "重新连接".
- No global Settings module is added, and the connected mirror never shows a URL bar. Credentials are never persisted or logged. Authentication stays with the endpoint's own page.

**B. JSON.** Only verified ComfyUI UI-format graphs can be loaded. API-format JSON (`class_type` map) is recognized only to show the Chinese warning "该文件是 ComfyUI 接口格式（API）工作流，暂不支持在 ComfyUI 界面中直接打开。" It is never opened, converted or queued.

**C. Package verification.** Packages are checked with the public `verifyWorkflowPackage` from `@hairuibo/workflow-production`, which covers membership, sizes, SHA256, `manifest.json`/`checksums.json`, symlinks/junctions, traversal and duplicates. M12 adds only stricter scope checks (`hairuibo-h3-ui/1` adapter, t2v/i2v only). Packages are directories only, and ZIP support is never advertised.

**D. Ball persistence.** The ball's position is held in renderer memory for the session only. There is no `comfy.fab` database field and no localStorage key. Double-click-to-reset is not implemented.

**E. Drag and drop.** ComfyUI's native JSON drop onto its own canvas is left untouched, and the workstation intercepts nothing. Dropping a whole package folder is not supported. The native directory picker is the verified path, and folder-drop compatibility will be reported honestly.

**F. Multi-workflow packages.** Every physical M11 package audited in A00 contains five generation-unit workflows, so multi-open is the normal case. Graphs are loaded only through the actual ComfyUI frontend's own workflow and tab mechanism, in source order. Success requires read-back evidence that every graph opened. If multi-open is unreliable, the import is blocked or reported as an explicit partial result.

## Conflicts with prototype behavior and their resolution

| Prototype behavior (handoff)                       | Ruling                                                                                         |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| §6.1 treats API `class_type` JSON as importable    | Amendment B: warning only                                                                      |
| §6.2 checks presence and counts only               | Amendment C: full verifier                                                                     |
| §4.4 persists `comfy.fab`; §4.6 double-click reset | Amendment D: in-session only; no double-click reset                                            |
| §4.3 iframe drag mask                              | The mirror is a native child view, not an iframe. The overlay technique must be proven in A02. |
| `set.comfy` in Settings                            | Amendment A: session endpoint on the connection card                                           |
| §10 "用原型占位继续预览"                           | Not shipped                                                                                    |

## Out of scope (unchanged)

The following are out of scope: queue or prompt submission, generation, GPU rental and AutoDL, ComfyUI installation or reconfiguration, ZIP, API-to-UI conversion, new model adapters, H3 fl2v/r2v/v2v/rv2v, other vendors, download into Portfolio, M13, and final tags.

## Runtime-driven adjustments (A10, real ComfyUI)

These keep the approved design intent and the user's requirement that the ball must not cover critical ComfyUI controls.

1. **Default position.** The design specifies the lower right with a 24 px inset. On the real ComfyUI page, its own bottom-right canvas toolbar (zoom, fit, minimap and link toggles) occupies roughly the bottom 90 px, so the unmoved ball now rests 24 px from the right and **104 px from the bottom**. It stays anchored there as U3 resizes until the user drags it; afterwards the dropped position is kept (clamped) and restored when U3 grows.
2. **ComfyUI modals.** While the real page shows a modal dialog (standard ARIA `role="dialog"` with `aria-modal="true"`, or `role="alertdialog"`, detected read-only by Main), the ball steps aside: the overlay view takes no area. It returns when the dialog closes. ComfyUI's DOM is never modified.
