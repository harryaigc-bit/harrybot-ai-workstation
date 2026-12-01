// @vitest-environment jsdom
/**
 * FACS Authoring Workspace — behaviour through the real React tree (jsdom) with a fake
 * AuthoringApi. Persistence itself is covered by the service / IPC tests and the Electron smoke.
 */

import { confirmLeaveProject } from '../../shell/leave-guards';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { validateExpressionDraftContent } from '@hairuibo/ipc-contracts';
import type {
  ExpressionAuthoringResponse,
  ExpressionDraftContentDto,
  ExpressionDraftRecordDto,
  FacsBuiltInExpressionDto,
} from '@hairuibo/ipc-contracts';
import type { AuthoringApi } from './authoring-api';
import { ExpressionAuthoringWorkspace } from './ExpressionAuthoringWorkspace';
import type { AuthoringTarget } from './ExpressionAuthoringWorkspace';
import type { FacsWorkspaceSnapshot } from '../ui-contract/types';
import { NoopFacialPreviewDriver } from './facial-preview-driver';

const AU_ENTRIES = [
  {
    id: 'AU1',
    domain: 'anatomy',
    label: 'AU1',
    matchField: 'auCode',
    score: 2,
    summary: 'The inner ends of the eyebrows lift.',
  },
  {
    id: 'AU4',
    domain: 'anatomy',
    label: 'AU4',
    matchField: 'auCode',
    score: 2,
    summary: 'The brows are drawn together and down.',
  },
  {
    id: 'AU12',
    domain: 'anatomy',
    label: 'AU12',
    matchField: 'auCode',
    score: 2,
    summary: 'The lip corners pull up and outward.',
  },
  {
    id: 'EXP-C01',
    domain: 'expression',
    label: 'Forced smile',
    matchField: 'expressionName',
    score: 1,
    summary: 'x',
  },
];

const SEED = {
  ref: { scope: 'SYSTEM', id: 'EXP-C01' },
  id: 'EXP-C01',
  name: { zh: '强颜欢笑', en: 'Forced smile' },
  tier: 'EVIDENCE_PLUS_HAIRUIBO_INFERENCE',
  semantic: { literalMeaning: 'a smile over another feeling', emotionalMeaning: 'masked' },
  facial: {
    primaryAUs: [{ value: 'AU12' }, { value: 'AU6|AU7' }],
    optionalAUs: [{ value: 'AU1' }],
  },
  performance: null,
  coordination: null,
  context: null,
  auReferences: [],
  notFACSOfficial: true,
  confidence: null,
  builtIn: true,
  editable: false,
  provenance: { origin: 'HAIRUIBO_BUILTIN_PACK', sourceIds: [], contentVersion: '1.0.0' },
} as unknown as FacsBuiltInExpressionDto;

function fakeApi(options: { catalogOk?: boolean } = {}) {
  const store = new Map<string, ExpressionDraftRecordDto>();
  let counter = 0;
  const saves: { id: string | null; content: ExpressionDraftContentDto }[] = [];
  const toRecord = (
    id: string,
    content: ExpressionDraftContentDto,
    isBuiltIn = false,
  ): ExpressionDraftRecordDto => ({
    id,
    isBuiltIn,
    editable: !isBuiltIn,
    createdAt: 't',
    updatedAt: 't',
    content,
  });
  const api: AuthoringApi = {
    knowledgeStatus: () => Promise.reject(new Error('unused')),
    getAnatomy: () => Promise.reject(new Error('unused')),
    search: () =>
      Promise.resolve(
        (options.catalogOk ?? true)
          ? { ok: true, data: AU_ENTRIES }
          : ({
              ok: false,
              error: { code: 'X', message: 'down', category: 'UNAVAILABLE', recoverable: false },
            } as never),
      ),
    getBuiltIn: (id) =>
      Promise.resolve(
        id === SEED.id
          ? { ok: true, data: SEED }
          : ({
              ok: false,
              error: { code: 'NF', message: 'not found', category: 'NOT_FOUND', recoverable: true },
            } as never),
      ),
    listBuiltIns: () => Promise.resolve({ ok: true, data: [] }),
    load: (id) => {
      const found = store.get(id);
      return Promise.resolve(
        found
          ? { ok: true, data: found }
          : ({
              ok: false,
              error: { code: 'NF', message: 'Expression not found', category: 'NOT_FOUND' },
            } as never),
      );
    },
    save: (id, content) => {
      saves.push({ id, content });
      const checked = validateExpressionDraftContent(content);
      if (!checked.ok)
        return Promise.resolve({
          ok: false,
          error: {
            code: 'BAD',
            message: 'invalid',
            category: 'INVALID_INPUT',
            issues: checked.issues,
          },
        } as never);
      const savedId = id ?? `id-${++counter}`;
      const record = toRecord(savedId, checked.value);
      store.set(savedId, record);
      return Promise.resolve({
        ok: true,
        data: record,
      } as ExpressionAuthoringResponse<ExpressionDraftRecordDto>);
    },
  };
  return { api, store, saves, toRecord };
}

