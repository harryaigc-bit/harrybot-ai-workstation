/**
 * AuthoringController — every edit lands in the Draft; the database is only reached by save().
 */

import { describe, expect, it, vi } from 'vitest';
import { AuthoringController } from './authoring-controller';
import { toSaveContent } from './draft-model';
import type { ExpressionDraft } from './draft-model';
import type { DraftStatus } from './draft-state';
import {
  createActiveAuCommands,
  createDynamicPhaseCommands,
  createExpressionInfoCommands,
  createToolbarCommands,
  selectFacsAuthoringUiState,
} from '../ui-contract/authoring-view-models';
import { draftContent, draftRecord, fakeAuthoringApi, SEED } from '../ui-contract/test-fixtures';

async function openNew(): Promise<
  ReturnType<typeof fakeAuthoringApi> & { controller: AuthoringController }
> {
  const fake = fakeAuthoringApi();
  const controller = new AuthoringController(fake.api);
  controller.loadTarget({ kind: 'new' });
  return { ...fake, controller };
}

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

const draftOf = (controller: AuthoringController): ExpressionDraft =>
  controller.getSnapshot().workspace.draft;
const statusOf = (controller: AuthoringController): DraftStatus =>
  controller.getSnapshot().workspace.status;

describe('Active AU → Draft (never the database)', () => {
  it('add / select / intensity / laterality / remove all go through the draft', async () => {
    const { controller, saves } = await openNew();
    const commands = createActiveAuCommands(controller);

    expect(controller.addAu('AU12')).toBeNull();
    expect(controller.addAu('AU1')).toBeNull();
    expect(draftOf(controller).aus.map((au) => au.auNumber)).toEqual(['AU1', 'AU12']);
    expect(controller.getSnapshot().ui.selectedAuCode).toBe('AU1'); // last added is selected
    expect(statusOf(controller)).toBe('DIRTY');

    commands.onSelect('AU12');
    expect(controller.getSnapshot().ui.selectedAuCode).toBe('AU12');

    // The UI speaks whole percent; the draft keeps the 0–1 domain value.
    commands.onIntensityChange('AU12', 65);
    expect(draftOf(controller).aus.find((au) => au.auNumber === 'AU12')?.intensity).toBe(0.65);
    commands.onIntensityChange('AU12', 250); // clamped
    expect(draftOf(controller).aus.find((au) => au.auNumber === 'AU12')?.intensity).toBe(1);

    commands.onLateralityChange('AU12', 'left');
    expect(draftOf(controller).aus.find((au) => au.auNumber === 'AU12')?.laterality).toBe('left');
    commands.onLateralityChange('AU12', null);
    expect(draftOf(controller).aus.find((au) => au.auNumber === 'AU12')?.laterality).toBeNull();

    commands.onToggleEnabled('AU1', false);
    expect(toSaveContent(draftOf(controller)).aus.map((au) => au.auNumber)).toEqual(['AU12']);

    commands.onRemove('AU12');
    expect(draftOf(controller).aus.map((au) => au.auNumber)).toEqual(['AU1']);
    expect(controller.getSnapshot().ui.selectedAuCode).toBeNull();

    expect(saves).toHaveLength(0); // nothing was written
  });

  it('refuses a duplicate or a malformed AU code and leaves the draft unchanged', async () => {
    const { controller } = await openNew();
    controller.addAu('AU4');
    const before = draftOf(controller);
    expect(controller.addAu('AU4')).toBe('AU_DUPLICATE');
    expect(controller.addAu('AU04')).toBe('AU_CODE_INVALID');
    expect(controller.addAu('smile')).toBe('AU_CODE_INVALID');
    expect(draftOf(controller)).toBe(before);
  });

  it('a new AU starts at the editable default 0.5; a stored value is kept as stored', async () => {
    const { controller, store } = await openNew();
    controller.addAu('AU12');
    expect(draftOf(controller).aus[0]?.intensity).toBe(0.5);
    store.set('u1', draftRecord('u1', draftContent()));
    controller.loadTarget({ kind: 'user', id: 'u1' });
    await settle();
    expect(draftOf(controller).aus.find((au) => au.auNumber === 'AU1')?.intensity).toBe(0.4);
  });

  it('the domain stores one intensity + one laterality per AU: no side intensities exist in the draft', async () => {
    const { controller } = await openNew();
    controller.addAu('AU12');
    expect(Object.keys(draftOf(controller).aus[0] ?? {}).sort()).toEqual([
      'auNumber',
      'enabled',
      'intensity',
      'laterality',
      'notes',
      'weight',
    ]);
  });
});

