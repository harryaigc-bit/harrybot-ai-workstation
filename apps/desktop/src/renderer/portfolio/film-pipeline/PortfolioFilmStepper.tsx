import './film-pipeline.css';
export type FilmPipelineStep = 'AUDIO' | 'STORYBOARD' | 'SHOOT' | 'DAILIES' | 'ASSEMBLY';
export type FilmShootingMode = 'single' | 'multi';
const MODE_STORAGE_PREFIX = 'hairuibo:film-shooting-mode:';
export function loadFilmShootingMode(
  workId: string | null | undefined,
  workKind?: 'MOVIE' | 'SHORT_DRAMA',
): FilmShootingMode {
  if (workKind === 'SHORT_DRAMA') return 'single';
  const fallback: FilmShootingMode = workKind === 'MOVIE' ? 'multi' : 'single';
  if (!workId || typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(`${MODE_STORAGE_PREFIX}${workId}`);
    if (raw === 'single' || raw === 'multi') return raw;
    return fallback;
  } catch {
    return fallback;
  }
}
export function saveFilmShootingMode(
  workId: string | null | undefined,
  mode: FilmShootingMode,
): void {
  if (!workId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${MODE_STORAGE_PREFIX}${workId}`, mode);
  } catch {
    /* ignore storage errors */
  }
}
export interface PortfolioFilmStepperProps {
  readonly activeStep: FilmPipelineStep;
  readonly shootingMode: FilmShootingMode;
  readonly segmentCount: number;
  readonly circledCount?: number;
  readonly canExportNle?: boolean;
  readonly onSelectStep: (step: FilmPipelineStep) => void;
  readonly onChangeShootingMode: (mode: FilmShootingMode) => void;
  readonly onOpenNleExport?: () => void;
}
export function PortfolioFilmStepper({
  activeStep,
  shootingMode,
  segmentCount,
  circledCount = 0,
  canExportNle = false,
  onSelectStep,
  onChangeShootingMode,
  onOpenNleExport,
}: PortfolioFilmStepperProps): React.ReactElement {
  const steps: readonly {
    readonly id: FilmPipelineStep;
    readonly label: string;
    readonly badge?: string;
    readonly testId?: string;
  }[] = [
    { id: 'AUDIO', label: '① 定调与配音定长' },
    {
      id: 'STORYBOARD',
      label: '② 分镜与提示词',
      ...(segmentCount > 0 ? { badge: `${segmentCount}段` } : {}),
    },
    { id: 'SHOOT', label: '③ 拍视频' },
    {
      id: 'DAILIES',
      label: '④ 挑好片',
      ...(circledCount > 0 ? { badge: `${circledCount}★` } : {}),
    },
    {
      id: 'ASSEMBLY',
      label: '⑤ 剪辑合片',
      testId: 'pf-open-assembly-cut',
    },
  ];
  return (
    <div
      className="film-stepper-bar"
      role="navigation"
      aria-label="电影台制作向导"
      data-testid="pf-film-stepper"
    >
      <div className="film-stepper-steps" role="tablist" aria-label="制作步骤">
        {steps.map((step) => {
          const active = activeStep === step.id;
          return (
            <button
              key={step.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={step.testId ?? `pf-step-${step.id.toLowerCase()}`}
              className={`film-step-pill${active ? ' is-active' : ''}`}
              onClick={() => onSelectStep(step.id)}
            >
              <span>{step.label}</span>
              {step.badge && <span className="film-step-badge">{step.badge}</span>}
            </button>
          );
        })}
      </div>
      <div className="film-stepper-actions">
        <div
          className="film-mode-switch"
          role="group"
          aria-label="机位模式"
          data-testid="pf-shooting-mode-switch"
        >
          <button
            type="button"
            className={`film-mode-btn${shootingMode === 'single' ? ' is-active' : ''}`}
            aria-pressed={shootingMode === 'single'}
            data-testid="pf-mode-single"
            onClick={() => onChangeShootingMode('single')}
          >
            省心单机位模式
          </button>
          <button
            type="button"
            className={`film-mode-btn${shootingMode === 'multi' ? ' is-active' : ''}`}
            aria-pressed={shootingMode === 'multi'}
            data-testid="pf-mode-multi"
            onClick={() => onChangeShootingMode('multi')}
          >
            导演多机位模式
          </button>
        </div>
        {canExportNle && onOpenNleExport && (
          <button
            type="button"
            className="btn btn-secondary sm"
            data-testid="pf-open-nle-export"
            onClick={onOpenNleExport}
          >
            导出 NLE 工程
          </button>
        )}
      </div>
    </div>
  );
}