let mounts = 0;
let unmounts = 0;
function HeadProbe(): React.ReactElement {
  useEffect(() => {
    mounts += 1;
    return () => {
      unmounts += 1;
    };
  }, []);
  return <div data-testid="head-probe" />;
}

function mount(
  target: AuthoringTarget,
  api: AuthoringApi,
  extra: {
    onClose?: () => void;
    onDirtyChange?: (dirty: boolean) => void;
    onSaved?: (id: string) => void;
    onDiscard?: () => void;
    initialSession?: FacsWorkspaceSnapshot;
    onSessionChange?: (session: FacsWorkspaceSnapshot) => void;
  } = {},
) {
  const driver = new NoopFacialPreviewDriver();
  const onClose = extra.onClose ?? vi.fn();
  const utils = render(
    <ExpressionAuthoringWorkspace
      target={target}
      api={api}
      driver={driver}
      onClose={onClose}
      onDirtyChange={extra.onDirtyChange}
      onSaved={extra.onSaved}
      onDiscard={extra.onDiscard}
      initialSession={extra.initialSession}
      onSessionChange={extra.onSessionChange}
      renderHead={() => <HeadProbe />}
    />,
  );
  return { ...utils, driver, onClose };
}

const ready = async (): Promise<void> => {
  await screen.findByTestId('authoring-workspace');
  await screen.findByTestId('au-browser-list');
};
const addAuByCode = (code: string): void => {
  fireEvent.change(screen.getByLabelText('搜索 AU'), { target: { value: code } });
  fireEvent.click(screen.getByTestId(`add-${code}`));
  fireEvent.change(screen.getByLabelText('搜索 AU'), { target: { value: '' } });
};
const openInfo = (group: 'basic' | 'performance' | 'context'): void => {
  fireEvent.click(screen.getByTestId('tab-info'));
  fireEvent.click(screen.getByTestId(`info-group-${group}`));
};
const setMode = (mode: 'STATIC' | 'DYNAMIC'): void => {
  fireEvent.click(screen.getByTestId(mode === 'STATIC' ? 'mode-static' : 'mode-dynamic'));
};
const statusText = (): string => screen.getByTestId('authoring-status').textContent;
const setName = (value: string): void => {
  fireEvent.change(screen.getByTestId('expression-name'), { target: { value } });
};

beforeEach(() => {
  mounts = 0;
  unmounts = 0;
  Object.defineProperty(window, 'hairuiboAPI', {
    configurable: true,
    value: { getCurrentProjectId: () => Promise.resolve(null) },
  });
});
afterEach(() => {
  cleanup();
});

describe('workspace structure', () => {
  it('focuses the viewport and restores the editing panels without losing the draft', async () => {
    const { api } = fakeApi();
    mount({ kind: 'new' }, api);
    await ready();
    const name = screen.getByRole<HTMLInputElement>('textbox', { name: '表情名称' });
    fireEvent.change(name, { target: { value: '视口测试' } });
    fireEvent.click(screen.getByRole('button', { name: '专注视口' }));
    expect(screen.getByTestId('authoring-workspace').classList.contains('fa-focus-viewport')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '显示面板' }));
    expect(screen.getByTestId('authoring-workspace').classList.contains('fa-focus-viewport')).toBe(false);
    expect(name.value).toBe('视口测试');
  });

  it('shows every area (A–I), the empty state, and keeps Canonical as internal state only', async () => {
    const { api } = fakeApi();
    mount({ kind: 'new' }, api);
    await ready();
    for (const id of [
      'authoring-header',
      'face-preview',
      'au-browser',
      'active-au-stack',
      'phase-editor',
    ])
      expect(screen.getByTestId(id)).toBeTruthy();
    // the right panel's second tab: expression information and performance coordination
    openInfo('performance');
    expect(screen.getByTestId('performance-coordination')).toBeTruthy();
    openInfo('basic');
    expect(screen.getByTestId('expression-metadata')).toBeTruthy();
    fireEvent.click(screen.getByTestId('tab-au'));
    expect(statusText()).toBe('新建');
    expect(screen.getByTestId('active-au-stack').textContent).toContain('还没有激活的 AU');
    expect(screen.getByTestId('authoring-workspace').getAttribute('data-canonical-status')).toBe(
      'NOT_READY',
    );
    // The AU list is filtered to AU entries only (the expression hit is not listed).
    expect(screen.queryByTestId('add-EXP-C01')).toBeNull();
  });

  it('shows no research / provider / license / director vocabulary to the user', async () => {
    const { api } = fakeApi();
    const { container } = mount({ kind: 'new' }, api);
    await ready();
    expect(container.textContent).not.toMatch(
      /OpenFace|Py-?Feat|FaceReader|DISFA|BP4D|License|Knowledge Pack|Source Ledger|conflict|Director|Canonical|论文/i,
    );
  });

  it('keeps reserved (future) fields disabled and labelled as not saved', async () => {
    const { api } = fakeApi();
    mount({ kind: 'new' }, api);
    await ready();
    openInfo('performance');
    const reserved = screen.getByTestId('reserved-fields');
    expect((reserved as HTMLFieldSetElement).disabled).toBe(true);
    expect(within(reserved).getAllByPlaceholderText('暂不保存')).toHaveLength(2);
  });
});

