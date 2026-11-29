# M12 Electron Runtime Report

## Architecture (as built and proven)

The main `BrowserWindow` keeps its M01 security settings (`contextIsolation`, `sandbox`, no `nodeIntegration`, `webviewTag: false`) and has two `WebContentsView` children:

1. **Mirror.** The real ComfyUI site. Sandboxed, `contextIsolation`, no Node, `webSecurity`, **no preload**, in-memory partition `hairuibo-comfyui-mirror`. Navigation and redirects are allowed only to the exact endpoint origin (subframes may also use `about:blank`/`about:srcdoc`). `window.open` and `<webview>` are denied, every download is cancelled, and the only permission granted is same-origin sanitized clipboard writes. State is based on real evidence: HTTP preflight, main-frame load events and a frontend readiness probe.
2. **Overlay.** A workstation-owned local page with a strict CSP and a separate self-contained preload exposing only the five overlay channels. It is stacked above the mirror with a transparent background. It covers only the ball (plus tooltip or card), or all of U3 during a drag or open menu. It takes no area while ComfyUI shows a modal dialog.

The renderer reports the U3 rectangle (tracked every frame, sent on change). Main clamps it and positions both views. No iframe is used, and ComfyUI's DOM is never modified; Main only runs read-only probes and ComfyUI's own `loadGraphData`.

## Runtime evidence

| Run                                                                       | Result | Evidence                                                                                                                                     |
| ------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Preliminary stub spike (A02-pre)                                          | 17/17  | `.tmp/m12/artifacts/a02-prelim/`                                                                                                             |
| `offline` phase (built app)                                               | PASS   | `.tmp/m12/logs/a10-offline.log`, `.tmp/m12/artifacts/a10/offline-result.json`                                                                |
| `live` phase vs remote ComfyUI 0.3.67 / frontend 1.28.8                   | PASS   | `.tmp/m12/logs/a10-live-remote.log`, `.tmp/m12/artifacts/a10/live-remote-result.json`, `live-mirror-page.png`, `live-json-core-imported.png` |
| `interactive` + computer-use real mouse (user-approved, test window only) | PASS   | `.tmp/m12/artifacts/a10/computer-use/01–13`                                                                                                  |

Details per step: [A10_REPORT.md](A10_REPORT.md).

## UI acceptance (Simplified Chinese)

| Item                                                                                                                                                 | Status                          |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| U1 keeps navigation; "ComfyUI" sits directly after "工作流"; no U2; U3 is the mirror                                                                 | PASS (screenshots 01, 12)       |
| No product toolbar, side panel, second navigation or app-owned tabs                                                                                  | PASS                            |
| Exactly one ball: 48 px, white, line folder icon, dark tooltip "导入工作流包", dark when the menu is open, grey with Chinese reason when unavailable | PASS (02, 04, offline phase)    |
| Two-item menu "导入工作流 JSON" / "导入完整工作流包" with hints; flips and clamps inside U3                                                          | PASS (04, 09)                   |
| Drag inside U3 only, 16 px margin, never into U1, 5 px click/drag threshold, a drag never imports                                                    | PASS (06, 07, unit, DOM tests)  |
| Default resting position lower right, above ComfyUI's canvas toolbar; covers no interactive ComfyUI control at 1024×768, 1366×768, 1920×1080         | PASS (13, live probes)          |
| Yields to ComfyUI modals and returns after they close                                                                                                | PASS (live)                     |
| Status: 准备导入 / 正在验证文件 / 正在上传素材 / 正在加载工作流 / 导入成功 / 导入失败 / 部分导入失败                                                 | PASS (DOM tests; live cards)    |
| Connection cards: 尚未配置 / 正在连接 / 无法连接 / 拒绝访问, plus 连接 ComfyUI / 重新连接 / 更换地址                                                 | PASS (DOM tests; offline phase) |
| All M12 user-visible strings Simplified Chinese (product names ComfyUI/JSON kept)                                                                    | PASS (`m12-boundary.test.ts`)   |

## Limits

- OS file drag-and-drop onto the ComfyUI canvas was not exercised (File Explorer is outside the approved computer-use scope). M12 intercepts nothing in the mirror.
- ComfyUI's external help links do not open, because new windows are denied by design.
- ComfyUI's own browser-side state (open tabs, drafts) lasts for the app session only, because the mirror partition is in memory. ComfyUI's server-side saved workflows are unaffected.
- The Electron default menu bar (File/Edit/View) is pre-existing app chrome and unchanged by M12.
