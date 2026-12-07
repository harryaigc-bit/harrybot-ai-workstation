import {
  createGalaxyPhysicsState,
  stepGalaxyPhysics,
  type GalaxyPhysicsState,
  type PhysicsLinkInput,
  type PhysicsNodeInput,
} from './galaxy-physics';
import type { GalaxyPhysicsParams } from './types';

export type GalaxyWorkerInMessage =
  | {
      readonly type: 'init';
      readonly nodes: readonly PhysicsNodeInput[];
      readonly links: readonly PhysicsLinkInput[];
      readonly params: GalaxyPhysicsParams;
      readonly genesis: boolean;
    }
  | {
      readonly type: 'params';
      readonly params: GalaxyPhysicsParams;
      readonly reheat?: number;
    }
  | { readonly type: 'reheat'; readonly alpha?: number }
  | { readonly type: 'pause' }
  | { readonly type: 'resume' }
  | { readonly type: 'stop' };

export interface GalaxyWorkerOutMessage {
  readonly type: 'positions';
  readonly positions: Float32Array;
  readonly alpha: number;
}

const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<GalaxyWorkerInMessage>) => void) | null;
  postMessage: (value: unknown, transfer?: Transferable[]) => void;
};

let state: GalaxyPhysicsState | null = null;
let paused = false;
let timerId: ReturnType<typeof setTimeout> | null = null;

function clearTimer(): void {
  if (timerId !== null) {
    clearTimeout(timerId);
    timerId = null;
  }
}

function scheduleNextTick(): void {
  clearTimer();
  if (paused || !state || state.alpha <= 0.002) return;
  timerId = setTimeout(runTick, 16);
}

function runTick(): void {
  timerId = null;
  if (paused || !state) return;
  const nextAlpha = stepGalaxyPhysics(state);
  const copy = new Float32Array(state.positions);
  scope.postMessage(
    {
      type: 'positions',
      positions: copy,
      alpha: nextAlpha,
    } satisfies GalaxyWorkerOutMessage,
    [copy.buffer],
  );
  if (nextAlpha > 0.002) {
    scheduleNextTick();
  }
}

scope.onmessage = (event) => {
  const msg = event.data;
  if (msg.type === 'init') {
    clearTimer();
    paused = false;
    state = createGalaxyPhysicsState(msg.nodes, msg.links, msg.params, msg.genesis);
    const copy = new Float32Array(state.positions);
    scope.postMessage(
      {
        type: 'positions',
        positions: copy,
        alpha: state.alpha,
      } satisfies GalaxyWorkerOutMessage,
      [copy.buffer],
    );
    scheduleNextTick();
    return;
  }
  if (!state) return;
  if (msg.type === 'params') {
    state.params = { ...msg.params };
    state.alpha = Math.max(state.alpha, msg.reheat ?? 0.52);
    if (!paused && timerId === null) scheduleNextTick();
    return;
  }
  if (msg.type === 'reheat') {
    state.alpha = Math.max(state.alpha, msg.alpha ?? 0.65);
    if (!paused && timerId === null) scheduleNextTick();
    return;
  }
  if (msg.type === 'pause') {
    paused = true;
    clearTimer();
    return;
  }
  if (msg.type === 'resume') {
    paused = false;
    scheduleNextTick();
    return;
  }
  clearTimer();
  state = null;
};