describe('AU editing', () => {
  it('adds, rejects duplicates, edits intensity / laterality, supports multi-AU and removal', async () => {
    const { api } = fakeApi();
    mount({ kind: 'new' }, api);
    await ready();
    addAuByCode('AU1');
    addAuByCode('AU4');
    addAuByCode('AU12');
    const stack = screen.getByTestId('active-au-stack');
    expect(within(stack).getByTestId('active-AU1')).toBeTruthy();
    expect(within(stack).getByTestId('active-AU4')).toBeTruthy();
    expect(within(stack).getByTestId('active-AU12')).toBeTruthy();
    // already added → the row is pressed (the design's toggle): choosing it again removes it, never a duplicate
    expect(screen.getByTestId('add-AU4').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('chip-AU4')).toBeTruthy();
    expect(statusText()).toBe('有未保存的更改');

    // AU12 is selected (last added): edit intensity and laterality
    fireEvent.change(screen.getByTestId('intensity-number'), { target: { value: '80' } });
    fireEvent.change(screen.getByTestId('laterality-select'), { target: { value: 'left' } });
    expect(within(screen.getByTestId('active-AU12')).getByText(/80%/)).toBeTruthy();
    expect(screen.getByTestId('active-AU12').textContent).toContain('左侧');
    expect(screen.getByTestId('preview-selected-au').textContent).toBe('AU12 · 80%');

    // the range slider edits the same value
    fireEvent.change(screen.getByTestId('intensity-range'), { target: { value: '25' } });
    expect(within(screen.getByTestId('active-AU12')).getByText(/25%/)).toBeTruthy();

    // removal from the chip row, then adding it again through the same row
    fireEvent.click(screen.getByTestId('chip-remove-AU4'));
    expect(screen.queryByTestId('active-AU4')).toBeNull();
    expect(screen.queryByTestId('chip-AU4')).toBeNull();
    expect(screen.getByTestId('add-AU4').getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByTestId('add-AU4'));
    expect(screen.getByTestId('active-AU4')).toBeTruthy();
    // and the accordion's own 移除 link removes the selected AU
    fireEvent.click(screen.getByTestId('remove-AU4'));
    expect(screen.queryByTestId('active-AU4')).toBeNull();
  });

  it('filters the AU browser by code or description', async () => {
    const { api } = fakeApi();
    mount({ kind: 'new' }, api);
    await ready();
    fireEvent.change(screen.getByLabelText('搜索 AU'), { target: { value: 'lip' } });
    expect(screen.queryByTestId('add-AU1')).toBeNull();
    expect(screen.getByTestId('add-AU12')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('搜索 AU'), { target: { value: 'nothing-matches' } });
    expect(screen.getByText('没有匹配的 AU。')).toBeTruthy();
  });

  it('muting an AU is draft-only: it is excluded from the saved content and the user is told', async () => {
    const { api, saves } = fakeApi();
    mount({ kind: 'new' }, api);
    await ready();
    addAuByCode('AU1');
    addAuByCode('AU4');
    fireEvent.click(screen.getByLabelText('启用 AU4'));
    expect(screen.getByTestId('muted-hint').textContent).toContain('有 1 个已停用的 AU 不会被保存');
    setName('Muted test');
    fireEvent.click(screen.getByTestId('save-expression'));
    await screen.findByTestId('save-ok');
    expect(saves[0]?.content.aus.map((au) => au.auNumber)).toEqual(['AU1']);
  });
});