describe('Dynamic phases → Draft', () => {
  it('select / duration (seconds) / note / phase AU edits land in the draft, canonical order kept', async () => {
    const { controller } = await openNew();
    const phases = createDynamicPhaseCommands(controller);
    controller.setMode('DYNAMIC');
    controller.addAu('AU12');

    phases.onAddPhase('PEAK');
    phases.onAddPhase('ONSET');
    expect(draftOf(controller).phases.map((phase) => phase.phaseType)).toEqual(['ONSET', 'PEAK']);

    phases.onSelectPhase('PEAK');
    expect(controller.getSnapshot().ui.activePhase).toBe('PEAK');

    phases.onDurationChange('PEAK', 0.5);
    phases.onPhaseNoteChange('PEAK', 'hold the look');
    expect(draftOf(controller).phases.find((p) => p.phaseType === 'PEAK')).toMatchObject({
      duration: 0.5,
      performanceNote: 'hold the look',
    });
    phases.onPhaseNoteChange('PEAK', '');
    expect(
      draftOf(controller).phases.find((p) => p.phaseType === 'PEAK')?.performanceNote,
    ).toBeNull();

    // First edit of a phase AU creates the override from the base AU, then applies the change.
    phases.onPhaseAUChange('ONSET', 'AU12', { intensityPercent: 30 });
    const onset = draftOf(controller).phases.find((p) => p.phaseType === 'ONSET');
    expect(onset?.aus).toHaveLength(1);
    expect(onset?.aus[0]).toMatchObject({ auNumber: 'AU12', intensity: 0.3 });
    // The base AU is untouched (phase inheritance / resolution is preserved).
    expect(draftOf(controller).aus[0]?.intensity).toBe(0.5);

    phases.onPhaseAUChange('ONSET', 'AU12', { laterality: 'right' });
    expect(
      draftOf(controller).phases.find((p) => p.phaseType === 'ONSET')?.aus[0]?.laterality,
    ).toBe('right');

    phases.onRemovePhaseAU('ONSET', 'AU12');
    expect(draftOf(controller).phases.find((p) => p.phaseType === 'ONSET')?.aus).toHaveLength(0);
    phases.onRemovePhase('ONSET');
    expect(draftOf(controller).phases.map((phase) => phase.phaseType)).toEqual(['PEAK']);
  });
});

