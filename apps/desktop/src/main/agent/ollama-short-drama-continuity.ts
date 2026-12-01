import type { ScriptBlock } from '@hairuibo/screenplay-engine';
import { z } from 'zod';
import { AgentError } from './contracts';
import type { OllamaClient, OllamaMessage } from './ollama-client';
import { spokenWords, type DraftBlock } from './ollama-screenplay-format';
import { writingRevision } from './writing-tools';

export const repeatedDialogueCode = 'OLLAMA_SHORT_DRAMA_REPEATED_DIALOGUE';
export const repeatedActionCode = 'OLLAMA_SHORT_DRAMA_REPEATED_ACTION';

const normalize = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}\s]/gu, '');

function phrases(text: string | undefined, minimum: number): string[] {
  return text ? [text, ...text.split(/[。！？!?；;，,\n]/u)].map(normalize).filter((part) => part.length >= minimum) : [];
}

function reusedLine(
  body: readonly DraftBlock[], otherScenes: readonly DraftBlock[],
  extract: (block: DraftBlock) => string | undefined, minimum: number,
): number {
  const earlier = new Set(otherScenes.flatMap((block) => phrases(extract(block), minimum)));
  const longer = [...earlier].filter((part) => part.length >= 12);
  return body.findIndex((block) => phrases(extract(block), minimum).some((part) =>
    earlier.has(part) || (part.length >= 12 && longer.some((prior) =>
      Math.min(part.length, prior.length) / Math.max(part.length, prior.length) >= 0.8 &&
      (part.includes(prior) || prior.includes(part))))));
}

/** Compare spoken text across scenes, ignoring the speaker, delivery cues, and punctuation. */
export function assertFreshShortDramaDialogue(body: readonly DraftBlock[], otherScenes: readonly DraftBlock[]): void {
  const index = reusedLine(body, otherScenes, spokenWords, 6);
  if (index >= 0) throw new AgentError(repeatedDialogueCode,
    '本场第 ' + (index + 1) + ' 行复用了别场对白。请写新的反应、信息或行动。');
}

export function assertFreshShortDramaActions(body: readonly DraftBlock[], priorScenes: readonly DraftBlock[]): void {
  const index = reusedLine(body, priorScenes, (block) => {
    if (block.type !== 'ACTION' || !block.text.includes('△')) return undefined;
    return block.text.replace(/〖[^〗]*〗|【[^】]*】/gu, '').replace(/^\s*△\s*/u, '');
  }, 10);
  if (index >= 0) throw new AgentError(repeatedActionCode,
    '本场第 ' + (index + 1) + ' 行重演了已经发生的动作。请从前场行动结果出发，写本场的新动作。');
}

type SceneOutline = { number: string; title: string | null; summary: string | null; purpose: string | null };
const sceneBriefsSchema = z.object({
  style: z.string().trim().max(320),
  scenes: z.array(z.object({ number: z.string(), direction: z.string().trim().max(500) }).strict()),
}).strict();

/** Assign episode-level instructions to their scenes before the prose model sees a writing prompt. */
export async function planShortDramaSceneBriefs(
  client: OllamaClient, model: string, request: string, scenes: readonly SceneOutline[], signal: AbortSignal,
) {
  const prompt: OllamaMessage[] = [{
    role: 'system',
    content: '把用户的整集需求分派到已有场次，只做分派，绝不写正文，也不向大纲添加新剧情。返回 JSON：style 只写所有场共用的文风、对白长短等要求，不得写人名、道具或事件；scenes 为每场一项，number 原样照抄。direction 只写用户对这一场补充的动作、信息或结尾，属于前场的事件不要在本场再次安排，后场的新发现不得移到前场。若用户没有给某场补充剧情，填空字符串。各场次原有剧情由大纲提供。',
  }, { role: 'user', content: JSON.stringify({ request, scenes }) }];
  const format = {
    type: 'object', additionalProperties: false, required: ['style', 'scenes'],
    properties: {
      style: { type: 'string' },
      scenes: { type: 'array', minItems: scenes.length, maxItems: scenes.length, items: {
        type: 'object', additionalProperties: false, required: ['number', 'direction'],
        properties: { number: { type: 'string' }, direction: { type: 'string' } },
      } },
    },
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const reply = await client.chat(model, prompt, [], signal, format);
    try {
      const result = sceneBriefsSchema.parse(JSON.parse(reply.content));
      const directions = new Map(result.scenes.map(({ number, direction }) => [number, direction]));
      if (result.scenes.length === scenes.length && scenes.every(({ number }) => directions.has(number)))
        return { style: result.style, directions };
    } catch { /* Give the model one chance to return a complete, well-formed plan. */ }
    prompt.splice(2, prompt.length, {
      role: 'user', content: '请按给出的 number 逐场返回，且每场只返回一项。没有补充就写空方向。',
    });
  }
  throw new AgentError('OLLAMA_SHORT_DRAMA_PLAN_INVALID', '没能把整集要求分到对应场次，剧本尚未写入。');
}

const sceneRevision = (blocks: readonly DraftBlock[]) => writingRevision(blocks.map(({ type, text }) => [type, text]));

export function shortDramaSceneMetadata(state: string, blocks: readonly DraftBlock[]): string {
  return JSON.stringify({ ollamaShortDrama: { state, revision: sceneRevision(blocks) } });
}

export function savedShortDramaState(blocks: readonly ScriptBlock[]): string | undefined {
  const metadata = blocks.find((block) => block.type === 'SCENE_HEADING')?.metadataJson;
  if (!metadata) return undefined;
  try {
    const { ollamaShortDrama } = JSON.parse(metadata) as {
      ollamaShortDrama?: { state?: string; revision?: string };
    };
    if (typeof ollamaShortDrama?.state === 'string' && ollamaShortDrama.revision === sceneRevision(blocks))
      return ollamaShortDrama.state.slice(0, 320);
  } catch { /* Older or edited screenplay blocks can have no usable continuation metadata. */ }
  return undefined;
}

export function shortDramaEndState(state: string, body: readonly DraftBlock[], knownActors: ReadonlySet<string>): string {
  const castLine = body.find((block) => block.type === 'NOTE' && block.text.startsWith('出场人物：'))?.text;
  const cast = new Set(castLine?.slice('出场人物：'.length).split('，') ?? []);
  const absent = [...knownActors].filter((name) => !cast.has(name));
  const grounded = state.split(/(?<=[，。；！？])/u)
    .filter((clause) => !absent.some((name) => clause.includes(name))).join('').trim().replace(/[，；]+$/u, '。');
  return (grounded || lastShortDramaActions(body).join('；')).slice(0, 320);
}

export function lastShortDramaActions(blocks: readonly DraftBlock[]): string[] {
  return blocks.flatMap((block) => {
    if (block.type !== 'ACTION' || spokenWords(block)) return [];
    return block.text.split(/\r?\n/u).filter((line) => line.includes('△'))
      .map((line) => line.replace(/〖[^〗]*〗|【[^】]*】|“[^”]*”|「[^」]*」/gu, '').replace(/^\s*△\s*/u, '').trim())
      .filter(Boolean);
  }).slice(-3).map((line) => line.slice(0, 160));
}