describe('dynamic phases', () => {
  it('is static-only until the type is switched to Dynamic, then saves phases in canonical order', async () => {
    const { api, saves } = fakeApi();
    mount({ kind: 'new' }, api);
    await ready();
    // static: only PEAK is used, the other phases say so and cannot be defined
    expect(screen.getByTestId('phase-tab-ONSET').textContent).toContain('静态表情不使用此阶段');
    expect(screen.queryByTestId('phase-add-ONSET')).toBeNull();
    addAuByCode('AU12');
    setMode('DYNAMIC');
    expect(screen.getByTestId('phase-add-ONSET')).toBeTruthy();

    // define RECOVERY first, then ONSET, then PEAK with its own AU12 value
    fireEvent.click(screen.getByTestId('phase-add-RECOVERY'));
    fireEvent.change(screen.getByTestId('phase-duration-RECOVERY'), { target: { value: '800' } });
    fireEvent.click(screen.getByTestId('phase-add-ONSET'));
    fireEvent.change(screen.getByTestId('phase-duration-ONSET'), { target: { value: '300' } });
    fireEvent.click(screen.getByTestId('phase-add-PEAK'));
    // with PEAK being edited the accordion edits PEAK's own AU12 value (it starts from the base value)
    expect(screen.getByTestId('phase-au-hint').textContent).toContain('PEAK');
    fireEvent.change(screen.getByTestId('intensity-number'), { target: { value: '90' } });
    expect(screen.getByTestId('preview-phase').textContent).toBe('PEAK');
    expect(screen.getByTestId('phase-total').textContent).toBe('1100 ms');

    setName('Dynamic smile');
    fireEvent.click(screen.getByTestId('save-expression'));
    await screen.findByTestId('save-ok');
    const phases = saves[0]?.content.phases ?? [];
    expect(phases.map((p) => p.phaseType)).toEqual(['ONSET', 'PEAK', 'RECOVERY']);
    expect(phases.find((p) => p.phaseType === 'ONSET')?.duration).toBe(0.3);
    expect(phases.find((p) => p.phaseType === 'PEAK')?.aus[0]).toMatchObject({
      auNumber: 'AU12',
      intensity: 0.9,
    });
  });

  it('a phase AU value can go back to the base value, and a phase can be removed', async () => {
    const { api } = fakeApi();
    mount({ kind: 'new' }, api);
    await ready();
    addAuByCode('AU12');
    setMode('DYNAMIC');
    fireEvent.click(screen.getByTestId('phase-add-HOLD'));
    fireEvent.change(screen.getByTestId('intensity-number'), { target: { value: '33' } });
    expect(screen.getByTestId('phase-au-reset')).toBeTruthy();
    fireEvent.click(screen.getByTestId('phase-au-reset'));
    expect(screen.queryByTestId('phase-au-reset')).toBeNull();
    fireEvent.click(screen.getByTestId('phase-remove-HOLD'));
    expect(screen.getByTestId('phase-add-HOLD')).toBeTruthy();
  });

  it('rejects a non-positive phase duration before anything is sent', async () => {
    const { api, saves } = fakeApi();
    mount({ kind: 'new' }, api);
    await ready();
    setMode('DYNAMIC');
    fireEvent.click(screen.getByTestId('phase-add-PEAK'));
    fireEvent.change(screen.getByTestId('phase-duration-PEAK'), { target: { value: '0' } });
    setName('Bad phase');
    fireEvent.click(screen.getByTestId('save-expression'));
    const error = await screen.findByTestId('save-error');
    expect(error.textContent).toMatch(/时长/);
    expect(saves).toHaveLength(0);
    expect(statusText()).toBe('保存失败');
  });
});

describe('save flow', () => {
  it('rejects an invalid draft locally (no name) and never calls the API', async () => {
    const { api, saves } = fakeApi();
    mount({ kind: 'new' }, api);
    await ready();
    addAuByCode('AU1');
    fireEvent.click(screen.getByTestId('save-expression'));
    const error = await screen.findByTestId('save-error');
    expect(error.textContent).toMatch(/名称/);
    expect(saves).toHaveLength(0);
    expect(statusText()).toBe('保存失败');
    // fixing the draft leaves the error state
    setName('Fixed');
    expect(statusText()).toBe('有未保存的更改');
  });

  it('creates a user expression, reports SAVED with the real id, then updates the same record', async () => {
    const { api, saves } = fakeApi();
    const onSaved = vi.fn();
    mount({ kind: 'new' }, api, { onSaved });
    await ready();
    addAuByCode('AU4');
    setName('  My brow  ');
    fireEvent.click(screen.getByTestId('save-expression'));
    await screen.findByTestId('save-ok');
    expect(statusText()).toBe('已保存');
    expect(onSaved).toHaveBeenCalledWith('id-1');
    expect(saves[0]).toMatchObject({ id: null });
    expect(saves[0]?.content.name).toBe('My brow');
    openInfo('basic');
    expect(screen.getByTestId('identity').textContent).toBe('自建表情');
    fireEvent.click(screen.getByTestId('tab-au'));

    fireEvent.change(screen.getByTestId('intensity-number'), { target: { value: '70' } });
    expect(statusText()).toBe('有未保存的更改');
    fireEvent.click(screen.getByTestId('save-expression'));
    await waitFor(() => {
      expect(saves).toHaveLength(2);
    });
    await screen.findByTestId('save-ok');
    expect(saves[1]?.id).toBe('id-1'); // update, not a second create
    expect(saves[1]?.content.aus[0]?.intensity).toBe(0.7);
  });

  it('shows server-side validation issues and stays editable', async () => {
    const { api } = fakeApi();
    const failing: AuthoringApi = {
      ...api,
      save: () =>
        Promise.resolve({
          ok: false,
          error: {
            code: 'HAIRUIBO_DBENTRY_E_0404',
            message: 'rejected by Main',
            category: 'INVALID_INPUT',
            issues: [
              {
                path: 'aus[0].intensity',
                code: 'AU_INTENSITY_RANGE',
                message: 'intensity must be between 0 and 1',
              },
            ],
          },
        } as never),
    };
    mount({ kind: 'new' }, failing);
    await ready();
    addAuByCode('AU1');
    setName('Server says no');
    fireEvent.click(screen.getByTestId('save-expression'));
    const error = await screen.findByTestId('save-error');
    expect(error.textContent).toContain('强度必须在 0% 到 100% 之间');
    expect(statusText()).toBe('保存失败');
    expect(screen.getByTestId<HTMLButtonElement>('save-expression').disabled).toBe(false);
  });
});

