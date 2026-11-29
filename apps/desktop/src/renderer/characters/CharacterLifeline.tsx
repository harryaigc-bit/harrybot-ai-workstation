/**
 * 成长时间线: six life-stage columns from birth to old age (出生/婴幼 → 童年 → 少年 → 青年 → 中年 → 老年).
 * Looks are placed by ageLabel, life events by storyTimeLabel/exactDate. Items without a readable age stay
 * in the bottom unplaced strip instead of being guessed onto a stage.
 */
import type { CharacterState, CharacterTimelineEvent } from '@hairuibo/shared-types';
import { useFeedback } from '../shell/FeedbackProvider';
import { lookColor } from '../shell/look-color';
import { AssetMedia } from './AssetMedia';
import { assignments } from './CharacterLooks';
import { useCharacters } from './CharactersProvider';
import { useStateAssets } from './use-state-assets';

export interface LifeStageSpec {
  id: string;
  label: string;
  range: string;
  from: number;
  to: number;
  defaultAge: string;
  defaultTime: string;
}

export const LIFE_STAGES: readonly LifeStageSpec[] = [
  { id: 'infant', label: '出生 / 婴幼', range: '0–3岁', from: 0, to: 3, defaultAge: '1岁', defaultTime: '婴幼' },
  { id: 'child', label: '童年', range: '4–12岁', from: 4, to: 12, defaultAge: '8岁', defaultTime: '童年' },
  { id: 'teen', label: '少年', range: '13–17岁', from: 13, to: 17, defaultAge: '15岁', defaultTime: '少年' },
  { id: 'youth', label: '青年', range: '18–35岁', from: 18, to: 35, defaultAge: '25岁', defaultTime: '青年' },
  { id: 'middle', label: '中年', range: '36–59岁', from: 36, to: 59, defaultAge: '45岁', defaultTime: '中年' },
  { id: 'elder', label: '老年', range: '60岁+', from: 60, to: Infinity, defaultAge: '70岁', defaultTime: '老年' },
];

export const EVENT_TYPE_LABELS: Readonly<Record<string, string>> = {
  AGE: '年龄',
  LIFE_EVENT: '经历',
  INJURY: '伤病',
  TRANSFORMATION: '转变',
  CAREER: '事业',
  RELATIONSHIP: '关系',
  CUSTOM: '自定义',
  BACKSTORY: '前史',
  STORY_EVENT: '剧情',
  TURNING_POINT: '转折',
  CLIMAX: '高潮',
  RESOLUTION: '结局',
  MILESTONE: '里程碑',
  CONFLICT: '冲突',
  EPILOGUE: '尾声',
};

export type EventTone = 'backstory' | 'turning' | 'climax' | 'resolution' | 'story';

export function eventTypeTone(eventType: string): EventTone {
  switch (eventType) {
    case 'BACKSTORY':
    case 'AGE':
      return 'backstory';
    case 'TURNING_POINT':
    case 'TRANSFORMATION':
    case 'INJURY':
    case 'CONFLICT':
      return 'turning';
    case 'CLIMAX':
      return 'climax';
    case 'RESOLUTION':
    case 'EPILOGUE':
      return 'resolution';
    default:
      return 'story';
  }
}

const STAGE_WORDS: readonly [RegExp, number][] = [
  [/出生|诞生|降生|呱呱坠地/u, 0],
  [/婴儿|襁褓/u, 0.5],
  [/幼年|幼儿|幼时/u, 4],
  [/童年|儿时|小时候|小学/u, 9],
  [/少年|初中|中学/u, 14],
  [/高中/u, 16],
  [/大学/u, 20],
  [/青年|青春/u, 25],
  [/成年/u, 30],
  [/中年/u, 45],
  [/老年|晚年|暮年/u, 72],
];

