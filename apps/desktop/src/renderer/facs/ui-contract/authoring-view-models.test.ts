/**
 * View models for the 3D workspace regions, built from the controller snapshot.
 */

import { describe, expect, it } from 'vitest';
import { AuthoringController } from '../authoring/authoring-controller';
import {
  auSummaryText,
  buildActiveAuPanelViewModel,
  buildAuthoringStatusViewModel,
  buildAuthoringToolbarViewModel,
  buildDynamicPhasePanelViewModel,
  buildExpressionInfoViewModel,
} from './authoring-view-models';
import { draftContent, draftRecord, fakeAuthoringApi, SEED } from './test-fixtures';

const CAPS = {
  supportsBuiltInCopy: true,
  supportsIndependentLateralityIntensity: false,
  supportsHeadPose: false,
  supportsAsymmetry: false,
};

async function openStored(
  content = draftContent(),
  isBuiltIn = false,
): Promise<ReturnType<typeof fakeAuthoringApi> & { controller: AuthoringController }> {
  const fake = fakeAuthoringApi();
  fake.store.set('s1', draftRecord('s1', content, isBuiltIn));
  const controller = new AuthoringController(fake.api);
  controller.loadTarget({ kind: 'user', id: 's1' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  return { ...fake, controller };
}

describe('toolbar + status', () => {
  it('maps the real draft lifecycle to the four UI states', async () => {
    const { controller } = await openStored();
    expect(buildAuthoringStatusViewModel(controller.getSnapshot())).toMatchObject({
      draftStatus: 'LOADED',
      kind: 'loaded',
      tone: 'neutral',
    });
    controller.patchFields({ name: 'changed' });
    expect(buildAuthoringStatusViewModel(controller.getSnapshot())).toMatchObject({
      kind: 'unsaved',
      tone: 'pending',
      label: '有未保存的更改',
    });
    const pending = controller.save();
    expect(buildAuthoringStatusViewModel(controller.getSnapshot())).toMatchObject({
      kind: 'saving',
      label: '保存中…',
    });
    await pending;
    expect(buildAuthoringStatusViewModel(controller.getSnapshot())).toMatchObject({
      kind: 'saved',
      tone: 'ok',
    });
    controller.patchFields({ name: '' });
    await controller.save();
    expect(buildAuthoringStatusViewModel(controller.getSnapshot())).toMatchObject({
      kind: 'failed',
      tone: 'error',
      failureMessage: '请先修正下面列出的问题，再保存。',
    });
    expect(buildAuthoringStatusViewModel(controller.getSnapshot()).issues[0]?.code).toBe(
      'NAME_REQUIRED',
    );
  });

  it('counts muted AUs (excluded from save) and exposes the dirty flag and title', async () => {
    const { controller } = await openStored();
    controller.setAuEnabled('AU1', false);
    const status = buildAuthoringStatusViewModel(controller.getSnapshot());
    expect(status.mutedAuCount).toBe(1);
    const toolbar = buildAuthoringToolbarViewModel(controller.getSnapshot(), CAPS);
    expect(toolbar).toMatchObject({
      expressionTitle: 'Stored',
      dirty: true,
      readonly: false,
      origin: 'user',
      canSave: true,
      canReset: true,
      canCreateCopy: false,
    });
  });

  it('built-in: readonly toolbar, no save / reset; the seed can be copied', async () => {
    const row = await openStored(draftContent(), true);
    expect(buildAuthoringToolbarViewModel(row.controller.getSnapshot(), CAPS)).toMatchObject({
      readonly: true,
      canSave: false,
      canReset: false,
      canCreateCopy: false,
      origin: 'builtin-row',
    });
    const fake = fakeAuthoringApi();
    const seed = new AuthoringController(fake.api);
    seed.loadTarget({ kind: 'builtin', id: SEED.id });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const vm = buildAuthoringToolbarViewModel(seed.getSnapshot(), CAPS);
    expect(vm).toMatchObject({ readonly: true, origin: 'builtin-seed', canCreateCopy: true });
    expect(
      buildAuthoringToolbarViewModel(seed.getSnapshot(), { supportsBuiltInCopy: false })
        .canCreateCopy,
    ).toBe(false);
  });

  it('an untitled draft shows a placeholder title', () => {
    const controller = new AuthoringController(fakeAuthoringApi().api);
    controller.loadTarget({ kind: 'new' });
    expect(buildAuthoringToolbarViewModel(controller.getSnapshot(), CAPS)).toMatchObject({
      expressionTitle: '未命名表情',
      origin: 'new',
      dirty: false,
    });
  });
});

describe('Active AU panel view model', () => {
  it('shows stored values: domain value + percent + laterality, selection, summary text', async () => {
    const { controller } = await openStored();
    controller.selectAu('AU12');
    const vm = buildActiveAuPanelViewModel(controller.getSnapshot(), CAPS, (code) =>
      code === 'AU12' ? 'Lip corners pull up.' : '',
    );
    expect(
      vm.items.map((item) => [
        item.code,
        item.intensity,
        item.intensityPercent,
        item.laterality,
        item.isSelected,
        item.summaryText,
      ]),
    ).toEqual([
      ['AU1', 0.4, 40, 'left', false, 'L 40%'],
      ['AU12', 0.8, 80, 'bilateral', true, 'B 80%'],
    ]);
    expect(vm.items[1]?.name).toBe('Lip corners pull up.');
    expect(vm.selectedAuCode).toBe('AU12');
    expect(vm.readOnly).toBe(false);
  });

  it('does not offer independent L/R intensity: the domain cannot store it (DOMAIN_GAP)', async () => {
    const { controller } = await openStored();
    expect(
      buildActiveAuPanelViewModel(controller.getSnapshot(), CAPS).supportsIndependentSides,
    ).toBe(false);
    expect(
      buildActiveAuPanelViewModel(controller.getSnapshot(), {
        supportsIndependentLateralityIntensity: true,
      }).supportsIndependentSides,
    ).toBe(true); // flips only when the capability itself becomes true
    const items = buildActiveAuPanelViewModel(controller.getSnapshot(), CAPS).items;
    expect(Object.keys(items[0] ?? {})).not.toContain('leftIntensity');
    expect(Object.keys(items[0] ?? {})).not.toContain('rightIntensity');
  });

  it('summary text follows the stored laterality (no L62·R47 style split values)', () => {
    expect(auSummaryText({ intensity: 0.6, laterality: null })).toBe('60%');
    expect(auSummaryText({ intensity: 0.6, laterality: 'left' })).toBe('L 60%');
    expect(auSummaryText({ intensity: 0.47, laterality: 'right' })).toBe('R 47%');
    expect(auSummaryText({ intensity: 0.6, laterality: 'bilateral' })).toBe('B 60%');
    expect(auSummaryText({ intensity: 0.6, laterality: 'unilateral' })).toBe('U 60%');
  });

  it('is read-only for built-in expressions', async () => {
    const { controller } = await openStored(draftContent(), true);
    expect(buildActiveAuPanelViewModel(controller.getSnapshot(), CAPS).readOnly).toBe(true);
  });
});

describe('Dynamic phase panel view model', () => {
  it('lists all four phases in order with seconds, notes, selection and inherited / override AUs', async () => {
    const { controller } = await openStored();
    controller.selectPhase('ONSET');
    const vm = buildDynamicPhasePanelViewModel(controller.getSnapshot());
    expect(vm.durationUnit).toBe('seconds');
    expect(vm.mode).toBe('DYNAMIC');
    expect(vm.editable).toBe(true);
    expect(vm.phases.map((p) => [p.phase, p.present, p.selected, p.durationSeconds])).toEqual([
      ['ONSET', true, true, 0.2],
      ['PEAK', true, false, 0.5],
      ['HOLD', false, false, null],
      ['RECOVERY', false, false, null],
    ]);
    expect(vm.totalDurationSeconds).toBeCloseTo(0.7, 10);
    const onset = vm.phases[0];
    expect(onset?.note).toBe('rise');
    expect(onset?.overrideCount).toBe(1);
    expect(onset?.aus).toEqual([
      { code: 'AU1', intensityPercent: 40, laterality: 'left', enabled: true, source: 'base' },
      {
        code: 'AU12',
        intensityPercent: 30,
        laterality: 'bilateral',
        enabled: true,
        source: 'override',
      },
    ]);
    // PEAK has no overrides: everything is inherited from the base composition.
    expect(vm.phases[1]?.aus.every((au) => au.source === 'base')).toBe(true);
  });

  it('never defaults a duration (no millisecond demo values): unset stays null', async () => {
    const fake = fakeAuthoringApi();
    const controller = new AuthoringController(fake.api);
    controller.loadTarget({ kind: 'new' });
    controller.setMode('DYNAMIC');
    controller.addPhase('PEAK');
    const vm = buildDynamicPhasePanelViewModel(controller.getSnapshot());
    expect(vm.phases.find((p) => p.phase === 'PEAK')?.durationSeconds).toBeNull();
    expect(vm.totalDurationSeconds).toBeNull();
  });

  it('STATIC is not phase-editable; built-in is read-only', async () => {
    const stat = await openStored(draftContent({ mode: 'STATIC', phases: [] }));
    expect(buildDynamicPhasePanelViewModel(stat.controller.getSnapshot())).toMatchObject({
      mode: 'STATIC',
      editable: false,
    });
    const builtIn = await openStored(draftContent(), true);
    expect(buildDynamicPhasePanelViewModel(builtIn.controller.getSnapshot())).toMatchObject({
      editable: false,
      readOnly: true,
    });
  });
});

describe('Expression info view model', () => {
  it('maps only fields the domain stores; head pose / asymmetry are reported unsupported', async () => {
    const { controller } = await openStored();
    const vm = buildExpressionInfoViewModel(controller.getSnapshot(), CAPS);
    expect(vm.basic).toEqual({
      name: 'Stored',
      description: 'desc',
      category: 'custom',
      mode: 'DYNAMIC',
    });
    expect(vm.performance).toMatchObject({
      gazeDirection: 'FORWARD',
      jawState: 'RELAXED',
      actingNotes: 'notes',
    });
    expect(vm.unsupportedFields).toEqual(['headPose', 'asymmetry']);
    expect(Object.keys(vm.performance)).not.toContain('headPose');
    expect(Object.keys(vm.performance)).not.toContain('asymmetry');
    expect(
      buildExpressionInfoViewModel(controller.getSnapshot(), {
        supportsHeadPose: true,
        supportsAsymmetry: true,
      }).unsupportedFields,
    ).toEqual([]);
  });
});