describe('opening a stored expression', () => {
  const stored = (toRecord: ReturnType<typeof fakeApi>['toRecord']): ExpressionDraftRecordDto =>
    toRecord('u1', {
      name: 'Stored smile',
      description: 'desc',
      category: null,
      mode: 'DYNAMIC',
      emotionContext: null,
      narrativeContext: null,
      performanceDescription: 'notes',
      promptDescription: null,
      metadata: null,
      performance: {
        gazeDirection: 'AVERTED',
        gazeIntensity: 0.4,
        gazeNotes: null,
        blinkMode: null,
        blinkRate: null,
        blinkNotes: null,
        lipsState: null,
        lipsIntensity: null,
        lipsNotes: null,
        jawState: null,
        jawIntensity: null,
        jawNotes: null,
      },
      aus: [{ auNumber: 'AU12', intensity: 0.6, laterality: 'left', weight: null, notes: null }],
      phases: [{ phaseType: 'ONSET', duration: 0.3, performanceNote: null, aus: [] }],
    });

  it('loads AUs, phases, intensity, laterality and performance fields; status LOADED', async () => {
    const { api, store, toRecord } = fakeApi();
    store.set('u1', stored(toRecord));
    mount({ kind: 'user', id: 'u1' }, api);
    await ready();
    expect(statusText()).toBe('已加载');
    expect(screen.getByTestId<HTMLInputElement>('expression-name').value).toBe('Stored smile');
    expect(within(screen.getByTestId('active-AU12')).getByText(/60%/)).toBeTruthy();
    expect(screen.getByTestId('active-AU12').textContent).toContain('左侧');
    // the stored ONSET phase (0.3 s) is shown in milliseconds on its card; the type is Dynamic
    expect(screen.getByTestId('mode-dynamic').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId<HTMLInputElement>('phase-duration-ONSET').value).toBe('300');
    openInfo('performance');
    expect(screen.getByLabelText<HTMLSelectElement>('视线方向').value).toBe('AVERTED');
    openInfo('context');
    expect(screen.getByTestId<HTMLTextAreaElement>('acting-notes').value).toBe('notes');
  });

  it('reset restores the last loaded state after edits', async () => {
    const { api, store, toRecord } = fakeApi();
    store.set('u1', stored(toRecord));
    mount({ kind: 'user', id: 'u1' }, api);
    await ready();
    setName('Changed');
    expect(statusText()).toBe('有未保存的更改');
    fireEvent.click(screen.getByTestId('reset-draft'));
    expect(screen.getByTestId('discard-dialog')).toBeTruthy(); // reset needs confirmation when dirty
    fireEvent.click(screen.getByTestId('discard-confirm'));
    expect(screen.getByTestId<HTMLInputElement>('expression-name').value).toBe('Stored smile');
    expect(statusText()).toBe('已加载');
  });

  it('shows a load error with a way back; unknown id does not crash', async () => {
    const { api } = fakeApi();
    const { onClose } = mount({ kind: 'user', id: 'missing' }, api);
    const error = await screen.findByTestId('authoring-error');
    expect(error.textContent).toContain('找不到这个表情');
    fireEvent.click(within(error).getByText('返回表情库'));
    expect(onClose).toHaveBeenCalled();
  });

  it('a built-in row in the user store is view-only (no save, no editing)', async () => {
    const { api, store, toRecord } = fakeApi();
    store.set('b1', toRecord('b1', stored(toRecord).content, true));
    mount({ kind: 'user', id: 'b1' }, api);
    await ready();
    openInfo('basic');
    expect(screen.getByTestId('identity').textContent).toContain('只读');
    expect(screen.queryByTestId('save-expression')).toBeNull();
    expect(screen.getByTestId<HTMLInputElement>('expression-name').disabled).toBe(true);
    fireEvent.click(screen.getByTestId('tab-au'));
    fireEvent.click(
      within(screen.getByTestId('active-AU12')).getByRole('button', { expanded: false }),
    );
    expect(screen.getByTestId<HTMLButtonElement>('remove-AU12').disabled).toBe(true);
    expect(screen.getByTestId<HTMLButtonElement>('chip-remove-AU12').disabled).toBe(true);
  });
});

