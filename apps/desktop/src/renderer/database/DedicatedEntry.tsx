/**
 * The page of an entry of a dedicated library (动作 / 表情 / 场景 / 对话). These keep their M08 domain
 * models, which are authored with their own services; this page reads the model that belongs to the
 * entry and shows it. Nothing is shown that the domain model does not hold.
 */
import type { LibraryEntryDetailDto } from '@hairuibo/ipc-contracts';
import type {
  Action,
  DialogueTimelineDTO,
  Expression,
  GlobalSceneTemplate,
} from '@hairuibo/shared-types';
import { useLoaded } from '../writing-desk/tabs/use-loaded';
import { auCodesOf } from '../characters/tabs/ExpressionTab';

export function Kv({
  pairs,
}: {
  readonly pairs: readonly (readonly [string, string | number | null | undefined])[];
}): React.ReactElement {
  const shown = pairs.filter(([, value]) => value !== null && value !== undefined && value !== '');
  if (shown.length === 0) return <span className="muted">—</span>;
  return (
    <div className="kvg">
      {shown.map(([label, value]) => (
        <div className={`kv${String(value).length > 28 ? ' wide' : ''}`} key={label}>
          <b>{label}</b>
          <span>{String(value)}</span>
        </div>
      ))}
    </div>
  );
}

