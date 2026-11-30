/**
 * 数据库命中: shows every sourced entry the generation receives for the current brief / script scene:
 *   1. Character signature behaviors (触发词 / 常驻习惯)
 *   2. Active work library entries (`数据库 › 作品集`)
 *   3. Global custom actions & expressions (`通用总库`)
 *   4. Built-in Reference Library hits (`referenceLibrary.BRIEF_HITS`)
 */
import { useEffect, useState } from 'react';
import type { ReferenceBriefHits, ReferenceTable } from '@hairuibo/ipc-contracts';
import { promptScriptScenes } from '@hairuibo/prompt-domain';
import {
  matchCharacterBehaviorsInText,
  type CharacterBehaviorScriptSceneSummary,
} from '@hairuibo/shared-types';
import {
  effectiveBehaviorsForEntry,
  loadProjectCharacterBehaviors,
} from '../characters/behavior-lookup';
import { LIBRARY_BY_KEY } from '../database/library-meta';
import { usePrompt } from './PromptProvider';

const libraryName = (key: string): string =>
  LIBRARY_BY_KEY.get(key as Parameters<typeof LIBRARY_BY_KEY.get>[0])?.name ?? key;

const UNAVAILABLE: ReferenceBriefHits = { available: false, packageVersion: null, hits: [] };

interface CustomHit {
  readonly id: string;
  readonly category: 'behavior' | 'work' | 'global';
  readonly label: string;
  readonly sourceTag: string;
  readonly tooltip: string;
}