describe('built-in expressions', () => {
  it('opens a seed as a read-only reference and cannot be saved or edited', async () => {
    const { api, saves } = fakeApi();
    mount({ kind: 'builtin', id: 'EXP-C01' }, api);
    await ready();
    expect(screen.getByTestId('builtin-reference')).toBeTruthy();
    expect(screen.getByTestId('identity').textContent).toContain('只读');
    expect(screen.queryByTestId('save-expression')).toBeNull();
    expect(screen.queryByTestId('reset-draft')).toBeNull();
    expect(screen.getByTestId<HTMLInputElement>('expression-name').disabled).toBe(true);
    expect(screen.getByTestId<HTMLButtonElement>('add-AU1').disabled).toBe(true);
    expect(saves).toHaveLength(0);
    expect(screen.getByTestId('skipped-descriptors').textContent).toContain('AU6|AU7');
  });

  it('create user copy → an editable NEW draft; saving creates a user expression (never an update)', async () => {
    const { api, saves } = fakeApi();
    mount({ kind: 'builtin', id: 'EXP-C01' }, api);
    await ready();
    fireEvent.click(screen.getByTestId('create-user-copy'));
    expect(screen.queryByTestId('builtin-reference')).toBeNull();
    expect(screen.getByTestId<HTMLInputElement>('expression-name').value).toBe('强颜欢笑 (copy)');
    expect(screen.getByTestId('active-AU12')).toBeTruthy();
    expect(screen.queryByTestId('active-AU1')).toBeNull(); // optional AUs are not copied
    expect(statusText()).toBe('有未保存的更改');
    fireEvent.click(screen.getByTestId('save-expression'));
    await screen.findByTestId('save-ok');
    expect(saves[0]?.id).toBeNull();
    expect(JSON.parse(saves[0]?.content.metadata ?? '{}')).toMatchObject({
      derivedFromBuiltinId: 'EXP-C01',
    });
  });
});

