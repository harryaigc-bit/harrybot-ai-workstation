# M12-A03 Floating import ball (production)

There is exactly one workstation-owned import ball. It lives in the transparent overlay `WebContentsView` above the mirror and never touches the ComfyUI DOM. There is no toolbar, sidebar or second navigation.

## Implementation

| File                                                                                      | Responsibility                                                                                                                                                                                                                                                                  |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/desktop/src/renderer/comfy-overlay.html`, `comfy-overlay/overlay.ts`, `overlay.css` | Separate local page with a strict CSP (`default-src 'none'`). It contains the 48 px circular ball (line folder icon), the dark tooltip pill, the two-item menu, the progress pill and the result card, styled to the approved design (`m12-6-button.png`, `m12-4-results.png`). |
| `comfy-overlay/overlay-model.ts`                                                          | Pure rules: default lower-right position with 24 px inset, 16 px safety margin, 5 px click/drag threshold, 16 px keyboard step, union of frame parts, Chinese disabled reasons, menu and progress labels.                                                                       |
| `apps/desktop/src/preload/comfy-overlay.ts` + `vite.config.overlay-preload.ts`            | Overlay-only preload built as one self-contained CJS file (requires only `electron`). It exposes `hairuiboComfyOverlay` with the five overlay channels and two listeners only.                                                                                                  |
| `vite.config.renderer.ts`, `package.json`                                                 | Multi-page renderer input (`main`, `comfy-overlay`); the overlay preload is part of `build`, `build:preload` and `dev`.                                                                                                                                                         |

## Interaction rules as implemented

- **Frame protocol.** At rest, the overlay view covers only the ball, or the ball plus a tooltip or card (`RECT`). On `pointerdown`, and while the menu is open, it covers U3 as a transparent mask (`EXPANDED`). Elsewhere, ComfyUI receives every input.
- **Drag.**
  - Pointer capture plus screen coordinates keep the drag continuous while the view resizes.
  - Movement over 5 px is a drag, and a drag never opens the menu or imports.
  - Position is clamped inside U3 with the 16 px margin and re-clamped on every U3 resize.
  - Position is kept in memory for the session only (Amendment D). Double-click reset is not implemented.
- **Click.** A real click opens the menu, placed with `placeComfyPopup`: above or below, left- or right-aligned, clamped inside U3. Clicking outside, pressing Escape or Tab, or the window losing focus closes it.
- **Keyboard.**
  - Ball: Enter/Space opens the menu and arrow keys move the ball 16 px.
  - Menu: Up/Down moves between items and Escape closes it.
- **States.**
  - Hover shows the tooltip "导入工作流包". Pressed is 94 % scale, dragging 106 % scale; the open menu turns the ball dark.
  - When unavailable, the ball is grey and a click shows the Chinese reason ("未连接 ComfyUI，暂时无法导入" or "正在等待 ComfyUI 页面就绪，暂时无法导入").
  - While importing, the ball shows a busy ring ("正在导入，请稍候").

In this stage the menu items call the overlay import channels, which are registered by the import bridge in A04/A05.

## Verification

| Check                                                   | Result                                                                                                  |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `apps/desktop` typecheck; eslint on overlay and preload | exit 0                                                                                                  |
| `overlay-model.test.ts`                                 | 6/6: geometry at three U3 sizes, 5 px threshold, Chinese labels                                         |
| `preload/comfy-overlay.test.ts`                         | 3/3: exact surface, no raw IPC/Node, errors keep Chinese message and code, events unwrapped             |
| `preload` + overlay suites                              | 58/58 earlier run, then 9/9 targeted (`.tmp/m12/logs/a03-*.log`)                                        |
| `pnpm run build` (desktop)                              | exit 0: `dist/preload/comfy-overlay.cjs` (requires only `electron`), `dist/renderer/comfy-overlay.html` |

Real-mouse drag, click-through and screenshots are A10 items (computer-use, user-approved for the test windows only).
