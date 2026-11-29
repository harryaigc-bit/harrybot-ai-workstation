import { describe, it, expect, vi } from 'vitest';
import { generateOfflineScene, GENERATION_ELEMENTS } from '@hairuibo/world-map-core';
import type { GenerateSceneRequest, ScenePlan } from '@hairuibo/shared-types';
import { createFixture } from './fixtures';
import { SceneGenerationController, type ScenePlanExecutor } from './scene-generation-controller';
import { SceneEditor } from './scene-editor';
const setup = () => {
  const session = createFixture('flat'),
    changed = vi.fn(),
    request: GenerateSceneRequest = {
      schemaVersion: '2.5.0',
      requestId: crypto.randomUUID(),
      prompt:
        'A fictional mountain village with river lake roads floors rooms trees furniture and obstacles',
      scope: session.state().token,
      targetRegion: { ...session.terrain.describe().bounds },
      unit: 'METER',
      allowedElements: [...GENERATION_ELEMENTS],
      mode: 'ADD',
      replaceConfirmed: false,
      seed: 'offline-test',
      budgets: {
        maxObjects: 128,
        maxLayers: 16,
        maxTerrainSamples: 16384,
        maxPlanBytes: 64 * 1024 * 1024,
      },
    };
  const execute: ScenePlanExecutor = async (s, r) => {
    const result = generateOfflineScene(s, r, r.scope);
    if (!result.ok) throw new Error(result.error.message);
    return result.value;
  };
  return { session, changed, request, execute };
};
describe('atomic asynchronous scene generation session boundary', () => {
  it('previews without changes then accepts once, retains provenance, restores exact undo/redo and permits independent edits/model replacement', async () => {
    const { session, changed, request, execute } = setup(),
      before = session.snapshot(),
      undo = session.state().undoDepth,
      c = new SceneGenerationController(session, execute, changed);
    expect(await c.generate(request)).toBe(true);
    expect(c.status).toBe('PREVIEW');
    expect(session.snapshot()).toEqual(before);
    const preview = c.preview();
    expect(preview?.generatedObjectIds.length).toBeGreaterThan(15);
    expect(c.accept().ok).toBe(true);
    expect(session.state().undoDepth).toBe(undo + 1);
    expect(session.state().dirty).toBe(true);
    expect(changed).toHaveBeenCalledOnce();
    const accepted = session.snapshot();
    expect(accepted.scene?.generation?.[0]?.provider).toBe('OFFLINE_DETERMINISTIC');
    expect(session.undo(session.state().token).ok).toBe(true);
    expect(session.snapshot()).toEqual(before);
    expect(session.redo(session.state().token).ok).toBe(true);
    expect(session.snapshot()).toEqual(accepted);
    const editor = new SceneEditor(session, changed),
      building = accepted.scene?.objects.find((o) => o.kind === 'BUILDING');
    if (!building) throw new Error('building');
    expect(
      editor.replaceModel(building.id, {
        versionId: crypto.randomUUID(),
        format: 'OBJ',
        bytes: new TextEncoder().encode('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n'),
      }).ok,
    ).toBe(true);
    const after = session.snapshot().scene?.objects.find((o) => o.id === building.id);
    expect(after?.parentId).toBe(building.parentId);
    expect(after?.transform).toEqual(building.transform);
    expect(session.snapshot().scene?.objects.filter((o) => o.parentId === building.id)).toEqual(
      accepted.scene?.objects.filter((o) => o.parentId === building.id),
    );
  });
  it('reject/cancel/live failure never modify the authoritative draft', async () => {
    const { session, changed, request, execute } = setup(),
      before = session.snapshot(),
      c = new SceneGenerationController(session, execute, changed);
    expect(await c.generate(request)).toBe(true);
    c.reject();
    expect(c.accept().ok).toBe(false);
    expect(await c.generate(request, 'LIVE')).toBe(false);
    expect(c.error).toContain('NOT_CONFIGURED');
    expect(session.snapshot()).toEqual(before);
    expect(changed).not.toHaveBeenCalled();
  });
  it('drops out-of-order replies, late cancelled jobs and stale edits/project switches', async () => {
    const { session, changed, request, execute } = setup(),
      replies: ((v: unknown) => void)[] = [],
      executor: ScenePlanExecutor = () => new Promise((resolve) => replies.push(resolve)),
      c = new SceneGenerationController(session, executor, changed);
    const first = c.generate(request),
      second = c.generate({ ...request, requestId: crypto.randomUUID() });
    replies[0]?.(await execute(session.snapshot(), request, new AbortController().signal));
    expect(await first).toBe(false);
    c.cancel();
    replies[1]?.({});
    expect(await second).toBe(false);
    expect(c.preview()).toBeNull();
    const stale = c.generate(request);
    session.apply(session.state().token, {
      schemaVersion: '2.0.0',
      identity: session.terrain.describe().identity,
      kind: 'SET_ELEVATION',
      samples: [{ x: 0, y: 0 }],
      elevation: 4,
    });
    replies[2]?.(
      await execute(createFixture('flat').snapshot(), request, new AbortController().signal),
    );
    expect(await stale).toBe(false);
    expect(c.status).toBe('ERROR');
    const foreign = {
      ...request,
      scope: { ...session.state().token, projectId: crypto.randomUUID() },
    };
    expect(await c.generate(foreign)).toBe(false);
    expect(changed).not.toHaveBeenCalled();
  });
  it('times out a non-responsive provider and disposes pending generation without mutation', async () => {
    const { session, changed, request } = setup(),
      before = session.snapshot(),
      c = new SceneGenerationController(session, async () => new Promise(() => {}), changed, 10);
    expect(await c.generate(request)).toBe(false);
    expect(c.status).toBe('ERROR');
    const pending = c.generate(request);
    c.dispose();
    expect(await pending).toBe(false);
    expect(session.snapshot()).toEqual(before);
  });
  it('revalidates hostile provider data and a preview whose original state was edited', async () => {
    const { session, changed, request, execute } = setup(),
      plan = (await execute(
        session.snapshot(),
        request,
        new AbortController().signal,
      )) as ScenePlan;
    const hostile = new SceneGenerationController(
      session,
      async () => ({ ...plan, sql: 'DROP TABLE x' }),
      changed,
    );
    expect(await hostile.generate(request)).toBe(false);
    const c = new SceneGenerationController(session, execute, changed);
    expect(await c.generate(request)).toBe(true);
    const editor = new SceneEditor(session, changed);
    editor.initialize();
    expect(c.accept().ok).toBe(false);
  });
});
