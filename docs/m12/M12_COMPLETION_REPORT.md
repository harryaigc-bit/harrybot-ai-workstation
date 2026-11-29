# M12 Completion Report — ComfyUI Embedded Mirror & Import Bridge

**Status: ready for final review. No M12 seal tag has been created and M13 has not started.**

Branch `integration/m12` (worktree `D:/hairuibo-worktrees/hairuibo-m12`) builds on the M11 seal `a7acea5a5ca25bbdeef2569d6683a4a7fc1aa5f1`. Authority:

- [M12_MASTER_INSTRUCTION_EN.txt](M12_MASTER_INSTRUCTION_EN.txt)
- [M12_DESIGN_GATE_SUPPLEMENT_EN.txt](M12_DESIGN_GATE_SUPPLEMENT_EN.txt)
- [M12_APPROVED_DESIGN_ADDENDUM.md](M12_APPROVED_DESIGN_ADDENDUM.md)
- the user's later instructions in this session: the completion instruction, the local and remote ComfyUI targets, and the scope adjustment declaring ComfyUI environment maintenance out of M12.

## What M12 delivers

1. **Real ComfyUI mirror.** "ComfyUI" in U1 directly after "工作流". U2 is hidden and the whole U3 shows the actual configured ComfyUI website in a sandboxed native `WebContentsView`: no iframe, no fake page, no rebuilt ComfyUI UI. Native tabs, menus, queue and settings stay with ComfyUI.
2. **Minimal connection.** The endpoint is session-scoped, from `HAIRUIBO_COMFYUI_HOST/PORT` or the unconfigured card ("连接 ComfyUI"). It is never persisted. States come from real evidence: 尚未配置 / 正在连接 / 无法连接 / 拒绝访问, with 重新连接 / 更换地址.
3. **One floating import ball** in a separate transparent workstation view above the mirror. It can be dragged only within U3 (16 px margin, 5 px click/drag threshold) and rests lower right above ComfyUI's canvas toolbar. It yields to ComfyUI modals. A click opens the two-item Chinese menu.
4. **导入工作流 JSON.** Native picker → M11 `analyzeWorkflowJson` → UI format only (API refused, never converted) → ComfyUI's own `loadGraphData` → a new **native** tab, confirmed by read-back from ComfyUI's workflow store.
5. **导入完整工作流包.** Native folder picker → M11 **`verifyWorkflowPackage`** → `hairuibo-h3-ui/1` scope → byte-exact Prompt Version check → target node check → exact image upload with SHA256 read-back → rewrite of the M11 binding paths only → each unit as its own native tab in source order → final multi-open read-back.
6. **Truthful Chinese status**: 准备导入, 正在验证文件, 正在上传素材, 正在加载工作流, 导入成功, 导入失败, 部分导入失败.
7. **Boundaries.** Renderer is UI only. Main owns files, dialogs, verification and ComfyUI communication. Preloads are narrow. The remote page has no preload or Node. Nothing about ComfyUI is stored, and there are no database changes.

## Stage ledger

| Stage   | Commit                          | Summary                                                                                 |
| ------- | ------------------------------- | --------------------------------------------------------------------------------------- |
| A00     | `459030a`                       | Precheck, design authority, clean baseline 96/96                                        |
| A01     | `ee3f014`                       | Contracts and trust model                                                               |
| A02-pre | `c857b91`                       | Stub embed spike (not certification)                                                    |
| A02     | `0821fa8`                       | Real mirror view, security policy, connection state                                     |
| A03     | `5867f62`                       | Floating import ball overlay                                                            |
| A04     | `a6b7738`                       | Native JSON import                                                                      |
| A05     | `664bc41`                       | M11 directory package import                                                            |
| A06     | `6dc68d8`                       | Truthful native multi-workflow open                                                     |
| A07     | `9c9cd8f`                       | Import status system acceptance                                                         |
| A08     | `9341f91`                       | Main/Preload/Renderer boundary and Chinese UI checks                                    |
| A09     | `a60c5e8`                       | Persistence boundary audit                                                              |
| A10     | `ec5d5d7`, `d66f093`, `8e7a094` | Runtime harness and verification on the real remote ComfyUI (7 defects found and fixed) |
| Note    | `ac5b6a7`                       | Remote ComfyUI compatibility audit, recorded as a user-environment note                 |
| A11     | `c4ea816`                       | Full regression 96/96, import and runtime reports                                       |
| A12     | this commit                     | Completion report and final flags                                                       |