export function BriefLibraryHits({
  onCountChange,
}: {
  readonly onCountChange?: (count: number) => void;
} = {}): React.ReactElement | null {
  const { state } = usePrompt();
  const [hits, setHits] = useState<ReferenceBriefHits | null>(null);
  const [customHits, setCustomHits] = useState<readonly CustomHit[]>([]);
  const [scriptBody, setScriptBody] = useState('');
  const [scriptScenes, setScriptScenes] = useState<readonly CharacterBehaviorScriptSceneSummary[]>(
    [],
  );
  const draft = state.draft;
  const projectId = state.project?.projectId ?? '';
  const directionOrText =
    draft === null
      ? ''
      : draft.input.kind === 'SCRIPT'
        ? (draft.input.direction ?? '')
        : draft.input.text;
  const scriptId = draft?.selection.scriptId ?? '';
  const sceneHeadingBlockId =
    draft?.input.kind === 'SCRIPT' ? (draft.input.sceneHeadingBlockId ?? '') : '';
  const storyId = draft?.selection.storyId ?? '';
  const selectedCharactersKey = JSON.stringify(
    draft?.selection.characters.map((c) => ({
      characterId: c.characterId,
      stateId: c.stateId ?? '',
    })) ?? [],
  );
  const creativeProfile = draft?.configuration.creativeProfile ?? 'MOVIE';
  const refsKey = JSON.stringify(draft?.selection.libraryRefs ?? []);

  // Load selected scene text when in SCRIPT mode so triggers inside the screenplay itself are visible immediately.
  useEffect(() => {
    if (draft?.input.kind !== 'SCRIPT' || !scriptId || !projectId) {
      setScriptBody('');
      setScriptScenes([]);
      return;
    }
    const existingText = state.view?.state.context?.script?.parsed.sourceText;
    const api = window.hairuiboAPI as
      | (typeof window.hairuiboAPI & {
          getScriptDocument?: (req: {
            projectId: string;
            documentId: string;
          }) => Promise<{ blocks: { id: string; index: number; type: string; text: string; sceneId?: string | null }[] }>;
        })
      | undefined;
    if (typeof api?.getScriptDocument !== 'function') {
      if (
        existingText &&
        state.view?.state.input.kind === 'SCRIPT' &&
        (state.view.state.input.sceneHeadingBlockId ?? '') === sceneHeadingBlockId
      ) {
        setScriptBody(existingText);
      } else {
        setScriptBody('');
      }
      setScriptScenes([]);
      return;
    }
    let alive = true;
    void api
      .getScriptDocument({ projectId, documentId: scriptId })
      .then((doc) => {
        if (!alive) return;
        const parsedScenes = promptScriptScenes(doc.blocks as never);
        setScriptScenes(
          parsedScenes.map((item) => ({
            scriptId,
            headingBlockId: item.headingBlockId,
            title: item.title,
          })),
        );
        const scene = sceneHeadingBlockId
          ? parsedScenes.find((s) => s.headingBlockId === sceneHeadingBlockId)
          : undefined;
        setScriptBody(
          scene?.text ??
            [...doc.blocks]
              .sort((a, b) => a.index - b.index)
              .map((b) => b.text)
              .join('\n'),
        );
      })
      .catch(() => {
        if (alive) {
          setScriptBody('');
          setScriptScenes([]);
        }
      });
    return () => {
      alive = false;
    };
  }, [
    draft?.input.kind,
    projectId,
    scriptId,
    sceneHeadingBlockId,
    state.view?.state.context?.script?.parsed.sourceText,
    state.view?.state.input,
  ]);

  const combinedText = [scriptBody, directionOrText].filter(Boolean).join('\n');

  // Built-in reference library retrieval (debounced)
  useEffect(() => {
    const api = window.hairuiboAPI?.referenceLibrary as
      | (typeof window.hairuiboAPI.referenceLibrary & { BRIEF_HITS?: unknown })
      | undefined;
    if (typeof api?.BRIEF_HITS !== 'function') return undefined;
    let alive = true;
    const refs = JSON.parse(refsKey) as { table: ReferenceTable; id: number }[];
    const timer = window.setTimeout(() => {
      window.hairuiboAPI.referenceLibrary
        .BRIEF_HITS({
          brief: combinedText.slice(0, 4000),
          creativeProfile,
          ...(storyId ? { storyId } : {}),
          ...(refs.length ? { refs } : {}),
        })
        .then((answer) => {
          if (alive) setHits(answer);
        })
        .catch(() => {
          if (alive) setHits(UNAVAILABLE);
        });
    }, 400);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [combinedText, refsKey, creativeProfile, storyId]);

  // Live hits from Character Behaviors + Work Library + Global Custom Library (debounced)
  useEffect(() => {
    if (!projectId || !combinedText.trim()) {
      setCustomHits([]);
      return undefined;
    }
    let alive = true;
    const selectedChars = JSON.parse(selectedCharactersKey) as {
      characterId: string;
      stateId: string;
    }[];
    const selectedCharIds = selectedChars.map((item) => item.characterId);
    const stateIdByCharacter: Record<string, string> = {};
    for (const item of selectedChars) {
      if (item.stateId) stateIdByCharacter[item.characterId] = item.stateId;
    }
    const activeScene =
      draft?.input.kind === 'SCRIPT' && scriptId && sceneHeadingBlockId
        ? { scriptId, headingBlockId: sceneHeadingBlockId }
        : undefined;
    const timer = window.setTimeout(() => {
      void (async () => {
        const next: CustomHit[] = [];
        const lower = combinedText.toLowerCase();

        // 1. Character signature behaviors resolved for selected look / scene timeline
        const charEntries = await loadProjectCharacterBehaviors(projectId);
        for (const entry of charEntries) {
          const isExplicit = selectedCharIds.includes(entry.character.id);
          const nameMentioned =
            entry.character.name.trim().length > 0 &&
            lower.includes(entry.character.name.trim().toLowerCase());
          if (selectedCharIds.length > 0 && !isExplicit && !nameMentioned) continue;
          if (selectedCharIds.length === 0 && !nameMentioned) continue;

          const effectiveBehaviors = effectiveBehaviorsForEntry(entry, {
            stateIdByCharacter,
            ...(activeScene ? { activeScene, scriptScenes } : {}),
          });
          const matched = matchCharacterBehaviorsInText(combinedText, effectiveBehaviors, {
            includeAlwaysActive: true,
          });
          for (const hit of matched) {
            const targetName = hit.behavior.targetStateId
              ? entry.states.find((s) => s.id === hit.behavior.targetStateId)?.name
              : undefined;
            next.push({
              id: `beh:${entry.character.id}:${hit.behavior.id}`,
              category: 'behavior',
              label: `${entry.character.name} · ${hit.behavior.name}`,
              sourceTag: targetName
                ? `特征行为 · → ${targetName}`
                : hit.via === 'alwaysActive'
                  ? '特征行为 · 常驻'
                  : `特征行为 · 触发词：${hit.matched}`,
              tooltip: `${hit.behavior.videoPrompt}`,
            });
          }
        }

        // 2. Work Library entries (`数据库 › 作品集`)
        const api = window.hairuiboAPI as
          | (typeof window.hairuiboAPI & {
              listWorkEntries?: typeof window.hairuiboAPI.listWorkEntries;
              listActions?: typeof window.hairuiboAPI.listActions;
              listExpressions?: typeof window.hairuiboAPI.listExpressions;
            })
          | undefined;
        const seenNames = new Set<string>();
        if (storyId && typeof api?.listWorkEntries === 'function') {
          try {
            const lists = await Promise.all(
              (['ACTION', 'EXPRESSION', 'PROP', 'COSTUME', 'SCENE'] as const).map(
                async (libraryKey) => ({
                  libraryKey,
                  res: await api.listWorkEntries!({ projectId, workId: storyId, libraryKey, limit: 100 }),
                }),
              ),
            );
            for (const { libraryKey, res } of lists) {
              for (const row of res.entries) {
                const triggers = [
                  row.name,
                  ...row.tags,
                  ...(row.fields['triggers']?.split(/[,，、;；\s]+/u) ?? []),
                ]
                  .map((s) => s.trim())
                  .filter((s) => Array.from(s).length >= 2);
                const hit = triggers.find((t) => lower.includes(t.toLowerCase()));
                if (!hit) continue;
                seenNames.add(`${libraryKey}:${row.name.trim().toLowerCase()}`);
                next.push({
                  id: `work:${row.id}`,
                  category: 'work',
                  label: row.name,
                  sourceTag: `${libraryName(libraryKey)}（本作品库）`,
                  tooltip: `匹配词：${hit}`,
                });
              }
            }
          } catch {
            // Optional live preview failure never blocks prompt editing
          }
        }

        // 3. Global Custom Actions & Expressions (`通用总库`)
        if (typeof api?.listActions === 'function' && typeof api?.listExpressions === 'function') {
          try {
            const [actions, expressions] = await Promise.all([
              api.listActions({}),
              api.listExpressions({}),
            ]);
            for (const act of actions) {
              if (act.isBuiltIn === 1) continue;
              const nm = act.name.trim();
              if (Array.from(nm).length < 2 || seenNames.has(`ACTION:${nm.toLowerCase()}`))
                continue;
              if (lower.includes(nm.toLowerCase())) {
                next.push({
                  id: `glob-act:${act.id}`,
                  category: 'global',
                  label: nm,
                  sourceTag: '动作库（通用总库）',
                  tooltip: act.promptDescription ?? act.description ?? nm,
                });
              }
            }
            for (const expr of expressions) {
              if (expr.isBuiltIn === 1) continue;
              const nm = expr.name.trim();
              if (Array.from(nm).length < 2 || seenNames.has(`EXPRESSION:${nm.toLowerCase()}`))
                continue;
              if (lower.includes(nm.toLowerCase())) {
                next.push({
                  id: `glob-expr:${expr.id}`,
                  category: 'global',
                  label: nm,
                  sourceTag: '表情库（通用总库）',
                  tooltip: expr.promptDescription ?? expr.description ?? nm,
                });
              }
            }
          } catch {
            // Optional live preview
          }
        }

        if (alive) setCustomHits(next);
      })();
    }, 350);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [
    projectId,
    storyId,
    combinedText,
    selectedCharactersKey,
    draft?.input.kind,
    scriptId,
    sceneHeadingBlockId,
    scriptScenes,
  ]);

  const builtinCount = hits?.available ? hits.hits.length : 0;
  const count = draft === null ? 0 : builtinCount + customHits.length;

  useEffect(() => {
    if (draft !== null) onCountChange?.(count);
  }, [draft, count, onCountChange]);

  if (draft === null) return null;
  return (
    <div className="dbhits" data-od-id="brief-library-hits">
      <div className="dbhits-h">
        <b>数据库命中</b>
        {count > 0 && <span className="dbhits-count">{count} 条</span>}
      </div>
      <div className="dbhits-body" aria-label="数据库命中">
        {customHits.map((hit) => (
          <span
            key={hit.id}
            className={`tag brief-hit brief-hit-${hit.category}`}
            data-od-id={`brief-hit-${hit.id}`}
            title={hit.tooltip}
          >
            {hit.label}
            <span className="muted"> · {hit.sourceTag}</span>
          </span>
        ))}
        {hits === null && customHits.length === 0 ? null : hits &&
          !hits.available &&
          customHits.length === 0 ? (
          <span className="muted">资料库未连接，生成时不会引用数据库内容。</span>
        ) : count === 0 ? (
          <span className="muted">
            {combinedText.trim()
              ? '暂未命中资料库条目'
              : '填写创作需求后，这里显示会被引用的资料库与角色特征条目'}
          </span>
        ) : (
          (hits?.available ? hits.hits : []).map((hit) => (
            <span
              key={`${hit.table}:${hit.id}`}
              className="tag brief-hit"
              data-od-id={`brief-hit-${hit.table}-${hit.id}`}
              title={`${libraryName(hit.library)} · 依据：${hit.matched}`}
            >
              {hit.title}
              <span className="muted"> · {libraryName(hit.library)}</span>
            </span>
          ))
        )}
      </div>
    </div>
  );
}
