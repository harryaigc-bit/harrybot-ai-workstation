/**
 * ComfyUI overlay (M12 ball + M14 unified panel): exactly one draggable ball, the unified panel it
 * opens (工作流管理 / 生成任务) and a status chip for imports. Runs in its own transparent
 * WebContentsView above the real ComfyUI mirror and never touches the ComfyUI page. The ball position
 * is kept in memory for this session only. The ball, its drag rules and the frame live here; the
 * panel is the React tree in `panel/OverlayApp.tsx`.
 */
import '../styles/design-system.css';
import './overlay.css';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { ComfyOverlayApi, ComfyOverlayContext } from '@hairuibo/ipc-contracts';
import type { ComfyRect } from '@hairuibo/workflow-domain';
import { ExecutionStore } from '../execution/execution-store';
import { ColabStore } from './colab-store';
import { ImportController } from './import-controller';
import {
  BALL_SIZE,
  KEY_STEP,
  dragBall,
  exceedsDragThreshold,
  placePanel,
  restingBall,
  tooltipText,
  unionRects,
} from './overlay-model';
import type { PanelTab } from './ui-store';
import { OverlayUiStore } from './ui-store';
import { OverlayApp } from './panel/OverlayApp';
import { overlayExecutionApi } from './tasks-adapter';

declare global {
  interface Window {
    hairuiboComfyOverlay: ComfyOverlayApi;
  }
}

const api = window.hairuiboComfyOverlay;
const root = document.getElementById('overlay-root') as HTMLDivElement;
root.classList.add('ovp');

const FOLDER_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4.4l2 2.2h8.6A1.5 1.5 0 0 1 21 9.7v8.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/></svg>';

const ui = new OverlayUiStore();
const controller = new ImportController(api);
const tasks = new ExecutionStore(overlayExecutionApi(api));
const colab = new ColabStore(api);
colab.listen();
colab.subscribe(() => render());

const state: {
  /** Where the user last dropped the ball (session only); null = default lower-right anchor. */
  placed: ComfyRect | null;
  press: { pointerId: number; x: number; y: number; origin: ComfyRect; moved: boolean } | null;
  hovering: boolean;
} = { placed: null, press: null, hovering: false };

// ---- Elements (persistent so pointer capture survives updates) ----
const ball = document.createElement('div');
ball.className = 'ov-ball';
ball.setAttribute('role', 'button');
ball.setAttribute('tabindex', '0');
ball.setAttribute('aria-haspopup', 'dialog');
ball.setAttribute('aria-expanded', 'false');
ball.setAttribute('data-od-id', 'comfyui-fab');
ball.innerHTML = FOLDER_ICON;
const tip = document.createElement('div');
tip.className = 'ov-tip';
tip.setAttribute('role', 'tooltip');
const reactHost = document.createElement('div');
reactHost.className = 'ov-react';
root.append(reactHost, tip, ball);

// ---- Geometry and frame ----
function u3(): ComfyOverlayContext['u3'] {
  return ui.getState().context?.u3 ?? { width: 0, height: 0 };
}
function ballRect(): ComfyRect | null {
  return ui.getState().ball;
}
function tipRect(): ComfyRect | null {
  const current = ballRect();
  if (!current || tip.hidden) return null;
  const width = Math.ceil(tip.offsetWidth);
  const onLeft = current.x + BALL_SIZE / 2 > u3().width / 2;
  return {
    x: onLeft ? current.x - 8 - width : current.x + BALL_SIZE + 8,
    y: current.y + (BALL_SIZE - 32) / 2,
    width,
    height: 32,
  };
}
/** The status chip is sized by its content: read it from the document, in U3 coordinates. */
function chipRect(): ComfyRect | null {
  const element = document.querySelector('.ovp-chip');
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  const frame = ui.getState().frame;
  return {
    x: Math.round(frame.x + rect.left),
    y: Math.round(frame.y + rect.top),
    width: Math.ceil(rect.width),
    height: Math.ceil(rect.height),
  };
}
function place(element: HTMLElement, rect: ComfyRect | null): void {
  if (!rect) return;
  const frame = ui.getState().frame;
  element.style.left = `${rect.x - frame.x}px`;
  element.style.top = `${rect.y - frame.y}px`;
}
function layoutElements(): void {
  const current = ballRect();
  if (!current) return;
  place(ball, current);
  place(tip, tipRect());
}

let frameRequest = 0;
let lastRequest = '';
async function syncFrame(): Promise<void> {
  const current = ballRect();
  if (!current || !ui.getState().context || !u3().width) return;
  const expanded = state.press !== null;
  const parts = [current, tipRect()];
  if (ui.getState().open) parts.push(placePanel(current, u3()));
  parts.push(chipRect());
  const request = expanded
    ? ({ mode: 'EXPANDED' } as const)
    : ({
        mode: 'RECT',
        rect: unionRects(parts.filter((rect): rect is ComfyRect => rect !== null)),
      } as const);
  const key = JSON.stringify(request);
  if (key === lastRequest) {
    layoutElements();
    return;
  }
  lastRequest = key;
  const id = ++frameRequest;
  try {
    const applied = await api.FRAME(request);
    if (id !== frameRequest) return;
    ui.set({ frame: applied.frame });
  } catch {
    lastRequest = '';
    // keep the last applied frame
  }
  layoutElements();
}

