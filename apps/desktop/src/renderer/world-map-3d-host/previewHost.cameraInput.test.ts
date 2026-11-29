// @vitest-environment jsdom
/**
 * CR-08 follow-up: the camera must not move while the host cannot vouch for the project session.
 *
 * Deterministic (fake clock, fake Main API, seeded sequences) against the REAL PreviewHost, the REAL renderer and
 * the REAL OrbitControls; only WebGL is faked. The assertions compare the exact camera state, not a probe.
 *
 * Contract (previewHost.ts, `onInput`): with a displayed terrain, input reaches the controls only within
 * INTERACTION_MIN_INTERVAL_MS after a successful identity read and never after a later failed one. With nothing
 * displayed (fail-closed gate, no terrain) there is nothing to protect: input is not guarded and the next display
 * re-frames the camera. These tests pin both halves, plus the ordering and lifecycle cases around them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INTERACTION_MIN_INTERVAL_MS, PreviewHost } from './previewHost';
import type { HostSnapshot } from './previewModel';
import {
  createFakeApi,
  createFakeEnvironment,
  flush,
  installLayout,
  type Deferred,
  type FakeApi,
} from './testing/hostTestKit';

const hosts: PreviewHost[] = [];
let restoreLayout: () => void;

beforeEach(() => {
  document.body.replaceChildren();
  restoreLayout = installLayout();
});
afterEach(() => {
  hosts.splice(0).forEach((host) => host.dispose());
  restoreLayout();
  vi.restoreAllMocks();
});

interface Setup {
  host: PreviewHost;
  fake: FakeApi;
  env: ReturnType<typeof createFakeEnvironment>;
  element: HTMLElement;
  snapshot: () => HostSnapshot;
  clock: { t: number };
  /** Every settled identity read, in order, with the (fake) time it settled at: an oracle independent of the host. */
  reads: { ok: boolean; at: number }[];
}

function setup(): Setup {
  const clock = { t: 1_000_000 };
  const env = createFakeEnvironment();
  const fake = createFakeApi();
  const element = document.createElement('div');
  document.body.append(element);
  const reads: { ok: boolean; at: number }[] = [];
  const original = fake.api.getCurrentProjectContext.bind(fake.api);
  fake.api.getCurrentProjectContext = async () => {
    try {
      const context = await original();
      reads.push({ ok: true, at: clock.t });
      return context;
    } catch (error) {
      reads.push({ ok: false, at: clock.t });
      throw error;
    }
  };
  const host = new PreviewHost({
    api: fake.api,
    element,
    createRenderer: env.createRenderer,
    sessionPollMs: 1_000_000, // the periodic poll is not part of these scenarios (it is another check source)
    rendererPollMs: 10,
    now: () => clock.t,
  });
  hosts.push(host);
  return { host, fake, env, element, snapshot: host.getSnapshot, clock, reads };
}

async function ready(s: Setup): Promise<void> {
  s.host.setIdentity('p1', 'm1');
  await vi.waitFor(() => expect(s.snapshot().status).toBe('ready'), { timeout: 4000, interval: 4 });
}
const waitFor = (fn: () => void): Promise<void> => vi.waitFor(fn, { timeout: 4000, interval: 4 });

const wheel = (deltaY = -500): WheelEvent =>
  new WheelEvent('wheel', { deltaY, cancelable: true, bubbles: true });
const canvasOf = (s: Setup): HTMLCanvasElement => s.element.querySelector('canvas')!;
/** The exact camera of the newest renderer instance. */
const cameraOf = (s: Setup): { position: number[]; target: number[] } =>
  s.env.renderers.at(-1)!.getCameraState();
const sameCamera = (
  a: { position: number[]; target: number[] },
  b: { position: number[]; target: number[] },
): boolean =>
  [...a.position, ...a.target].every(
    (v, i) => Math.abs(v - [...b.position, ...b.target][i]!) < 1e-9,
  );
const focusEvent = (): boolean => window.dispatchEvent(new Event('focus'));
const failChecks = (s: Setup, count: number): void => {
  for (let i = 0; i < count; i++)
    s.fake.failNext('getCurrentProjectContext', new Error('unreadable'));
};