## Final flags

```
M12_PRECHECK_PASS=YES
M12_DESIGN_HANDOFF_VERIFIED=YES
M12_REAL_MIRROR_PASS=YES                 (real remote ComfyUI 0.3.67 / frontend 1.28.8, real mouse + screenshots)
M12_SECURE_EMBED_PASS=YES                (sandbox, no preload/Node, origin-locked navigation, no windows/downloads)
M12_FLOATING_BALL_DRAG_PASS=YES          (real mouse: drag, U1 refused, clamp, click vs drag, resize, modal yield)
M12_NATIVE_JSON_IMPORT_PASS=YES          (live native dialog → native tab confirmed; invalid/API refused live)
M12_M11_PACKAGE_VERIFY_PASS=YES          (M11 verifier reused; live tamper refusal; 5 physical packages verified)
M12_T2V_IMPORT_PASS=NOT_TESTED_LIVE      (fixture + physical-package preparation PASS; live verify+refusal PASS;
                                          live open not executed: user ComfyUI lacks required core nodes)
M12_I2V_IMPORT_PASS=NOT_TESTED_LIVE      (same; upload + SHA256 read-back + reference rewrite PASS in fixture tests;
                                          live no-upload-on-refusal PASS)
M12_NATIVE_MULTI_WORKFLOW_PASS=YES       (native-tab mechanism live; multi-unit order/read-back/replacement in tests;
                                          live 5-tab package open NOT_TESTED, same user-environment reason)
M12_CHINESE_UI_PASS=YES
M12_ELECTRON_RUNTIME_PASS=YES
M12_FULL_REGRESSION_PASS=YES             (96/96, 0 cached, exit 0, at 8e7a094)
M12_DB_AND_HISTORY_PRESERVED=YES
M11_SEAL_UNCHANGED=YES
M10_SEAL_UNCHANGED=YES
LIVE_COMFYUI_LOAD=PASS
LIVE_REMOTE_CONNECTION=PASS
LIVE_VENDOR_GENERATION=NOT_EXECUTED
LIVE_VIDEO_GENERATION=NOT_EXECUTED
USER_ENVIRONMENT_SETUP_OUT_OF_SCOPE=YES
COMFYUI_ENVIRONMENT_COMPATIBILITY_NOTE=user remote ComfyUI 0.3.67 lacks MiniMaxH3ImageToVideo, ComfyMathExpression,
                                       ResolutionSelector and CLIPLoader type "minimax" (core in ComfyUI v0.33.4)
CRITICAL_BLOCKERS=NONE
GIT_CLEAN=YES
M12_FINAL_READY=YES                      (for final review, with the live H3 package open recorded as NOT_TESTED above)
M12_READY_FOR_FINAL_REVIEW=YES
```

## Known limitations

- A live open of the audited H3 t2v/i2v packages needs a ComfyUI with the H3 core nodes (verified locally in Comfy Desktop 0.33.4 by source, not run). See [M12_REMOTE_COMFYUI_COMPATIBILITY.md](M12_REMOTE_COMFYUI_COMPATIBILITY.md).
- OS drag-and-drop of JSON files onto the canvas was not exercised. M12 does not intercept it.
- Help links that open new windows are blocked by design. ComfyUI browser-side drafts last for the app session only (in-memory partition).
- Supported package scope: M11 `hairuibo-h3-ui/1` UI-format t2v/i2v with image media. Other adapters, video/audio media and ZIP are refused.
- The ball may rest over pannable graph content (nodes); it never covers interactive ComfyUI controls in the verified layouts and can be dragged anywhere in U3.

## Reports

[M12_FINAL_REGRESSION_REPORT.md](M12_FINAL_REGRESSION_REPORT.md) · [M12_COMFYUI_IMPORT_REPORT.md](M12_COMFYUI_IMPORT_REPORT.md) · [M12_ELECTRON_RUNTIME_REPORT.md](M12_ELECTRON_RUNTIME_REPORT.md) · [M12_REMOTE_COMFYUI_COMPATIBILITY.md](M12_REMOTE_COMFYUI_COMPATIBILITY.md) · stage reports A01–A10 · [M12_STAGE_LEDGER.md](M12_STAGE_LEDGER.md).