// ---- Rendering of the ball ----
function render(): void {
  const { context, open } = ui.getState();
  const colabView = colab.getState().view;
  ball.classList.toggle('is-busy', !!context?.importing || !!colabView?.busy);
  ball.classList.toggle('is-colab-live', !!colabView?.tunnel.active);
  ball.classList.toggle('is-open', open);
  ball.classList.toggle('is-dragging', !!state.press?.moved);
  ball.setAttribute('aria-expanded', String(open));
  const label = tooltipText(context);
  ball.setAttribute('aria-label', label);
  tip.textContent = label;
  tip.hidden = !(state.hovering && !open && !state.press);
  layoutElements();
}

// ---- Panel ----
function setPanel(open: boolean, tab?: PanelTab): void {
  ui.set({ open, ...(tab ? { tab } : {}) });
  render();
  void syncFrame();
  if (open) {
    // Move focus to the selected tab (the design's behaviour); the panel is committed on the next frame.
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>('.pnl [role="tab"][aria-selected="true"]')?.focus(),
    );
  }
}
function closePanel(): void {
  setPanel(false);
  ball.focus();
}
const togglePanel = (): void => (ui.getState().open ? closePanel() : setPanel(true));

createRoot(reactHost).render(
  createElement(OverlayApp, {
    ui,
    controller,
    tasks,
    colab,
    onClose: closePanel,
    onTab: (tab) => ui.set({ tab }),
    onLayout: () => void syncFrame(),
  }),
);

// ---- Input ----
ball.addEventListener('pointerenter', () => {
  state.hovering = true;
  render();
  void syncFrame();
});
ball.addEventListener('pointerleave', () => {
  state.hovering = false;
  render();
  void syncFrame();
});
ball.addEventListener('pointerdown', (event) => {
  const current = ballRect();
  if (event.button !== 0 || !current) return;
  event.preventDefault();
  ball.setPointerCapture(event.pointerId);
  // Screen coordinates stay valid while the overlay view grows into the transparent U3 mask.
  state.press = {
    pointerId: event.pointerId,
    x: event.screenX,
    y: event.screenY,
    origin: { ...current },
    moved: false,
  };
  ball.classList.add('is-pressed');
  render();
  void syncFrame();
});
ball.addEventListener('pointermove', (event) => {
  const press = state.press;
  if (!press || event.pointerId !== press.pointerId) return;
  const dx = event.screenX - press.x;
  const dy = event.screenY - press.y;
  if (!press.moved && exceedsDragThreshold(dx, dy)) press.moved = true;
  if (press.moved) {
    ui.set({ ball: dragBall(press.origin, dx, dy, u3()) });
    render();
  }
});
function endPress(event: PointerEvent, cancelled: boolean): void {
  const press = state.press;
  if (!press || event.pointerId !== press.pointerId) return;
  state.press = null;
  ball.classList.remove('is-pressed');
  if (ball.hasPointerCapture(event.pointerId)) ball.releasePointerCapture(event.pointerId);
  // A drag never opens the panel; only a real click does.
  const current = ballRect();
  if (press.moved && current) state.placed = { ...current };
  if (!press.moved && !cancelled) {
    togglePanel();
    return;
  }
  render();
  void syncFrame();
}
ball.addEventListener('pointerup', (event) => endPress(event, false));
ball.addEventListener('pointercancel', (event) => endPress(event, true));
ball.addEventListener('lostpointercapture', (event) => endPress(event, true));

ball.addEventListener('keydown', (event) => {
  const current = ballRect();
  if (!current) return;
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    togglePanel();
    return;
  }
  if (event.key === 'Escape') {
    if (ui.getState().open) closePanel();
    return;
  }
  const moves: Record<string, [number, number]> = {
    ArrowLeft: [-KEY_STEP, 0],
    ArrowRight: [KEY_STEP, 0],
    ArrowUp: [0, -KEY_STEP],
    ArrowDown: [0, KEY_STEP],
  };
  const move = moves[event.key];
  if (move) {
    event.preventDefault();
    const next = dragBall(current, move[0], move[1], u3());
    state.placed = { ...next };
    ui.set({ ball: next });
    render();
    void syncFrame();
  }
});

// ---- Context from Main ----
function applyContext(context: ComfyOverlayContext): void {
  document.documentElement.dataset['theme'] = context.theme;
  ui.set({
    context,
    ...(context.u3.width > 0 && context.u3.height > 0
      ? { ball: restingBall(state.placed, context.u3) }
      : {}),
  });
  render();
  void syncFrame();
}
api.onContextChanged(applyContext);
void api
  .CONTEXT({})
  .then(applyContext)
  .catch(() => undefined);