describe('camera input while the session is unverified', () => {
  it('no wheel reaches the camera while checks are unreadable, at any spacing; the wheel that triggers the verification is never replayed; afterwards input flows again', async () => {
    const s = setup();
    await ready(s);
    const canvas = canvasOf(s);
    const reachedControls = vi.fn(); // a target-phase listener, like the controls themselves
    canvas.addEventListener('wheel', reachedControls);
    const framed = cameraOf(s);

    s.clock.t += 5000; // the verification made while loading is old
    failChecks(s, 2);
    focusEvent(); // check 1 fails
    await waitFor(() => expect(s.snapshot().sessionUnverified).toBe(true));

    const held: WheelEvent[] = [];
    const blocked = async (advance: number): Promise<void> => {
      s.clock.t += advance;
      const event = wheel();
      canvas.dispatchEvent(event);
      held.push(event);
      await flush(30);
      expect(event.defaultPrevented).toBe(true);
      expect(reachedControls).not.toHaveBeenCalled();
      expect(sameCamera(cameraOf(s), framed)).toBe(true);
    };
    await blocked(0); // triggers check 2 (fails): still unverified, not yet closed
    expect(s.snapshot()).toMatchObject({ status: 'ready', sessionUnverified: true });
    await blocked(400); // within the spacing: no further check, still blocked
    expect(s.reads.filter((r) => !r.ok)).toHaveLength(2);
    // 1.2 s later this wheel triggers check 3, which is readable: the SESSION is verified, but this very wheel was
    // already held back and is never applied
    await blocked(INTERACTION_MIN_INTERVAL_MS + 200);
    await waitFor(() => expect(s.snapshot().sessionUnverified).toBe(false));
    expect(reachedControls).not.toHaveBeenCalled();
    expect(sameCamera(cameraOf(s), framed)).toBe(true);

    // normal verified-session control: the next wheel is applied
    canvas.dispatchEvent(wheel());
    expect(reachedControls).toHaveBeenCalledTimes(1);
    expect(sameCamera(cameraOf(s), framed)).toBe(false);
    expect(held.every((e) => e.defaultPrevented)).toBe(true);
  });

  it('a check that never answers is not a verification: wheels stay blocked for as long as it is pending, at one check in total', async () => {
    const s = setup();
    await ready(s);
    const canvas = canvasOf(s);
    const reachedControls = vi.fn();
    canvas.addEventListener('wheel', reachedControls);
    const framed = cameraOf(s);
    s.clock.t += 5000;
    const hold = s.fake.hold('getCurrentProjectContext');
    const reads = s.fake.calls.getCurrentProjectContext;
    for (let i = 0; i < 20; i++) {
      s.clock.t += 700; // well past the spacing, again and again
      canvas.dispatchEvent(wheel());
      await flush(5);
    }
    expect(reachedControls).not.toHaveBeenCalled();
    expect(sameCamera(cameraOf(s), framed)).toBe(true);
    expect(s.fake.calls.getCurrentProjectContext).toBe(reads + 1); // coalesced onto the one pending check
    hold.resolve();
    await flush(30);
    canvas.dispatchEvent(wheel());
    expect(reachedControls).toHaveBeenCalledTimes(1);
  });

  it('a failed read inside the freshness window of an earlier success cancels the freshness: the very next wheel is held back', async () => {
    const s = setup();
    await ready(s); // verified "now": fresh for the next second
    const canvas = canvasOf(s);
    const reachedControls = vi.fn();
    canvas.addEventListener('wheel', reachedControls);
    const framed = cameraOf(s);
    failChecks(s, 1);
    focusEvent(); // no time passes: the failed read comes inside the freshness window
    await waitFor(() => expect(s.snapshot().sessionUnverified).toBe(true));
    expect(s.clock.t - s.reads.find((r) => r.ok)!.at).toBeLessThan(INTERACTION_MIN_INTERVAL_MS);
    const event = wheel();
    canvas.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(reachedControls).not.toHaveBeenCalled();
    expect(sameCamera(cameraOf(s), framed)).toBe(true);
  });

  it('three unreadable checks close the preview; the gate shows no terrain, does not guard input (nothing to protect) and the recovery re-frames the camera exactly', async () => {
    const s = setup();
    await ready(s);
    const canvas = canvasOf(s);
    const framed = cameraOf(s);
    failChecks(s, 3);
    for (let i = 0; i < 3; i++) {
      focusEvent();
      await flush(30);
    }
    await waitFor(() => expect(s.snapshot().status).toBe('gate'));
    expect(s.snapshot()).toMatchObject({ gate: 'UNVERIFIABLE', hasTerrain: false });

    // by design: input in the gate reaches the controls (there is no terrain to protect) ...
    const reachedControls = vi.fn();
    canvas.addEventListener('wheel', reachedControls);
    canvas.dispatchEvent(wheel());
    expect(reachedControls).toHaveBeenCalledTimes(1);
    expect(sameCamera(cameraOf(s), framed)).toBe(false);
    // ... and cannot survive: the display that follows a recovery is framed again
    focusEvent();
    await waitFor(() => expect(s.snapshot().status).toBe('ready'));
    expect(s.snapshot().hasTerrain).toBe(true);
    expect(sameCamera(cameraOf(s), framed)).toBe(true);
  });

  it('a zoom made while the session was verified is user state: unverified phases never undo it, a gate recovery replaces it with the framing', async () => {
    // This is the sequence behind the one recorded E2E failure ("the preview resumes with the identical picture"):
    // input that reached the controls BEFORE the session became unverified (the driver never sent it) changes the
    // picture that the recovery's re-framing then (by design) does not reproduce.
    const s = setup();
    await ready(s);
    const canvas = canvasOf(s);
    const framed = cameraOf(s);
    for (const dy of [100, 100, 100, 100, -100]) canvas.dispatchEvent(wheel(dy)); // fresh: all applied
    const userCamera = cameraOf(s);
    expect(sameCamera(userCamera, framed)).toBe(false);

    s.clock.t += 5000;
    failChecks(s, 3);
    focusEvent();
    await waitFor(() => expect(s.snapshot().sessionUnverified).toBe(true));
    canvas.dispatchEvent(wheel(-500)); // held back
    await flush(30);
    expect(sameCamera(cameraOf(s), userCamera)).toBe(true); // unverified: untouched, not reset either
    // failures so far: the focus check and the held wheel's check; one more closes the preview
    focusEvent();
    await waitFor(() => expect(s.snapshot().status).toBe('gate'));
    focusEvent(); // readable again
    await waitFor(() => expect(s.snapshot().status).toBe('ready'));
    expect(sameCamera(cameraOf(s), framed)).toBe(true);
    expect(sameCamera(cameraOf(s), userCamera)).toBe(false);
  });

  it('context loss and restoration while a check is pending: the guard, not the disabled controls, keeps input away; the camera is untouched; verified input flows afterwards', async () => {
    const s = setup();
    await ready(s);
    const canvas = canvasOf(s);
    const reachedControls = vi.fn();
    canvas.addEventListener('wheel', reachedControls);
    const framed = cameraOf(s);
    s.clock.t += 5000;
    const hold = s.fake.hold('getCurrentProjectContext');
    focusEvent(); // the check is pending

    s.env.loseContext();
    await waitFor(() => expect(s.snapshot().rendererState).toBe('context-lost'));
    canvas.dispatchEvent(wheel());
    s.env.restoreContext();
    await waitFor(() => expect(s.snapshot().rendererState).toBe('running'));
    // the restored controls are enabled again; only the guard stands between the wheel and the camera
    for (let i = 0; i < 3; i++) canvas.dispatchEvent(wheel());
    await flush(10);
    expect(reachedControls).not.toHaveBeenCalled();
    expect(sameCamera(cameraOf(s), framed)).toBe(true);

    hold.resolve();
    await flush(30);
    canvas.dispatchEvent(wheel());
    expect(reachedControls).toHaveBeenCalledTimes(1);
    expect(sameCamera(cameraOf(s), framed)).toBe(false);
  });

  it('a manual renderer recreation keeps the guard: the new canvas and controls are protected from the first stale moment', async () => {
    const s = setup();
    await ready(s);
    s.host.recreate();
    await waitFor(() => expect(s.snapshot().status).toBe('ready'));
    expect(s.env.renderers).toHaveLength(2);
    expect(s.env.liveCanvases()).toBe(1);
    const canvas = canvasOf(s);
    const reachedControls = vi.fn();
    canvas.addEventListener('wheel', reachedControls);
    const framed = cameraOf(s);

    // normal verified-session control on the new instance
    canvas.dispatchEvent(wheel());
    expect(reachedControls).toHaveBeenCalledTimes(1);
    expect(sameCamera(cameraOf(s), framed)).toBe(false);

    s.clock.t += 5000;
    const afterZoom = cameraOf(s);
    const hold = s.fake.hold('getCurrentProjectContext');
    canvas.dispatchEvent(wheel());
    canvas.dispatchEvent(wheel());
    await flush(10);
    expect(reachedControls).toHaveBeenCalledTimes(1); // nothing new got through
    expect(sameCamera(cameraOf(s), afterZoom)).toBe(true);
    hold.resolve();
    await flush(30);
    canvas.dispatchEvent(wheel());
    expect(reachedControls).toHaveBeenCalledTimes(2);
  });
});

