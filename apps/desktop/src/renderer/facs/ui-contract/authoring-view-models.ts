import { EXPRESSION_LATERALITIES, EXPRESSION_PHASE_TYPES } from '@hairuibo/ipc-contracts';
import type {
  DraftIssue,
  ExpressionDraftPerformanceDto,
  ExpressionLaterality,
} from '@hairuibo/ipc-contracts';
import type { ExpressionMode, ExpressionPhaseType } from '@hairuibo/shared-types';
import type {
  AuthoringController,
  AuthoringSnapshot,
  RightPanelTab,
} from '../authoring/authoring-controller';
import { countMutedAus, fromPercent, toPercent } from '../authoring/draft-model';
import type { DraftAu, DraftPhase, ExpressionDraft } from '../authoring/draft-model';
import type { DraftStatus } from '../authoring/draft-state';
import { isDirty, isReadOnly } from '../authoring/draft-state';
import type { FACSAuthoringCapabilities } from './capabilities';
import type { PreviewStageStatus } from './preview-stage';
export interface FACSAuthoringUiState {
  readonly selectedExpressionId: string | null;
  readonly selectedAUCode: string | null;
  readonly activeAUCodes: readonly string[];
  readonly activePhase: ExpressionPhaseType;
  readonly activeRightPanelTab: RightPanelTab;
  readonly draftStatus: DraftStatus;
  readonly previewStatus: PreviewStageStatus;
}
export function selectFacsAuthoringUiState(snapshot: AuthoringSnapshot): FACSAuthoringUiState {
  const { workspace, ui } = snapshot;
  return {
    selectedExpressionId: workspace.origin.kind === 'new' ? null : workspace.origin.id,
    selectedAUCode: ui.selectedAuCode,
    activeAUCodes: workspace.draft.aus.map((au) => au.auNumber),
    activePhase: ui.activePhase,
    activeRightPanelTab: ui.activeRightPanelTab,
    draftStatus: workspace.status,
    previewStatus: ui.previewStatus,
  };
}
export type AuthoringStatusKind = 'new' | 'loaded' | 'unsaved' | 'saving' | 'saved' | 'failed';
export type AuthoringStatusTone = 'neutral' | 'pending' | 'ok' | 'error';
export interface AuthoringStatusViewModel {
  readonly draftStatus: DraftStatus;
  readonly kind: AuthoringStatusKind;
  readonly tone: AuthoringStatusTone;
  readonly label: string;
  readonly failureMessage: string | null;
  readonly issues: readonly DraftIssue[];
  readonly mutedAuCount: number;
}
export const DRAFT_STATUS_LABEL: Readonly<Record<DraftStatus, string>> = {
  NEW: '新建',
  LOADED: '已加载',
  DIRTY: '有未保存的更改',
  SAVING: '保存中…',
  SAVED: '已保存',
  ERROR: '保存失败',
};
const STATUS_KIND: Readonly<Record<DraftStatus, AuthoringStatusKind>> = {
  NEW: 'new',
  LOADED: 'loaded',
  DIRTY: 'unsaved',
  SAVING: 'saving',
  SAVED: 'saved',
  ERROR: 'failed',
};
const STATUS_TONE: Readonly<Record<DraftStatus, AuthoringStatusTone>> = {
  NEW: 'neutral',
  LOADED: 'neutral',
  DIRTY: 'pending',
  SAVING: 'pending',
  SAVED: 'ok',
  ERROR: 'error',
};
export function buildAuthoringStatusViewModel(
  snapshot: AuthoringSnapshot,
): AuthoringStatusViewModel {
  const { workspace } = snapshot;
  return {
    draftStatus: workspace.status,
    kind: STATUS_KIND[workspace.status],
    tone: STATUS_TONE[workspace.status],
    label: DRAFT_STATUS_LABEL[workspace.status],
    failureMessage: workspace.failure?.message ?? null,
    issues: workspace.failure?.issues ?? [],
    mutedAuCount: countMutedAus(workspace.draft),
  };
}
export interface AuthoringToolbarViewModel {
  readonly expressionTitle: string;
  readonly dirty: boolean;
  readonly saving: boolean;
  readonly readonly: boolean;
  readonly origin: 'new' | 'user' | 'builtin-seed' | 'builtin-row';
  readonly canSave: boolean;
  readonly canReset: boolean;
  readonly canCreateCopy: boolean;
}
export function buildAuthoringToolbarViewModel(
  snapshot: AuthoringSnapshot,
  capabilities: Pick<FACSAuthoringCapabilities, 'supportsBuiltInCopy'>,
): AuthoringToolbarViewModel {
  const { workspace } = snapshot;
  const readonly = isReadOnly(workspace);
  const saving = workspace.status === 'SAVING';
  return {
    expressionTitle: workspace.draft.name.trim() === '' ? '未命名表情' : workspace.draft.name,
    dirty: isDirty(workspace),
    saving,
    readonly,
    origin: workspace.origin.kind,
    canSave: !readonly && !saving,
    canReset: !readonly && !saving && workspace.draft !== workspace.baseline,
    canCreateCopy: workspace.origin.kind === 'builtin-seed' && capabilities.supportsBuiltInCopy,
  };
}
export interface AuthoringToolbarCommands {
  readonly onSave: () => void;
  readonly onReset: () => void;
  readonly onBack: () => void;
  readonly onCreateCopy: () => void;
}
export interface ActiveAuItemViewModel {
  readonly code: string;
  readonly name: string;
  readonly intensity: number;
  readonly intensityPercent: number;
  readonly laterality: ExpressionLaterality | null;
  readonly enabled: boolean;
  readonly isSelected: boolean;
  readonly summaryText: string;
}
export interface ActiveAuPanelViewModel {
  readonly items: readonly ActiveAuItemViewModel[];
  readonly selectedAuCode: string | null;
  readonly readOnly: boolean;
  readonly lateralityOptions: readonly ExpressionLaterality[];
  readonly supportsIndependentSides: boolean;
}
const SIDE_PREFIX: Readonly<Record<ExpressionLaterality, string>> = {
  left: 'L',
  right: 'R',
  bilateral: 'B',
  unilateral: 'U',
};
export function auSummaryText(au: Pick<DraftAu, 'intensity' | 'laterality'>): string {
  const value = `${toPercent(au.intensity)}%`;
  return au.laterality === null ? value : `${SIDE_PREFIX[au.laterality]} ${value}`;
}
export function buildActiveAuPanelViewModel(
  snapshot: AuthoringSnapshot,
  capabilities: Pick<FACSAuthoringCapabilities, 'supportsIndependentLateralityIntensity'>,
  nameOf: (code: string) => string = () => '',
): ActiveAuPanelViewModel {
  const selected = snapshot.ui.selectedAuCode;
  return {
    items: snapshot.workspace.draft.aus.map((au) => ({
      code: au.auNumber,
      name: nameOf(au.auNumber),
      intensity: au.intensity,
      intensityPercent: toPercent(au.intensity),
      laterality: au.laterality,
      enabled: au.enabled,
      isSelected: au.auNumber === selected,
      summaryText: auSummaryText(au),
    })),
    selectedAuCode: selected,
    readOnly: isReadOnly(snapshot.workspace),
    lateralityOptions: EXPRESSION_LATERALITIES,
    supportsIndependentSides: capabilities.supportsIndependentLateralityIntensity,
  };
}
export interface ActiveAuCommands {
  readonly onSelect: (code: string) => void;
  readonly onIntensityChange: (code: string, percent: number) => void;
  readonly onLateralityChange: (code: string, laterality: ExpressionLaterality | null) => void;
  readonly onToggleEnabled: (code: string, enabled: boolean) => void;
  readonly onRemove: (code: string) => void;
}
export function createActiveAuCommands(controller: AuthoringController): ActiveAuCommands {
  return {
    onSelect: (code) => {
      controller.selectAu(code);
    },
    onIntensityChange: (code, percent) => {
      controller.setAuIntensity(code, fromPercent(percent));
    },
    onLateralityChange: (code, laterality) => {
      controller.setAuLaterality(code, laterality);
    },
    onToggleEnabled: (code, enabled) => {
      controller.setAuEnabled(code, enabled);
    },
    onRemove: (code) => {
      controller.removeAu(code);
    },
  };
}
export interface PhaseAuViewModel {
  readonly code: string;
  readonly intensityPercent: number;
  readonly laterality: ExpressionLaterality | null;
  readonly enabled: boolean;
  readonly source: 'base' | 'override';
}
export interface PhaseItemViewModel {
  readonly phase: ExpressionPhaseType;
  readonly present: boolean;
  readonly selected: boolean;
  readonly durationSeconds: number | null;
  readonly note: string;
  readonly aus: readonly PhaseAuViewModel[];
  readonly overrideCount: number;
}
export interface DynamicPhasePanelViewModel {
  readonly mode: ExpressionMode;
  readonly editable: boolean;
  readonly readOnly: boolean;
  readonly durationUnit: 'seconds';
  readonly selectedPhase: ExpressionPhaseType;
  readonly phases: readonly PhaseItemViewModel[];
  readonly totalDurationSeconds: number | null;
}
function resolvePhaseAus(
  draft: ExpressionDraft,
  phase: DraftPhase | undefined,
): PhaseAuViewModel[] {
  const overrides = new Map((phase?.aus ?? []).map((au) => [au.auNumber, au]));
  const view = (au: DraftAu, source: 'base' | 'override'): PhaseAuViewModel => ({
    code: au.auNumber,
    intensityPercent: toPercent(au.intensity),
    laterality: au.laterality,
    enabled: au.enabled,
    source,
  });
  const base = draft.aus.map((au) => {
    const override = overrides.get(au.auNumber);
    return override === undefined ? view(au, 'base') : view(override, 'override');
  });
  const extra = [...overrides.values()]
    .filter((au) => !draft.aus.some((candidate) => candidate.auNumber === au.auNumber))
    .map((au) => view(au, 'override'));
  return [...base, ...extra];
}
export function buildDynamicPhasePanelViewModel(
  snapshot: AuthoringSnapshot,
): DynamicPhasePanelViewModel {
  const { draft } = snapshot.workspace;
  const selectedPhase = snapshot.ui.activePhase;
  const durations = draft.phases
    .map((phase) => phase.duration)
    .filter((value): value is number => value !== null);
  return {
    mode: draft.mode,
    editable: draft.mode === 'DYNAMIC' && !isReadOnly(snapshot.workspace),
    readOnly: isReadOnly(snapshot.workspace),
    durationUnit: 'seconds',
    selectedPhase,
    phases: EXPRESSION_PHASE_TYPES.map((type) => {
      const phase = draft.phases.find((candidate) => candidate.phaseType === type);
      return {
        phase: type,
        present: phase !== undefined,
        selected: type === selectedPhase,
        durationSeconds: phase?.duration ?? null,
        note: phase?.performanceNote ?? '',
        aus: resolvePhaseAus(draft, phase),
        overrideCount: phase?.aus.length ?? 0,
      };
    }),
    totalDurationSeconds:
      durations.length === 0 ? null : durations.reduce((sum, value) => sum + value, 0),
  };
}
export interface DynamicPhaseCommands {
  readonly onSelectPhase: (phase: ExpressionPhaseType) => void;
  readonly onAddPhase: (phase: ExpressionPhaseType) => void;
  readonly onRemovePhase: (phase: ExpressionPhaseType) => void;
  readonly onDurationChange: (phase: ExpressionPhaseType, seconds: number | null) => void;
  readonly onPhaseNoteChange: (phase: ExpressionPhaseType, note: string) => void;
  readonly onPhaseAUChange: (
    phase: ExpressionPhaseType,
    code: string,
    patch: {
      readonly intensityPercent?: number;
      readonly laterality?: ExpressionLaterality | null;
    },
  ) => void;
  readonly onRemovePhaseAU: (phase: ExpressionPhaseType, code: string) => void;
}
export function createDynamicPhaseCommands(controller: AuthoringController): DynamicPhaseCommands {
  return {
    onSelectPhase: (phase) => {
      controller.selectPhase(phase);
    },
    onAddPhase: (phase) => {
      controller.addPhase(phase);
    },
    onRemovePhase: (phase) => {
      controller.removePhase(phase);
    },
    onDurationChange: (phase, seconds) => {
      controller.updatePhase(phase, { duration: seconds });
    },
    onPhaseNoteChange: (phase, note) => {
      controller.updatePhase(phase, { performanceNote: note === '' ? null : note });
    },
    onPhaseAUChange: (phase, code, patch) => {
      const exists = controller
        .getSnapshot()
        .workspace.draft.phases.find((candidate) => candidate.phaseType === phase)
        ?.aus.some((au) => au.auNumber === code);
      if (exists !== true) controller.addPhaseAu(phase, code);
      controller.updatePhaseAu(phase, code, {
        ...(patch.intensityPercent !== undefined
          ? { intensity: fromPercent(patch.intensityPercent) }
          : {}),
        ...(patch.laterality !== undefined ? { laterality: patch.laterality } : {}),
      });
    },
    onRemovePhaseAU: (phase, code) => {
      controller.removePhaseAu(phase, code);
    },
  };
}
export interface ExpressionInfoViewModel {
  readonly readOnly: boolean;
  readonly basic: {
    readonly name: string;
    readonly description: string;
    readonly category: string;
    readonly mode: ExpressionMode;
  };
  readonly performance: ExpressionDraftPerformanceDto & { readonly actingNotes: string };
  readonly context: {
    readonly emotionContext: string;
    readonly narrativeContext: string;
    readonly promptDescription: string;
  };
  readonly unsupportedFields: readonly ('headPose' | 'asymmetry')[];
}
export function buildExpressionInfoViewModel(
  snapshot: AuthoringSnapshot,
  capabilities: Pick<FACSAuthoringCapabilities, 'supportsHeadPose' | 'supportsAsymmetry'>,
): ExpressionInfoViewModel {
  const { draft } = snapshot.workspace;
  const unsupported: ('headPose' | 'asymmetry')[] = [];
  if (!capabilities.supportsHeadPose) unsupported.push('headPose');
  if (!capabilities.supportsAsymmetry) unsupported.push('asymmetry');
  return {
    readOnly: isReadOnly(snapshot.workspace),
    basic: {
      name: draft.name,
      description: draft.description,
      category: draft.category,
      mode: draft.mode,
    },
    performance: { ...draft.performance, actingNotes: draft.actingNotes },
    context: {
      emotionContext: draft.emotionContext,
      narrativeContext: draft.narrativeContext,
      promptDescription: draft.promptDescription,
    },
    unsupportedFields: unsupported,
  };
}
export interface ExpressionInfoCommands {
  readonly onFieldChange: (
    patch: Partial<
      Pick<
        ExpressionDraft,
        | 'name'
        | 'description'
        | 'category'
        | 'emotionContext'
        | 'narrativeContext'
        | 'promptDescription'
      >
    >,
  ) => void;
  readonly onModeChange: (mode: ExpressionMode) => void;
  readonly onPerformanceChange: (patch: Partial<ExpressionDraftPerformanceDto>) => void;
  readonly onActingNotesChange: (value: string) => void;
}
export function createExpressionInfoCommands(
  controller: AuthoringController,
): ExpressionInfoCommands {
  return {
    onFieldChange: (patch) => {
      controller.patchFields(patch);
    },
    onModeChange: (mode) => {
      controller.setMode(mode);
    },
    onPerformanceChange: (patch) => {
      controller.setPerformance(patch);
    },
    onActingNotesChange: (value) => {
      controller.setActingNotes(value);
    },
  };
}
export function createToolbarCommands(
  controller: AuthoringController,
  hooks: { readonly onBack: () => void; readonly onSaved?: (id: string) => void },
): AuthoringToolbarCommands {
  return {
    onSave: () => {
      void controller.save().then((id) => {
        if (id !== null) hooks.onSaved?.(id);
      });
    },
    onReset: () => {
      controller.reset();
    },
    onBack: hooks.onBack,
    onCreateCopy: () => {
      controller.createUserCopy();
    },
  };
}