describe('Save roundtrip and reload', () => {
  it('Draft → validate → typed DTO → api.save; reload reproduces the saved draft', async () => {
    const { controller, saves, api, store } = await openNew();
    const info = createExpressionInfoCommands(controller);
    info.onFieldChange({ name: 'Round trip', description: 'd', category: 'c' });
    info.onModeChange('DYNAMIC');
    info.onActingNotesChange('look away');
    info.onPerformanceChange({ gazeDirection: 'LEFT', gazeIntensity: 0.4 });
    controller.addAu('AU1');
    controller.addAu('AU12');
    controller.setAuIntensity('AU12', 0.9);
    controller.setAuLaterality('AU12', 'bilateral');
    controller.addPhase('ONSET');
    controller.updatePhase('ONSET', { duration: 0.25 });
    controller.addPhaseAu('ONSET', 'AU12');
    controller.updatePhaseAu('ONSET', 'AU12', { intensity: 0.2 });

    const onSaved = vi.fn();
    const toolbar = createToolbarCommands(controller, { onBack: vi.fn(), onSaved });
    toolbar.onSave();
    await settle();

    expect(saves).toHaveLength(1);
    expect(saves[0]?.id).toBeNull(); // create
    expect(statusOf(controller)).toBe('SAVED');
    const savedId = [...store.keys()][0] ?? '';
    expect(onSaved).toHaveBeenCalledWith(savedId);
    const savedDraft = draftOf(controller);

    // Re-open from the store through the same api: the draft is reproduced.
    const reopened = new AuthoringController(api);
    reopened.loadTarget({ kind: 'user', id: savedId });
    await settle();
    expect(reopened.getSnapshot().workspace.status).toBe('LOADED');
    expect(draftOf(reopened)).toEqual(savedDraft);
    expect(draftOf(reopened).phases[0]).toMatchObject({ phaseType: 'ONSET', duration: 0.25 });

    // A further edit + save is an UPDATE of the same record.
    reopened.patchFields({ name: 'Round trip v2' });
    expect(reopened.getSnapshot().workspace.status).toBe('DIRTY');
    await reopened.save();
    expect(saves[1]?.id).toBe(savedId);
    expect(store.get(savedId)?.content.name).toBe('Round trip v2');
  });

  it('an invalid draft is stopped before the api (typed DTO validation)', async () => {
    const { controller, saves } = await openNew();
    expect(await controller.save()).toBeNull(); // no name
    expect(saves).toHaveLength(0);
    expect(controller.getSnapshot().workspace.status).toBe('ERROR');
    expect(controller.getSnapshot().workspace.failure?.issues[0]?.code).toBe('NAME_REQUIRED');
    controller.patchFields({ name: 'ok' });
    expect(statusOf(controller)).toBe('DIRTY');
  });

  it('lifecycle: NEW → DIRTY → SAVING → SAVED, and a failed save → ERROR', async () => {
    const fake = fakeAuthoringApi();
    const controller = new AuthoringController({
      ...fake.api,
      save: () => Promise.reject(new Error('disk')),
    });
    const seen: string[] = [];
    controller.subscribe(() => {
      const status = statusOf(controller);
      if (seen[seen.length - 1] !== status) seen.push(status);
    });
    controller.loadTarget({ kind: 'new' });
    controller.patchFields({ name: 'x' });
    await controller.save();
    expect(seen).toEqual(['NEW', 'DIRTY', 'SAVING', 'ERROR']);
    expect(controller.getSnapshot().workspace.failure?.message).toBe('无法保存这个表情。');
  });

  it('reset returns to the last loaded state', async () => {
    const { controller, store } = await openNew();
    store.set('u1', draftRecord('u1', draftContent()));
    controller.loadTarget({ kind: 'user', id: 'u1' });
    await settle();
    controller.addAu('AU4');
    expect(statusOf(controller)).toBe('DIRTY');
    controller.reset();
    expect(statusOf(controller)).toBe('LOADED');
    expect(draftOf(controller).aus.map((au) => au.auNumber)).toEqual(['AU1', 'AU12']);
  });
});

describe('Built-in expressions stay read-only', () => {
  it('a built-in row in the user store ignores edits and refuses to save', async () => {
    const { controller, store, saves } = await openNew();
    store.set('b1', draftRecord('b1', draftContent(), true));
    controller.loadTarget({ kind: 'user', id: 'b1' });
    await settle();
    const before = draftOf(controller);
    expect(controller.isReadOnly).toBe(true);
    controller.addAu('AU4');
    controller.setAuIntensity('AU12', 0.1);
    controller.patchFields({ name: 'hacked' });
    controller.addPhase('HOLD');
    expect(draftOf(controller)).toBe(before);
    expect(await controller.save()).toBeNull();
    expect(saves).toHaveLength(0);
  });

  it('a seed is a read-only reference; "create user copy" yields a NEW editable draft that creates', async () => {
    const { controller, saves } = await openNew();
    controller.loadTarget({ kind: 'builtin', id: SEED.id });
    await settle();
    expect(controller.getSnapshot().workspace.origin.kind).toBe('builtin-seed');
    expect(controller.isReadOnly).toBe(true);
    controller.patchFields({ name: 'nope' });
    expect(draftOf(controller).name).toBe('强颜欢笑');
    expect(await controller.save()).toBeNull();

    controller.createUserCopy();
    expect(controller.getSnapshot().workspace.origin.kind).toBe('new');
    expect(controller.isReadOnly).toBe(false);
    expect(draftOf(controller).name).toBe('强颜欢笑 (copy)');
    expect(draftOf(controller).aus.map((au) => au.auNumber)).toEqual(['AU4', 'AU12']);
    await controller.save();
    expect(saves).toHaveLength(1);
    expect(saves[0]?.id).toBeNull();
    expect(JSON.parse(saves[0]?.content.metadata ?? '{}')).toMatchObject({
      derivedFromBuiltinId: 'EXP-C01',
    });
  });
});

