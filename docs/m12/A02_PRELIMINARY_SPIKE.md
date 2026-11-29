# M12-A02 Preliminary embed spike (NOT A02 certification)

**Status: PRELIMINARY_STUB. A02 is not certified.** The mirror in this spike loaded an authored local stub page, not ComfyUI. Under the supplement, A02 certification requires a real reachable ComfyUI instance with a known version and access method, plus real interaction. None is available, so `M12_REAL_MIRROR_PASS` and `M12_SECURE_EMBED_PASS` stay NOT_TESTED.

## Purpose

The goal is to de-risk the proposed composition before the live gate: two `WebContentsView`s in one `BrowserWindow`, a mirror plus a transparent workstation-owned overlay, with a BALL/EXPANDED frame protocol. The spike also checks the mirror's sandbox hooks. No production code was changed.

## How it ran

```bash
apps/desktop/node_modules/electron/dist/electron.exe scripts/m12/embed-spike/main.cjs
```

The run was executed from `.tmp/m12/spike/`, whose source is identical to `scripts/m12/embed-spike/` apart from the output path.

The run used Electron 33.4.11 and exited 0 with 17/17 steps passing. Log: `.tmp/m12/logs/a02-prelim-spike.log`. Evidence: `.tmp/m12/artifacts/a02-prelim/a02-prelim-spike.json`. Input was injected only with `webContents.sendInputEvent`; no operating-system mouse or keyboard input was used.

| #     | Check                                                                                  | Result |
| ----- | -------------------------------------------------------------------------------------- | ------ |
| 1     | Overlay view stacked after the mirror (`contentView.children` order)                   | PASS   |
| 2     | Default ball at lower right with 24 px inset; overlay bounds equal the 48 px ball only | PASS   |
| 3     | Click without movement opens the menu (above, right-aligned); overlay expands to U3    | PASS   |
| 4     | Escape closes the menu; overlay shrinks back to the ball                               | PASS   |
| 5     | Drag past the window clamps at the 16 px margin and never opens the menu               | PASS   |
| 6     | Near the top-left, the menu flips below and left-aligns                                | PASS   |
| 7     | Click outside closes the menu                                                          | PASS   |
| 8     | Mirror page receives pointer, wheel and keyboard events (direct injection)             | PASS   |
| 9     | Mirror has no `require`, `process`, overlay bridge or `hairuiboAPI`                    | PASS   |
| 10    | Cross-origin navigation blocked                                                        | PASS   |
| 11    | `window.open` denied; no new window                                                    | PASS   |
| 12    | Permission request (media) denied; permission query state is `denied`                  | PASS   |
| 13    | Download blocked                                                                       | PASS   |
| 14    | Cross-origin redirect blocked                                                          | PASS   |
| 15–17 | Resize to 1024×768, 1920×1080 and 1366×768: mirror fills U3 and the ball stays inside  | PASS   |

## What this does NOT prove (required in real A02)

1. **OS hit-testing.** `sendInputEvent` targets a chosen `webContents` directly. It does not show that a real mouse over the ball reaches the overlay, or that a real mouse elsewhere reaches ComfyUI.
2. **Visual composition.** No composited image was captured. `desktopCapturer` did not list the spike window, and PowerShell `CopyFromScreen` failed with an invalid desktop handle from the agent shell. The blank bitmaps it produced were deleted rather than kept as evidence. A02 needs a real screenshot, for example the computer-use tool with your approval.
3. **Pointer continuity when the overlay resizes mid-gesture.** The spike re-sent events at the new coordinates after expansion. Whether a real held button keeps delivering moves after the view grows must be shown with real input.
4. **ComfyUI-specific behavior.** This includes rendering, native tabs and menus, JSON drag/drop, its own requests and websockets under the navigation policy, authentication, and frame or CSP headers.
5. **Native tooltip.** The "导入工作流包" `title` tooltip is not shown via synthetic input.

## Consequence

The composition is mechanically viable and remains the A02 candidate. If real input in A02 shows a gap at points 1 or 3, the fallback is to expand the overlay to U3 on `pointerdown` before movement (the handoff §4.3 mask). That changes only the overlay frame protocol, not the A01 contracts.