describe('dirty navigation', () => {
  it('a parent re-render with an equal target object does not reload and discard the draft', async () => {
    const { api, store, toRecord } = fakeApi();
    store.set(
      'u1',
      toRecord('u1', {
        name: 'Keep me',
        description: null,
        category: null,
        mode: 'STATIC',
        emotionContext: null,
        narrativeContext: null,
        performanceDescription: null,
        promptDescription: null,
        metadata: null,
        performance: {
          gazeDirection: null,
          gazeIntensity: null,
          gazeNotes: null,
          blinkMode: null,
          blinkRate: null,
          blinkNotes: null,
          lipsState: null,
          lipsIntensity: null,
          lipsNotes: null,
          jawState: null,
          jawIntensity: null,
          jawNotes: null,
        },
        aus: [],
        phases: [],
      }),
    );
    const load = vi.spyOn(api, 'load');
    const view = mount({ kind: 'user', id: 'u1' }, api);
    await ready();
    setName('Edited');
    view.rerender(
      <ExpressionAuthoringWorkspace
        target={{ kind: 'user', id: 'u1' }}
        api={api}
        driver={view.driver}
        onClose={view.onClose}
        renderHead={() => <HeadProbe />}
      />,
    );
    expect(load).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId<HTMLInputElement>('expression-name').value).toBe('Edited');
    expect(statusText()).toBe('有未保存的更改');
  });

  it('asks 保存 / 不保存 / 取消 before leaving with unsaved changes: 取消 stays, 不保存 leaves and drops the draft', async () => {
    const { api, saves } = fakeApi();
    const onClose = vi.fn();
    const onDiscard = vi.fn();
    mount({ kind: 'new' }, api, { onClose, onDiscard });
    await ready();
    addAuByCode('AU1');
    fireEvent.click(screen.getByTestId('authoring-back'));
    expect(await screen.findByTestId('leave-save')).toBeTruthy();
    fireEvent.click(screen.getByTestId('leave-cancel'));
    await waitFor(() => expect(screen.queryByTestId('leave-save')).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
    expect(onDiscard).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('authoring-back'));
    fireEvent.click(await screen.findByTestId('leave-discard'));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(saves).toHaveLength(0);
  });

  it('保存 really saves before leaving, and a failed or invalid save keeps the user in the workspace', async () => {
    const { api, saves } = fakeApi();
    const onClose = vi.fn();
    const onSaved = vi.fn();
    mount({ kind: 'new' }, api, { onClose, onSaved });
    await ready();
    addAuByCode('AU1');
    // no name yet: the save is refused locally, so nothing is saved and the user stays
    fireEvent.click(screen.getByTestId('authoring-back'));
    fireEvent.click(await screen.findByTestId('leave-save'));
    await screen.findByTestId('save-error');
    expect(onClose).not.toHaveBeenCalled();
    expect(saves).toHaveLength(0);
    // with a name the same choice saves, then leaves
    setName('Keep me');
    fireEvent.click(screen.getByTestId('authoring-back'));
    fireEvent.click(await screen.findByTestId('leave-save'));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(saves).toHaveLength(1);
    expect(saves[0]?.content.name).toBe('Keep me');
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('the shell asks the same question before the work is switched or the window is closed', async () => {
    const { api, saves } = fakeApi();
    mount({ kind: 'new' }, api);
    await ready();
    addAuByCode('AU1');
    setName('Guarded');
    for (const reason of ['PROJECT_SWITCH', 'PROJECT_CLOSE', 'WINDOW_CLOSE'] as const) {
      const allowed = confirmLeaveProject(reason);
      fireEvent.click(await screen.findByTestId('leave-cancel'));
      expect(await allowed).toBe(false);
    }
    // 不保存 lets the shell continue and tells the owner to forget the draft
    const discarded = confirmLeaveProject('WINDOW_CLOSE');
    fireEvent.click(await screen.findByTestId('leave-discard'));
    expect(await discarded).toBe(true);
    expect(saves).toHaveLength(0);
    // 保存 saves first and then lets the shell continue
    const saved = confirmLeaveProject('PROJECT_SWITCH');
    fireEvent.click(await screen.findByTestId('leave-save'));
    expect(await saved).toBe(true);
    expect(saves).toHaveLength(1);
  });

  it('a clean workspace never asks the shell', async () => {
    const { api } = fakeApi();
    mount({ kind: 'new' }, api);
    await ready();
    expect(await confirmLeaveProject('WINDOW_CLOSE')).toBe(true);
    expect(screen.queryByTestId('leave-save')).toBeNull();
  });

  it('tells the owner to forget the session after 不保存 once the workspace goes away', async () => {
    const { api } = fakeApi();
    const onDiscard = vi.fn();
    const view = mount({ kind: 'new' }, api, { onDiscard });
    await ready();
    addAuByCode('AU1');
    const allowed = confirmLeaveProject('PROJECT_SWITCH');
    fireEvent.click(await screen.findByTestId('leave-discard'));
    expect(await allowed).toBe(true);
    expect(onDiscard).not.toHaveBeenCalled(); // not before the shell actually leaves
    view.unmount();
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });

  it('leaves immediately when nothing changed, and reports dirty state to the shell', async () => {
    const { api } = fakeApi();
    const onClose = vi.fn();
    const onDirtyChange = vi.fn();
    mount({ kind: 'new' }, api, { onClose, onDirtyChange });
    await ready();
    fireEvent.click(screen.getByTestId('authoring-back'));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('leave-save')).toBeNull();
    addAuByCode('AU1');
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
  });

  it('a successful save clears the dirty state for the shell', async () => {
    const { api } = fakeApi();
    const onDirtyChange = vi.fn();
    mount({ kind: 'new' }, api, { onDirtyChange });
    await ready();
    addAuByCode('AU1');
    setName('Clean after save');
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByTestId('save-expression'));
    await screen.findByTestId('save-ok');
    await waitFor(() => {
      expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    });
  });
});

describe('app-owned workspace sessions', () => {
  it('restores an unsaved draft and active AU after unmount without a library write', async () => {
    const { api, saves } = fakeApi();
    let session: FacsWorkspaceSnapshot | undefined;
    const view = mount({ kind: 'new' }, api, {
      onSessionChange: (value) => {
        session = value;
      },
    });
    await ready();
    addAuByCode('AU12');
    setName('Retained draft');
    await waitFor(() => expect(session?.dirty).toBe(true));
    view.unmount();
    mount({ kind: 'new' }, api, { initialSession: session });
    await ready();
    expect(screen.getByTestId<HTMLInputElement>('expression-name').value).toBe('Retained draft');
    expect(screen.getByTestId('active-AU12')).toBeTruthy();
    expect(saves).toHaveLength(0);
  });
  it('refreshes a system seed after returning so user copy remains available', async () => {
    const { api } = fakeApi();
    let session: FacsWorkspaceSnapshot | undefined;
    const view = mount({ kind: 'builtin', id: SEED.id }, api, {
      onSessionChange: (value) => {
        session = value;
      },
    });
    await ready();
    view.unmount();
    mount({ kind: 'builtin', id: SEED.id }, api, { initialSession: session });
    await ready();
    fireEvent.click(screen.getByTestId('create-user-copy'));
    expect(screen.getByTestId('active-AU12')).toBeTruthy();
    expect(statusText()).toContain('未保存');
  });
  it('retries interrupted loads instead of restoring a blank initial draft', async () => {
    const { api } = fakeApi();
    let session: FacsWorkspaceSnapshot | undefined;
    const pending: AuthoringApi = { ...api, getBuiltIn: () => new Promise(() => undefined) };
    const view = mount({ kind: 'builtin', id: SEED.id }, pending, {
      onSessionChange: (value) => {
        session = value;
      },
    });
    await waitFor(() => expect(session?.loading).toBe(true));
    view.unmount();
    mount({ kind: 'builtin', id: SEED.id }, api, { initialSession: session });
    await ready();
    expect(screen.getByTestId('create-user-copy')).toBeTruthy();
  });
});

