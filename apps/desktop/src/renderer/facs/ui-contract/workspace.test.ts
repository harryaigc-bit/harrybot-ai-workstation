import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolve } from 'node:path';
import Database from 'better-sqlite3';
import { Vector3 } from 'three';
import { getMigrationsForScope, MigrationRunner, DATABASE_SCOPES } from '@hairuibo/database';
import { ExpressionAuthoringService, ExpressionService } from '@hairuibo/database-entry-core';
import { readProductionHead } from '../../../main/ipc/production-head';
import { loadPreviewModel } from '../model-loader';
import type { LoadedPreviewModel } from '../model-loader';
import { HeadPreviewController } from '../head-preview-controller';
import { FacsWorkspaceController } from './workspace';
import type { FacsLibraryApi } from './workspace';
import type { FacsWorkspaceSnapshot } from './types';

const tension = (w: number) => w * w * (3 - 2 * w);

let db: Database.Database;
let service: ExpressionAuthoringService;
let head: HeadPreviewController;
let ui: FacsWorkspaceController;
let api: FacsLibraryApi;
let model: LoadedPreviewModel;
beforeAll(async () => {
  vi.stubGlobal('self', globalThis);
  vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close() {} }));
  db = new Database(':memory:');
  expect(
    new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.GLOBAL)).errors,
  ).toEqual([]);
  service = new ExpressionAuthoringService(db);
  const store = new ExpressionService(db);
  api = {
    load: async (id) => ({ ok: true, data: service.load(id) }),
    save: async (id, content) => ({ ok: true, data: service.save(id, content) }),
    listRows: async () => store.list(),
    deleteRow: async (id) => store.delete(id),
    listBuiltIns: async () => ({ ok: true, data: [] }),
    getBuiltIn: vi.fn(),
    knowledgeStatus: vi.fn(),
    search: vi.fn(),
    getAnatomy: vi.fn(),
  };
  const container = {
    clientWidth: 600,
    clientHeight: 500,
    appendChild: vi.fn(),
    removeChild: vi.fn(),
    contains: () => true,
  };
  head = new HeadPreviewController(container, () => undefined, {
    createRenderer: () => ({
      domElement: {} as HTMLElement,
      setPixelRatio: vi.fn(),
      setSize: vi.fn(),
      render: vi.fn(),
      dispose: vi.fn(),
    }),
    createControls: () => ({
      target: new Vector3(),
      minDistance: 0,
      maxDistance: 10,
      update: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispose: vi.fn(),
    }),
    readModel: () => readProductionHead(resolve('resources/facs-head')),
    parseModel: async (content) => {
      model = await loadPreviewModel(content);
      return model;
    },
    requestFrame: () => 1,
    cancelFrame: vi.fn(),
  });
  ui = new FacsWorkspaceController(head, api);
  await ui.loadFacsWorkspace();
});
beforeEach(() => {
  // These assertions verify canonical persistence and precise authoring values.
  // Natural response has its own actual-mesh tests in facs-runtime-controller.
  head.facs.setSimulationOptions({ secondaryCoupling: false, symmetryLocked: true });
  ui.dispose();
  ui = new FacsWorkspaceController(head, api);
  ui.createExpressionDraft();
});
afterAll(() => {
  head.dispose();
  db.close();
  vi.unstubAllGlobals();
});