describe('UI-only state is not part of the draft', () => {
  it('tab, selection, active phase and preview status never dirty the draft', async () => {
    const { controller } = await openNew();
    controller.setRightPanelTab('expression-info');
    controller.selectPhase('HOLD');
    controller.selectAu('AU12');
    controller.setPreviewStatus('ready');
    expect(statusOf(controller)).toBe('NEW');
    expect(draftOf(controller)).toEqual(
      new AuthoringController(fakeAuthoringApi().api).getSnapshot().workspace.draft,
    );
  });

  it('exposes the consolidated authoring UI state', async () => {
    const { controller, store } = await openNew();
    store.set('u1', draftRecord('u1', draftContent()));
    controller.loadTarget({ kind: 'user', id: 'u1' });
    await settle();
    controller.selectAu('AU12');
    controller.selectPhase('PEAK');
    controller.setRightPanelTab('expression-info');
    controller.setPreviewStatus('loading');
    expect(selectFacsAuthoringUiState(controller.getSnapshot())).toEqual({
      selectedExpressionId: 'u1',
      selectedAUCode: 'AU12',
      activeAUCodes: ['AU1', 'AU12'],
      activePhase: 'PEAK',
      activeRightPanelTab: 'expression-info',
      draftStatus: 'LOADED',
      previewStatus: 'loading',
    });
    controller.loadTarget({ kind: 'new' });
    expect(selectFacsAuthoringUiState(controller.getSnapshot()).selectedExpressionId).toBeNull();
    expect(selectFacsAuthoringUiState(controller.getSnapshot()).selectedAUCode).toBeNull();
  });
});

describe('loading', () => {
  it('a stale load never overwrites a newer target', async () => {
    const fake = fakeAuthoringApi();
    fake.store.set('slow', draftRecord('slow', draftContent({ name: 'Slow' })));
    fake.store.set('fast', draftRecord('fast', draftContent({ name: 'Fast' })));
    let releaseSlow: () => void = () => undefined;
    const controller = new AuthoringController({
      ...fake.api,
      load: (id) =>
        id === 'slow'
          ? new Promise((resolve) => {
              releaseSlow = () => {
                resolve({ ok: true, data: fake.store.get('slow') } as never);
              };
            })
          : fake.api.load(id),
    });
    controller.loadTarget({ kind: 'user', id: 'slow' });
    controller.loadTarget({ kind: 'user', id: 'fast' });
    await settle();
    releaseSlow();
    await settle();
    expect(draftOf(controller).name).toBe('Fast');
  });

  it('cancelLoad drops an in-flight result; a missing expression becomes a load error', async () => {
    const fake = fakeAuthoringApi();
    const controller = new AuthoringController(fake.api);
    controller.loadTarget({ kind: 'user', id: 'missing' });
    await settle();
    expect(controller.getSnapshot().load).toEqual({
      status: 'error',
      message: '找不到这个表情，它可能已被删除。',
    });

    fake.store.set('u1', draftRecord('u1', draftContent()));
    controller.loadTarget({ kind: 'user', id: 'u1' });
    controller.cancelLoad();
    await settle();
    expect(controller.getSnapshot().load.status).toBe('loading');
  });
});