function Section({
  title,
  children,
}: {
  readonly title: string;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <section className="dsec">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

const ENTRY_NOTE = '这是专业库条目的正式资料，由对应的专业服务维护。';

function ActionPage({ entryId }: { readonly entryId: string }): React.ReactElement {
  const { data, error } = useLoaded<Action | null>(async () => {
    const actions = await window.hairuiboAPI.listActions({});
    return actions.find((action) => action.entryId === entryId) ?? null;
  }, `action:${entryId}`);
  if (error !== null)
    return (
      <div className="pstate bad" role="alert">
        {error}
      </div>
    );
  if (data === null) return <span className="muted">没有找到这个动作的资料。</span>;
  return (
    <>
      <Section title="描述">
        <p style={{ lineHeight: 1.6 }}>{data.description ?? '—'}</p>
      </Section>
      <Section title="属性">
        <Kv
          pairs={[
            ['大类', data.category],
            ['部位', data.bodyRegion],
            ['模式', data.mode],
            ['涉及部位', data.bodyParts.length > 0 ? data.bodyParts.join('、') : null],
            ['情绪语境', data.emotionContext],
            ['Prompt 描述', data.promptDescription],
          ]}
        />
      </Section>
    </>
  );
}

function ExpressionPage({ entryId }: { readonly entryId: string }): React.ReactElement {
  const { data, error } = useLoaded<Expression | null>(async () => {
    const expressions = await window.hairuiboAPI.listExpressions({});
    return expressions.find((expression) => expression.entryId === entryId) ?? null;
  }, `expression:${entryId}`);
  if (error !== null)
    return (
      <div className="pstate bad" role="alert">
        {error}
      </div>
    );
  if (data === null) return <span className="muted">没有找到这个表情的资料。</span>;
  const codes = auCodesOf(data);
  return (
    <>
      <Section title="描述">
        <p style={{ lineHeight: 1.6 }}>{data.description ?? '—'}</p>
      </Section>
      <Section title="FACS 组成">
        {codes.length > 0 ? (
          <div className="chips">
            {codes.map((code) => (
              <span className="au" key={code}>{`AU${code}`}</span>
            ))}
          </div>
        ) : (
          <span className="muted">这个表情没有记录 FACS 组成。</span>
        )}
      </Section>
      <Section title="表现">
        <Kv
          pairs={[
            ['分类', data.category],
            ['模式', data.mode],
            ['面部区域', data.facialRegion],
            ['视线方向', data.gazeDirection],
            ['眨眼', data.blinkMode],
            ['嘴唇', data.lipsState],
            ['下颌', data.jawState],
            ['情绪语境', data.emotionContext],
            ['叙事语境', data.narrativeContext],
          ]}
        />
      </Section>
    </>
  );
}

function ScenePage({ entryId }: { readonly entryId: string }): React.ReactElement {
  const { data, error } = useLoaded<GlobalSceneTemplate | null>(async () => {
    const templates = await window.hairuiboAPI.listGlobalSceneTemplates({});
    return templates.find((template) => template.entryId === entryId) ?? null;
  }, `scene:${entryId}`);
  if (error !== null)
    return (
      <div className="pstate bad" role="alert">
        {error}
      </div>
    );
  if (data === null) return <span className="muted">没有找到这个场景模板的资料。</span>;
  return (
    <>
      <Section title="场景简介">
        <p style={{ lineHeight: 1.6 }}>{data.description ?? '—'}</p>
      </Section>
      <Section title="空间结构">
        <p style={{ lineHeight: 1.6 }}>{data.architecture ?? '—'}</p>
      </Section>
      <Section title="基础环境">
        <Kv
          pairs={[
            ['基础环境', data.baseEnvironmentJson],
            ['视觉特征', data.visualTraitsJson],
          ]}
        />
      </Section>
    </>
  );
}

function DialoguePage({ entryId }: { readonly entryId: string }): React.ReactElement {
  const { data, error } = useLoaded<DialogueTimelineDTO | null>(async () => {
    const found = await window.hairuiboAPI.getDialogueCaseByEntryId({ entryId });
    return found === null
      ? null
      : window.hairuiboAPI.getDialogueTimeline({ dialogueCaseId: found.id });
  }, `dialogue:${entryId}`);
  if (error !== null)
    return (
      <div className="pstate bad" role="alert">
        {error}
      </div>
    );
  if (data === null) return <span className="muted">没有找到这个对话案例的资料。</span>;
  const { dialogueCase: c } = data;
  const speaker = (slotId: string): string =>
    data.participantSlots.find((slot) => slot.slotId === slotId)?.label ?? slotId;
  return (
    <>
      <div className="note" style={{ marginBottom: 22 }}>
        <span>DialogueCase 是一整场完整对话，由多个 DialogueTurn 组成，不是孤立的一句台词。</span>
      </div>
      <Section title="案例概要">
        <Kv
          pairs={[
            ['Participant Slots', data.participantSlots.map((slot) => slot.label).join(' / ')],
            ['场景上下文', c.sceneContext],
            ['戏剧目标', c.dramaticGoal],
            ['冲突', c.conflict],
          ]}
        />
      </Section>
      <Section title="节奏与情感">
        <Kv
          pairs={[
            ['整体节奏', c.overallRhythm],
            ['情感弧线', c.emotionalArc],
            ['对话策略', c.dialogueStrategy],
          ]}
        />
      </Section>
      <Section title="表演与 Prompt 分析">
        <Kv
          pairs={[
            ['表演分析', c.performanceAnalysis],
            ['Prompt 分析', c.promptAnalysis],
          ]}
        />
      </Section>
      <Section title="DialogueTurn">
        {data.turns.length === 0 && <span className="muted">还没有对话回合。</span>}
        {data.turns.map((turn, index) => (
          <div className="turn" key={turn.id}>
            <div className="sp">
              <span className="tag solid">{String(index + 1).padStart(2, '0')}</span>
              {speaker(turn.speakerSlotId)}
              {turn.pause !== null && <span className="tag">停顿 {turn.pause}</span>}
            </div>
            <q>{turn.text}</q>
            <details>
              <summary>表演细节</summary>
              <Kv
                pairs={[
                  ['重音', turn.emphasis],
                  ['语气', turn.tone],
                  ['潜台词', turn.subtext],
                  ['意图', turn.intention],
                  ['眼神', turn.gaze],
                  ['呼吸', turn.breath],
                  ['表演备注', turn.performanceNote],
                ]}
              />
            </details>
          </div>
        ))}
      </Section>
      <Section title="独立分析 API">
        <p className="muted" style={{ fontSize: 13, marginBottom: 10 }}>
          对话库使用独立的 AI 分析 API，与 Prompt 生成 API
          相互独立。该分析尚未接入，所以这里不显示任何分析结果。
        </p>
        <button type="button" className="btn btn-secondary" disabled title="独立分析 API 尚未接入">
          查看分析结果
        </button>
      </Section>
    </>
  );
}

export function DedicatedEntryView({
  detail,
}: {
  readonly detail: LibraryEntryDetailDto;
}): React.ReactElement {
  return (
    <>
      <div className="note" style={{ marginBottom: 18 }}>
        <span>{ENTRY_NOTE}</span>
      </div>
      {detail.libraryKey === 'ACTION' && <ActionPage entryId={detail.id} />}
      {detail.libraryKey === 'EXPRESSION' && <ExpressionPage entryId={detail.id} />}
      {detail.libraryKey === 'SCENE' && <ScenePage entryId={detail.id} />}
      {detail.libraryKey === 'DIALOGUE' && <DialoguePage entryId={detail.id} />}
    </>
  );
}