describe('camera input: seeded sequences against an independent oracle', () => {
  /** Tiny deterministic generator (numerical recipes LCG). */
  const generator = (seed: number): (() => number) => {
    let x = seed >>> 0;
    return () => {
      x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
      return x / 2 ** 32;
    };
  };
  const ACTIONS = [
    'wheel',
    'wheel',
    'wheel',
    'wait',
    'wait',
    'focus',
    'fail',
    'hold',
    'release',
    'lose',
    'restore',
    'refresh',
    'retry',
    'select',
    'session',
    'recreate',
  ] as const;

  it('with a terrain displayed, the camera moves only within one interaction interval after a successful identity read and never after a later failed one — for 150 mixed sequences of waits, failures, pending checks, focus events, context loss, reloads, version selection, session changes and recreation', async () => {
    const violations: string[] = [];
    let wheels = 0;
    let moved = 0;
    let gated = 0;
    let guarded = 0; // wheels dispatched with a terrain displayed and no fresh verification: the class under test
    for (let seed = 1; seed <= 150; seed++) {
      const random = generator(seed);
      const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
      const s = setup();
      await ready(s);
      const pending: Deferred<void>[] = [];
      const trace: string[] = [];
      let recreations = 0;
      let otherSession = false;
      for (let step = 0; step < 16; step++) {
        const action = pick(ACTIONS);
        trace.push(action);
        if (action === 'wait') {
          const ms = pick([0, 250, 999, 1001, 1500, 6000]);
          s.clock.t += ms;
          trace.push(`+${ms}`);
        } else if (action === 'focus') {
          focusEvent();
        } else if (action === 'fail') {
          failChecks(s, 1);
        } else if (action === 'hold') {
          pending.push(s.fake.hold('getCurrentProjectContext'));
        } else if (action === 'release') {
          pending.shift()?.resolve();
        } else if (action === 'lose') {
          s.env.loseContext();
        } else if (action === 'restore') {
          s.env.restoreContext();
        } else if (action === 'refresh') {
          s.host.refresh();
        } else if (action === 'retry') {
          s.host.retry();
        } else if (action === 'select') {
          s.host.selectVersion(pick(['v1', null] as const));
        } else if (action === 'session') {
          otherSession = !otherSession;
          s.fake.setContext({ projectId: 'p1', sessionId: otherSession ? 's-other' : 's1' });
        } else if (action === 'recreate') {
          if (recreations < 3) {
            recreations++;
            s.host.recreate();
          }
        } else {
          const canvas = s.element.querySelector('canvas');
          if (canvas) {
            const before = cameraOf(s);
            const displayed = s.snapshot().hasTerrain;
            if (s.snapshot().status === 'gate') gated++;
            const last = s.reads.at(-1);
            const fresh = last?.ok === true && s.clock.t - last.at < INTERACTION_MIN_INTERVAL_MS;
            if (displayed && !fresh) guarded++;
            canvas.dispatchEvent(wheel(pick([-500, -100, 100, 500])));
            wheels++;
            if (!sameCamera(cameraOf(s), before)) {
              moved++;
              if (displayed && !fresh)
                violations.push(
                  `seed ${seed}: camera moved while not verified [${trace.join(' ')}]`,
                );
            }
          }
        }
        await flush(25);
      }
      s.host.dispose();
    }
    expect(violations).toEqual([]);
    // the sweep is not vacuous: it applied some wheels, held back others and reached the gate
    expect(wheels).toBeGreaterThan(400);
    expect(moved).toBeGreaterThan(20);
    expect(moved).toBeLessThan(wheels);
    expect(gated).toBeGreaterThan(0);
    expect(guarded).toBeGreaterThan(50); // measured: 81 of the wheels are in this class
  }, 60_000);
});