describe('knowledge not available', () => {
  it('does not block editing: AUs can be added by code and saved', async () => {
    const { api, saves } = fakeApi({ catalogOk: false });
    mount({ kind: 'new' }, api);
    await screen.findByTestId('authoring-workspace');
    const unavailable = await screen.findByTestId('au-browser-unavailable');
    // the failure is stated clearly, in Chinese, with what to do about it
    expect(unavailable.textContent).toContain('FACS 知识库当前无法使用');
    expect(unavailable.textContent).toContain('重新安装');
    fireEvent.change(screen.getByLabelText('AU 编号'), { target: { value: 'AU9' } });
    fireEvent.click(screen.getByText('添加'));
    expect(screen.getByTestId('active-AU9')).toBeTruthy();
    setName('Offline knowledge');
    fireEvent.click(screen.getByTestId('save-expression'));
    await screen.findByTestId('save-ok');
    expect(saves[0]?.content.aus[0]?.auNumber).toBe('AU9');
  });

  it('rejects a malformed manual AU code with a message', async () => {
    const { api } = fakeApi({ catalogOk: false });
    mount({ kind: 'new' }, api);
    await screen.findByTestId('au-browser-unavailable');
    fireEvent.change(screen.getByLabelText('AU 编号'), { target: { value: 'AU09' } });
    fireEvent.click(screen.getByText('添加'));
    expect(screen.getByTestId('au-browser-message').textContent).toMatch(/AU12/);
    expect(screen.queryByTestId('active-AU09')).toBeNull();
  });
});

describe('F01 preview embed and the F02 hook', () => {
  it('mounts the head preview once, survives every edit, and unmounts with the workspace', async () => {
    const { api } = fakeApi();
    const view = mount({ kind: 'new' }, api);
    await ready();
    expect(screen.getByTestId('head-probe')).toBeTruthy();
    expect(mounts).toBe(1);
    addAuByCode('AU1');
    addAuByCode('AU12');
    fireEvent.change(screen.getByTestId('intensity-number'), { target: { value: '30' } });
    setMode('DYNAMIC');
    setName('Lifecycle');
    expect(mounts).toBe(1);
    expect(unmounts).toBe(0);
    view.unmount();
    expect(unmounts).toBe(1);
  });

  it('hands every change to the facial driver, which deforms nothing, and says so', async () => {
    const { api } = fakeApi();
    const { driver } = mount({ kind: 'new' }, api);
    await ready();
    addAuByCode('AU4');
    await waitFor(() => {
      expect(driver.lastState?.activeAUs.map((au) => au.code)).toEqual(['AU4']);
    });
    expect(driver.deforms).toBe(false);
    expect(screen.getByTestId('preview-driver-note').textContent).toMatch(/面部形变暂未应用/);
  });
});

describe('r84 complete action authoring', () => {
  it('starts a tongue bulge on one cheek and offers only valid sides', async () => {
    mount({ kind: 'new' }, fakeApi().api);
    await ready();
    addAuByCode('AU36');
    const select = screen.getByTestId<HTMLSelectElement>('laterality-select');
    expect(select.value).toBe('left');
    expect(Array.from(select.options).map((option) => option.value)).toEqual(['left', 'right']);
  });
  it('saves newly exposed eye/head actions and explains scoring records without adding fake sliders', async () => {
    const { api, saves } = fakeApi();
    mount({ kind: 'new' }, api);
    await ready();
    setName('眼动与头姿');
    addAuByCode('AU61');
    addAuByCode('AU51');
    expect(screen.getByTestId('active-AU61')).toBeTruthy();
    expect(screen.getByTestId('active-AU51')).toBeTruthy();
    addAuByCode('AU70');
    expect(screen.queryByTestId('active-AU70')).toBeNull();
    expect(screen.getByTestId('au-browser-message').textContent).toContain('不是独立肌肉变形');
    fireEvent.click(screen.getByTestId('save-expression'));
    await waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0]!.content.aus.map((au) => au.auNumber)).toEqual(['AU51', 'AU61']);
    addAuByCode('AU0');
    expect(screen.queryByTestId('active-AU61')).toBeNull();
    expect(screen.queryByTestId('active-AU51')).toBeNull();
  });
});