const CN: Record<string, number> = {
  零: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

function chineseNumber(text: string): number | null {
  if (!/^[零一二两三四五六七八九十]+$/u.test(text)) return null;
  if (!text.includes('十')) return text.length === 1 ? (CN[text] ?? null) : null;
  const [tens, ones] = text.split('十');
  return (tens ? (CN[tens] ?? 0) : 1) * 10 + (ones ? (CN[ones] ?? 0) : 0);
}

export interface AgeReading {
  age: number;
  approx: boolean;
}

export function readAge(
  labels: readonly (string | null | undefined)[],
  birthYear: number | null,
): AgeReading | null {
  for (const raw of labels) {
    const label = raw?.trim();
    if (!label) continue;
    const digits = /(\d+(?:\.\d+)?)\s*(多|来|余)?\s*[岁歲]/u.exec(label);
    if (digits) return { age: Number(digits[1]), approx: Boolean(digits[2]) };
    const chinese = /([零一二两三四五六七八九十]+)\s*(多|来|余)?\s*[岁歲]/u.exec(label);
    const cn = chinese?.[1] ? chineseNumber(chinese[1]) : null;
    if (cn !== null) return { age: cn, approx: Boolean(chinese?.[2]) };
    const year = /(1[89]\d{2}|20\d{2})/u.exec(label);
    if (year && birthYear !== null && Number(year[1]) >= birthYear)
      return { age: Number(year[1]) - birthYear, approx: false };
    for (const [pattern, age] of STAGE_WORDS) if (pattern.test(label)) return { age, approx: true };
  }
  return null;
}

function stageForAge(age: number): LifeStageSpec {
  const rounded = Math.max(0, Math.floor(age));
  return (
    LIFE_STAGES.find((stage) => rounded >= stage.from && rounded <= stage.to) ??
    LIFE_STAGES[LIFE_STAGES.length - 1]!
  );
}

function StageLookItem({
  state,
  isDefault,
  isCurrent,
  ageText,
  onSelect,
}: {
  state: CharacterState;
  isDefault: boolean;
  isCurrent: boolean;
  ageText: string;
  onSelect: () => void;
}): React.ReactElement {
  const c = useCharacters();
  const assets = useStateAssets(c.projectId, state.id, c.trackSave);
  const face = assets.bySlot('FACE_CLOSEUP');
  const sheet = assets.bySlot('TURNAROUND');
  const color = lookColor(state.id, isDefault);
  return (
    <button
      type="button"
      className={`lifeline-look-item${isCurrent ? ' is-current' : ''}`}
      title={`${state.name} · ${ageText}`}
      onClick={onSelect}
    >
      <span className="lifeline-look-thumb" style={{ boxShadow: `0 0 0 1.5px ${color}` }}>
        {face || sheet ? (
          <AssetMedia projectId={c.projectId} asset={face ?? sheet} label={state.name} />
        ) : (
          <b style={{ color }}>{state.name.slice(0, 1)}</b>
        )}
      </span>
      <span className="lifeline-look-name">{state.name}</span>
      <small>{ageText}</small>
    </button>
  );
}

export function CharacterLifeline({
  events,
  scriptStateIds,
  onEditEvent,
  onAddEventAtStage,
  onEditLook,
  onCreateLookAtStage,
}: {
  events: readonly CharacterTimelineEvent[];
  scriptStateIds?: ReadonlySet<string>;
  onEditEvent: (event: CharacterTimelineEvent) => void;
  onAddEventAtStage: (stage: LifeStageSpec) => void;
  onEditLook: (state: CharacterState) => void;
  onCreateLookAtStage: (stage: LifeStageSpec) => void;
}): React.ReactElement | null {
  const c = useCharacters();
  const { showMenu } = useFeedback();
  const character = c.character;
  if (!character) return null;

  const defaultId = character.defaultStateId;
  const base = c.states.find((item) => item.id === defaultId);
  const birthYear = (() => {
    const match = /(1[89]\d{2}|20\d{2})/u.exec(base?.birthDateOverride ?? '');
    return match ? Number(match[1]) : null;
  })();

  const looksByStage = new Map<
    string,
    { state: CharacterState; age: AgeReading; inScript: boolean }[]
  >();
  const eventsByStage = new Map<
    string,
    { event: CharacterTimelineEvent; age: AgeReading }[]
  >();
  const scriptStages = new Set<string>();
  const unplacedLooks: CharacterState[] = [];
  const unplacedEvents: CharacterTimelineEvent[] = [];

  for (const state of c.states) {
    const age = readAge([state.ageLabel, state.name], birthYear);
    if (!age) {
      unplacedLooks.push(state);
      continue;
    }
    const stage = stageForAge(age.age);
    const inScript = scriptStateIds
      ? scriptStateIds.has(state.id)
      : state.id === defaultId || assignments(state).length > 0;
    if (inScript) scriptStages.add(stage.id);
    const list = looksByStage.get(stage.id) ?? [];
    list.push({ state, age, inScript });
    looksByStage.set(stage.id, list);
  }

  for (const event of events) {
    const age = readAge([event.storyTimeLabel, event.exactDate, event.title], birthYear);
    if (!age) {
      unplacedEvents.push(event);
      continue;
    }
    const stage = stageForAge(age.age);
    const list = eventsByStage.get(stage.id) ?? [];
    list.push({ event, age });
    eventsByStage.set(stage.id, list);
  }

  for (const list of looksByStage.values()) list.sort((a, b) => a.age.age - b.age.age);
  for (const list of eventsByStage.values())
    list.sort((a, b) => a.age.age - b.age.age || a.event.orderIndex - b.event.orderIndex);

  const ageText = (age: AgeReading): string => `${age.approx ? '约' : ''}${age.age}岁`;

  const openStageMenu = (
    event: React.MouseEvent<HTMLButtonElement>,
    stage: LifeStageSpec,
  ): void => {
    const rect = event.currentTarget.getBoundingClientRect();
    showMenu(Math.round(rect.left), Math.round(rect.bottom + 6), [
      {
        label: `新增经历节点（${stage.label}）`,
        disabled: c.readOnly,
        run: () => onAddEventAtStage(stage),
      },
      {
        label: `新增形象（${stage.label}）`,
        disabled: c.readOnly,
        run: () => onCreateLookAtStage(stage),
      },
    ]);
  };

  return (
    <div className="lifeline" data-od-id="character-lifeline">
      <div className="lifeline-stages-scroll">
        <div className="lifeline-stages-grid">
          {LIFE_STAGES.map((stage, index) => {
            const stageLooks = looksByStage.get(stage.id) ?? [];
            const stageEvents = eventsByStage.get(stage.id) ?? [];
            const hasItems = stageLooks.length > 0 || stageEvents.length > 0;
            const hasScript = scriptStages.has(stage.id);
            return (
              <section
                key={stage.id}
                className={`lifeline-stage${hasItems ? ' has-items' : ''}${hasScript ? ' is-script' : ''}`}
              >
                <div className="lifeline-rail-stop" aria-hidden="true">
                  {index > 0 && <span className="lifeline-rail-line is-left" />}
                  <i className="lifeline-rail-dot" />
                  {index < LIFE_STAGES.length - 1 && <span className="lifeline-rail-line is-right" />}
                </div>
                <header className="lifeline-stage-head">
                  <div className="lifeline-stage-title">
                    <strong>{stage.label}</strong>
                    {hasScript && <span className="lifeline-script-tag">剧中</span>}
                  </div>
                  <small>
                    {stage.range}
                    {index === 0 && birthYear ? ` · ${birthYear}年生` : ''}
                  </small>
                </header>
                <div className="lifeline-stage-body">
                  {!hasItems && <span className="lifeline-stage-empty">—</span>}
                  {stageLooks.map(({ state, age }) => (
                    <StageLookItem
                      key={state.id}
                      state={state}
                      isDefault={state.id === defaultId}
                      isCurrent={c.state?.id === state.id}
                      ageText={ageText(age)}
                      onSelect={() => c.selectState(state.id)}
                    />
                  ))}
                  {stageEvents.map(({ event, age }) => (
                    <button
                      key={event.id}
                      type="button"
                      className="lifeline-event-item"
                      title={`${event.title}（${event.storyTimeLabel || ageText(age)}）`}
                      disabled={c.readOnly}
                      onClick={() => onEditEvent(event)}
                    >
                      <span className="lifeline-event-meta">
                        <span>{event.storyTimeLabel || ageText(age)}</span>
                        <em className={`tone-${eventTypeTone(event.eventType)}`}>
                          {EVENT_TYPE_LABELS[event.eventType] ?? event.eventType}
                        </em>
                      </span>
                      <b>{event.title}</b>
                    </button>
                  ))}
                </div>
                <footer className="lifeline-stage-foot">
                  <button
                    type="button"
                    className="lifeline-stage-add"
                    disabled={c.readOnly}
                    aria-label={`在${stage.label}添加`}
                    onClick={(event) => openStageMenu(event, stage)}
                  >
                    ＋ 添加
                  </button>
                </footer>
              </section>
            );
          })}
        </div>
      </div>
      {(unplacedLooks.length > 0 || unplacedEvents.length > 0) && (
        <div className="lifeline-unplaced">
          <span>未标注年龄</span>
          {unplacedLooks.map((state) => (
            <button
              key={state.id}
              type="button"
              className="lifeline-chip"
              title={`编辑「${state.name}」补充年龄`}
              disabled={c.readOnly}
              onClick={() => onEditLook(state)}
            >
              <i style={{ background: lookColor(state.id, state.id === defaultId) }} />
              {state.name}
            </button>
          ))}
          {unplacedEvents.map((event) => (
            <button
              key={event.id}
              type="button"
              className="lifeline-chip is-event"
              disabled={c.readOnly}
              onClick={() => onEditEvent(event)}
            >
              {event.title}
            </button>
          ))}
        </div>
      )}
      {events.length === 0 && <div className="lifeline-foot-empty">暂无经历节点</div>}
    </div>
  );
}