describe('M14 Expression Library contract with real CF01 GLB and migrated SQLite', () => {
  it('exposes 31 canonical and 27 supplemental cards with business capabilities and no rendering internals', () => {
    const cards = ui.getCanonicalAUs();
    expect(cards).toHaveLength(58);
    expect(cards.map((c) => c.canonicalReadOnly)).toEqual(Array(58).fill(true));
    expect(cards.some((c) => c.auId === 'AU19')).toBe(true);
    expect(cards.some((c) => c.auId === 'AU66')).toBe(true);
    expect(cards.every((c) => c.runtimeAvailable)).toBe(true);
    expect(cards.find((c) => c.auId === 'AU46')?.allowedLateralities).toEqual(['LEFT', 'RIGHT']);
    expect(cards.every((c) => !c.auId.startsWith('CORR_'))).toBe(true);
    const serialized = JSON.stringify(ui.getPreviewState());
    expect(serialized).not.toMatch(
      /morphIndex|shapeKeyName|morphTarget|geometry|material|Scene|Mesh/,
    );
    expect(JSON.parse(serialized)).toEqual(ui.getPreviewState());
    expect(JSON.stringify(ui)).toBe('{}');
  });
  it('precise AU and independent side actions drive the existing runtime; Reset synchronizes both', () => {
    expect(ui.setAU('AU12', 0.123456)).toBe(true);
    expect(head.facs.getMorphState()['AU12_B']).toBe(tension(0.123456));
    expect(ui.setAUSide('AU12', 0.25, 0.8)).toBe(true);
    expect(head.facs.getMorphState()['AU12_L']).toBe(tension(0.25));
    expect(head.facs.getMorphState()['AU12_R']).toBe(tension(0.8));
    expect(ui.getActiveAUs()[0]).toMatchObject({
      auId: 'AU12',
      leftValue: 0.25,
      rightValue: 0.8,
      dirty: true,
    });
    ui.setAU('AU43', 0.75);
    ui.setAU('AU1', 0.6);
    expect(head.facs.getMorphState()['CORR_EyeClose_L_AU1_B']).toBeCloseTo(
      tension(0.75) * tension(0.6),
    );
    ui.resetAU('AU12');
    expect(ui.getActiveAUs().some((a) => a.auId === 'AU12')).toBe(false);
    ui.resetAll();
    expect(ui.getActiveAUs()).toEqual([]);
    expect(Object.values(head.facs.getMorphState()).every((x) => x === 0)).toBe(true);
    expect(ui.getPreviewState().resetState).toBe('NEUTRAL');
  });
  it('STATIC saves exact sides, professional fields, tags and media then restores preview', async () => {
    ui.setAUSide('AU12', 0.25, 0.8);
    const snapshot = ui.getWorkspaceState();
    ui.updateExpressionDraft({
      ...snapshot.workspace.draft,
      name: 'Static contract',
      description: 'full detail',
      facialRegion: 'MOUTH',
      emotionContext: 'joy',
      narrativeContext: 'greeting',
      actingNotes: 'restrained',
      promptDescription: 'close up',
      tags: [{ tag: 'example', namespace: 'default' }],
      references: [
        { assetId: 'img-id', role: 'FACE_REFERENCE', notes: null },
        { assetId: 'video-id', role: 'PERFORMANCE_VIDEO', notes: null },
      ],
    });
    const saved = await ui.saveExpression();
    expect(saved).not.toBeNull();
    if (!saved) throw new Error('save failed');
    ui.resetAll();
    expect(await ui.loadExpression(saved.id)).toBe(true);
    expect(head.facs.getMorphState()['AU12_L']).toBe(tension(0.25));
    expect(head.facs.getMorphState()['AU12_R']).toBe(tension(0.8));
    const detail = await ui.getExpressionDetail(saved.id);
    expect(detail.draft).toMatchObject({
      name: 'Static contract',
      facialRegion: 'MOUTH',
      actingNotes: 'restrained',
      references: [{ assetId: 'img-id' }, { assetId: 'video-id' }],
      tags: [{ tag: 'example' }],
    });
    expect(
      (await ui.getExpressionList()).some((item) => item.id === saved.id && item.source === 'USER'),
    ).toBe(true);
  });
  it('Reset All clears AU and performance poses while preserving expression metadata and phase timing', () => {
    ui.createExpressionDraft('DYNAMIC');
    const draft = ui.getWorkspaceState().workspace.draft;
    const eyePivot = model.scene.getObjectByName('FACS_EyePivot_L');
    if (!eyePivot) throw new Error('Missing shipped gaze pivot');
    const rest = eyePivot.quaternion.clone();
    expect(
      ui.updateExpressionDraft({
        ...draft,
        name: 'Reset preserves expression',
        description: 'Keep description',
        actingNotes: 'Keep acting notes',
        tags: [{ tag: 'keep', namespace: 'default' }],
        phases: draft.phases.map((phase) => ({
          ...phase,
          duration: 0.75,
          performanceNote: 'Keep phase note',
        })),
        performance: {
          ...draft.performance,
          lipsState: 'PRESSED',
          lipsIntensity: 0.8,
          lipsNotes: 'press',
          jawState: 'DROPPED',
          jawIntensity: 0.6,
          jawNotes: 'drop',
          gazeDirection: 'LEFT',
          gazeIntensity: 1,
          gazeNotes: 'left',
          blinkMode: 'INCREASED',
          blinkRate: 20,
          blinkNotes: 'frequent',
        },
      }),
    ).toBe(true);
    expect(head.facs.getMorphState()['AU24_B']).toBe(tension(0.8));
    expect(head.facs.getMorphState()['AU26_B']).toBe(tension(0.6));
    expect(eyePivot.quaternion.angleTo(rest)).toBeGreaterThan(0.4);
    ui.selectPhase('PEAK');
    ui.setAU('AU1', 0.7);
    expect(ui.resetAll()).toBe(true);
    const reset = ui.getWorkspaceState().workspace.draft;
    expect(Object.values(reset.performance).every((value) => value === null)).toBe(true);
    expect(reset).toMatchObject({
      name: 'Reset preserves expression',
      description: 'Keep description',
      actingNotes: 'Keep acting notes',
      tags: [{ tag: 'keep', namespace: 'default' }],
      aus: [],
    });
    expect(reset.phases).toHaveLength(4);
    for (const phase of reset.phases)
      expect(phase).toMatchObject({ duration: 0.75, performanceNote: 'Keep phase note', aus: [] });
    expect(Object.values(head.facs.getMorphState()).every((value) => value === 0)).toBe(true);
    expect(eyePivot.quaternion.angleTo(rest)).toBeLessThan(1e-7);
    expect(ui.getPreviewState().resetState).toBe('NEUTRAL');
  });
  it('DYNAMIC four stages preserve durationSeconds and AU state independently', async () => {
    ui.createExpressionDraft('DYNAMIC');
    ui.updateExpressionDraft({
      ...ui.getWorkspaceState().workspace.draft,
      name: 'Dynamic contract',
    });
    for (const [index, phase] of ui.getCapabilities().phases.entries()) {
      ui.selectPhase(phase);
      ui.setAUSide('AU12', 0.25, index / 4);
      ui.setPhaseDuration(phase, 0.125 + index);
    }
    const saved = await ui.saveExpression();
    if (!saved) throw new Error('save failed');
    const detail = await ui.getExpressionDetail(saved.id);
    expect(detail.phases.map((p) => p.durationSeconds)).toEqual([0.125, 1.125, 2.125, 3.125]);
    expect(detail.phases.map((p) => p.phase)).toEqual(['ONSET', 'PEAK', 'HOLD', 'RECOVERY']);
    await ui.loadExpression(saved.id);
    ui.selectPhase('PEAK');
    expect(head.facs.getMorphState()['AU12_L']).toBe(tension(0.25));
    expect(head.facs.getMorphState()['AU12_R']).toBe(tension(0.25));
    expect(head.facs.getMorphState()['AU12_B']).toBe(tension(0));
  });
  it('system rows are read-only, user copy is editable and deletion never touches the system', async () => {
    ui.updateExpressionDraft({
      ...ui.getWorkspaceState().workspace.draft,
      name: 'System reference',
    });
    const original = await ui.saveExpression();
    if (!original) throw new Error('save failed');
    db.prepare('UPDATE t_expression SET is_built_in=1 WHERE id=?').run(original.id);
    await ui.loadExpression(original.id);
    expect(ui.setAU('AU1', 0.5)).toBe(false);
    expect(await ui.saveExpression()).toBeNull();
    expect(await ui.deleteUserExpression(original.id)).toBe(false);
    expect(ui.duplicateSystemExpressionToUser()).toBe(true);
    expect(ui.setAU('AU1', 0.5)).toBe(true);
    const copy = await ui.saveExpression();
    if (!copy) throw new Error('copy failed');
    expect(copy.id).not.toBe(original.id);
    expect(copy.isBuiltIn).toBe(false);
    expect(service.load(original.id).content.name).toBe('System reference');
    expect(await ui.deleteUserExpression(copy.id)).toBe(true);
  });
  it('workspace is JSON-restorable with unsaved draft, selection, phase, camera and dirty state', async () => {
    ui.createExpressionDraft('DYNAMIC');
    ui.selectPhase('HOLD');
    ui.selectAU('AU12');
    ui.setAUSide('AU12', 0.25, 0.8);
    ui.setPhaseDuration('HOLD', 0.375);
    const saved = JSON.parse(JSON.stringify(ui.getWorkspaceState())) as FacsWorkspaceSnapshot;
    ui.createExpressionDraft();
    expect(await ui.restoreWorkspaceState(saved)).toBe(true);
    expect(ui.getWorkspaceState()).toEqual(saved);
    expect(head.facs.getMorphState()['AU12_R']).toBe(tension(0.8));
  });
  it.each([NaN, -0.01, 1.01])(
    'invalid intensity %s is diagnosed and leaves draft/morph state intact',
    (value) => {
      ui.setAU('AU12', 0.4);
      const before = head.facs.getMorphState();
      expect(ui.setAUSide('AU12', 0.3, value)).toBe(false);
      expect(head.facs.getMorphState()).toEqual(before);
      expect(ui.getPreviewState().error?.code).toBe('FACS_INVALID_VALUE');
    },
  );
  it('rejects unknown AU, unsupported bilateral wink and invalid snapshot', async () => {
    expect(ui.setAU('AU999', 0.5)).toBe(false);
    expect(ui.getPreviewState().error?.code).toBe('FACS_UNKNOWN_AU');
    expect(ui.setAU('AU46', 0.5)).toBe(false);
    const state = ui.getWorkspaceState();
    expect(await ui.restoreWorkspaceState({ ...state, version: 2 } as never)).toBe(false);
  });
  it('muted phase overrides retain the base AU in both preview and ViewModel', () => {
    ui.createExpressionDraft('DYNAMIC');
    ui.setAU('AU12', 0.6);
    const draft = ui.getWorkspaceState().workspace.draft;
    const base = draft.aus[0];
    if (!base) throw new Error('Missing base');
    ui.updateExpressionDraft({
      ...draft,
      phases: draft.phases.map((p) =>
        p.phaseType === 'HOLD' ? { ...p, aus: [{ ...base, enabled: false }] } : p,
      ),
    });
    ui.selectPhase('HOLD');
    expect(head.facs.getMorphState()['AU12_B']).toBe(tension(0.6));
    expect(ui.getActiveAUs()[0]?.currentValue).toBe(0.6);
    ui.setAU('AU12', 0.4);
    expect(head.facs.getMorphState()['AU12_B']).toBe(tension(0.4));
    expect(ui.getActiveAUs()[0]?.currentValue).toBe(0.4);
  });
  it('a late failed load cannot replace or attach errors to a newer draft', async () => {
    let rejectLoad: (error: Error) => void = () => undefined;
    const delayed = new FacsWorkspaceController(head, {
      ...api,
      load: () =>
        new Promise((_resolve, reject) => {
          rejectLoad = reject;
        }),
    });
    const pending = delayed.loadExpression('old-id');
    delayed.createExpressionDraft();
    delayed.setAU('AU12', 0.7);
    rejectLoad(new Error('old request failed'));
    expect(await pending).toBe(false);
    expect(delayed.getPreviewState().error).toBeNull();
    expect(delayed.getActiveAUs()[0]?.currentValue).toBe(0.7);
    expect(delayed.getPreviewState().loading).toBe(false);
    delayed.dispose();
  });
  it('a save finishing after a new draft does not replace its state', async () => {
    let release: () => void = () => undefined;
    const barrier = new Promise<void>((resolve) => {
      release = resolve;
    });
    const delayed = new FacsWorkspaceController(head, {
      ...api,
      save: async (id, content) => {
        await barrier;
        return api.save(id, content);
      },
    });
    delayed.updateExpressionDraft({
      ...delayed.getWorkspaceState().workspace.draft,
      name: 'Old saving draft',
    });
    const pending = delayed.saveExpression();
    delayed.createExpressionDraft();
    delayed.setAU('AU12', 0.7);
    release();
    expect(await pending).not.toBeNull();
    expect(delayed.getWorkspaceState().workspace.origin).toEqual({ kind: 'new' });
    expect(delayed.getActiveAUs()[0]?.currentValue).toBe(0.7);
    delayed.dispose();
  });
  it('rejects invalid camera restore atomically and validates unselected phase AUs', async () => {
    ui.setAU('AU12', 0.6);
    const snapshot = ui.getWorkspaceState();
    expect(
      await ui.restoreWorkspaceState({
        ...snapshot,
        cameraState: { position: [0, 0, 0], target: [0, 0, 0] },
      }),
    ).toBe(false);
    expect(head.facs.getMorphState()['AU12_B']).toBe(tension(0.6));
    ui.createExpressionDraft('DYNAMIC');
    const draft = ui.getWorkspaceState().workspace.draft;
    const base = snapshot.workspace.draft.aus[0];
    if (!base) throw new Error('Missing base');
    expect(
      ui.updateExpressionDraft({
        ...draft,
        phases: draft.phases.map((p) =>
          p.phaseType === 'HOLD' ? { ...p, aus: [{ ...base, auNumber: 'AU999' }] } : p,
        ),
      }),
    ).toBe(false);
    expect(ui.getPreviewState().error?.code).toBe('FACS_UNKNOWN_AU');
  });
});
