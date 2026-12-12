import type { ScriptBlock } from '@hairuibo/screenplay-engine';
import type { OutlineTree } from '@hairuibo/story-engine';
import { HairuiboError, SCRIPT_ERROR_CODES } from '@hairuibo/error-codes';
type ExportBlock = Pick<ScriptBlock, 'type' | 'text' | 'sceneId' | 'index'>;
type SceneNumber = { episode: number; scene: number; label: string };
type Scene = { heading: string; number: number; cast: Set<string>; lines: string[] };
const digits = '零一二三四五六七八九';
const units = ['', '十', '百', '千'];
export function chineseNumber(value: number): string {
  return [...String(value)]
    .map((digit, index, all) => digit === '0' ? '零' : digits.charAt(Number(digit)) + (units[all.length - index - 1] ?? ''))
    .join('')
    .replace(/零+/gu, '零')
    .replace(/零$/u, '')
    .replace(/^一十/u, '十');
}
export function episodeNumber(value: string): number {
  if (/^\d+$/u.test(value)) return Number(value);
  let count = 0;
  let digit = 0;
  for (const letter of value) {
    if (letter === '两') digit = 2;
    else if (digits.includes(letter)) digit = digits.indexOf(letter);
    else {
      const place = units.indexOf(letter);
      if (place > 0) count += (digit || 1) * 10 ** place;
      digit = 0;
    }
  }
  return count + digit;
}
const episodeHeading = /^(?:第\s*([\d零一二三四五六七八九十百千两]+)\s*集(?:\s*(?:[：:・·]|[-—]+).*)?|EP(?:ISODE)?\s*(\d+))[。.]?$/iu;
const numberedScene = /^(\d+)\s*[-－—–]\s*(\d+)(?!\d)\s*[.、:：-]?\s*(.*)$/u;
const episodeEnding = /^[（(【〖]?\s*(?:本集完|本集结束|未完待续|To be continued)\s*[）)】〗]?[。.!！…]*$/iu;
const productionLabel =
  /^(?:[【〖]\s*)?(?:场景需求|道具需求|美术需求|服装需求|素材绑定|资产绑定|分镜(?:号|编号|设计)?|镜头号|机位(?:参数)?|运镜(?:指令)?|摄影机(?:指令)?|景别|焦距|时长|秒数|运营批注|版本号?|水印|制作备注)(?:\s*[：:]|\s*[】〗])/u;
const productionFlag = /〖(?:[^〗]*?爽点|[^〗]*?运营批注|分镜[^〗]*|(?:机位|景别|焦距|时长|秒数|水印|版本)[：:][^〗]*)〗/gu;
const speakerLine = /^([^：:（）()\n【】〖〗]{1,32}?)\s*(?:[（(]([^（）()\n]*)[）)])?\s*[：:]\s*(.+)$/u;
const castLine = /^(?:出场人物|人物)[：:]\s*(.*)$/u;
function compactHeading(value: string): string {
  return value
    .replace(/^【场景\s*\d*】\s*/u, '')
    .replace(/^场景\s*\d+\s*[：:、]?\s*/u, '')
    .replace(/^场\s*\d+\s*[·：:、]\s*/u, '')
    .replace(/^\d+[.)、]\s*/u, '')
    .replace(/^INT\.?\s*/iu, '')
    .replace(/^EXT\.?\s*/iu, '')
    .replace(/\bNIGHT\b/giu, '夜')
    .replace(/\bDAY\b/giu, '日')
    .replace(/\s+[-–—]\s+(?=[日夜])/gu, '')
    .replace(/[\s|｜]/gu, '')
    .replace(/[。．.]+$/u, '');
}
function headingLabel(value: string): string {
  const location = compactHeading(value);
  if (/\bINT(?:\.|\s)/iu.test(value) && !/[内外]$/u.test(location)) return location + '内';
  if (/\bEXT(?:\.|\s)/iu.test(value) && !/[内外]$/u.test(location)) return location + '外';
  return location;
}
export const sceneHeadingFormat = /^\d+-\d+[^\d].*(?:日|夜|晨|午|黄昏|傍晚|清晨|黎明)[内外]$/u;
function actingState(value: string): string {
  return value.split(/[，,；;、]/u)
    .filter((part) => !/镜头|运镜|机位|景别|摄影机|音乐|配乐|秒/u.test(part))
    .join('，').trim();
}
function sceneNumbers(outline: OutlineTree): Map<string, SceneNumber> {
  const result = new Map<string, SceneNumber>();
  outline.acts.forEach((act, index) => {
    const episode = index + 1;
    act.sequences.flatMap((sequence) => sequence.scenes).forEach((scene, sceneIndex) => {
      const label = [scene.location || scene.title || '', scene.timeOfDay ?? ''].join(' ');
      result.set(scene.id, { episode, scene: sceneIndex + 1, label });
    });
  });
  return result;
}
export function renderDouyinSubmission(
  blocks: readonly ExportBlock[],
  outline: OutlineTree,
  boundCast: (sceneId: string) => readonly string[] = () => [],
): string {
  const numbering = sceneNumbers(outline);
  const episodes = new Map<number, Scene[]>();
  let episode = 1;
  let scene: Scene | undefined;
  let speaker: string | undefined;
  let state = '';
  const startScene = (text: string, sceneId: string | null): Scene => {
    const existingNumber = numberedScene.exec(text);
    const bound = sceneId ? numbering.get(sceneId) : undefined;
    const parsedEpisode = existingNumber?.[1] ? episodeNumber(existingNumber[1]) : 0;
    episode = bound?.episode ?? (parsedEpisode > 0 && parsedEpisode <= 9999 ? parsedEpisode : episode);
    const scenes = episodes.get(episode) ?? [];
    const number = bound?.scene ?? (Number(existingNumber?.[2]) || scenes.length + 1);
    const prefix = `${episode}-${number}`;
    const fromText = prefix + headingLabel(existingNumber?.[3] ?? text);
    const fromOutline = prefix + headingLabel(bound?.label ?? '');
    const heading = sceneHeadingFormat.test(fromText) ? fromText : fromOutline;
    const item: Scene = { heading, number, cast: new Set(sceneId && bound ? boundCast(sceneId) : []), lines: [] };
    scenes.push(item);
    episodes.set(episode, scenes);
    speaker = undefined;
    state = '';
    return item;
  };
  const speak = (target: Scene, name: string, mode: string, words: string, voiceOver: boolean): void => {
    const who = name.trim();
    const cue = actingState(mode);
    target.cast.add(who);
    target.lines.push(`${voiceOver ? '〖VO〗' : ''}${who}${cue ? `（${cue}）` : ''}：${words}`);
  };
  for (const block of [...blocks].sort((a, b) => a.index - b.index)) {
    for (const raw of block.text.split(/\r?\n/u)) {
      const line = raw.trim();
      if (!line || episodeEnding.test(line)) continue;
      const heading = episodeHeading.exec(line);
      const episodeLabel = heading?.[1] ?? heading?.[2];
      if (episodeLabel && (block.type === 'ACTION' || block.type === 'NOTE' || block.type === 'SCENE_HEADING')) {
        const candidate = episodeNumber(episodeLabel);
        if (candidate >= 1 && candidate <= 9999) episode = candidate;
        scene = undefined;
        speaker = undefined;
        state = '';
        continue;
      }
      const cast = castLine.exec(line);
      if (cast?.[1]) {
        scene ??= startScene('', block.sceneId);
        for (const name of cast[1].replace(/[。．.!！]+$/u, '').split(/[，,、]/u)) {
          if (name.trim()) scene.cast.add(name.trim());
        }
        continue;
      }
      // A short-drama shot tag can share a line with the actual performance.
      const taggedAction = /^[〖【](?:特写|空镜|主观)[〗】]\s*△/u.test(line);
      if (block.type === 'NOTE' || (block.type === 'SHOT' && !taggedAction) || block.type === 'TRANSITION' ||
          productionLabel.test(line.replace(/^△\s*/u, ''))) continue;
      const content = line
        .replace(/【([^】]+)】/gu, '〖$1〗')
        .replace(productionFlag, '')
        .trim()
        .replace(/^(〖[^〗]+〗)?\s*△\s*/u, '$1△');
      if (!content) continue;
      if (block.type === 'SCENE_HEADING' || (block.type === 'ACTION' && numberedScene.test(content))) {
        scene = startScene(content, block.sceneId);
        continue;
      }
      scene ??= startScene('', block.sceneId);
      if (content.startsWith('〖OS〗')) {
        const tagged = speakerLine.exec(content.slice(4).trim());
        if (!tagged?.[1] || !tagged[3]) {
          throw new HairuiboError(SCRIPT_ERROR_CODES.SCRIPT_EXPORT_FORMAT_UNSUPPORTED,
            `第 ${episode} 集第 ${scene.number} 场有未指定人物的 OS，请在角色名后标注 OS。`);
        }
        speak(scene, tagged[1], [tagged[2], 'OS'].filter(Boolean).join('，'), tagged[3], false);
        continue;
      }
      const voiceOver = content.startsWith('〖VO〗');
      const spoken = voiceOver || block.type === 'ACTION' || (block.type === 'DIALOGUE' && !speaker)
        ? speakerLine.exec(voiceOver ? content.slice(4).trim() : content)
        : null;
      if (spoken?.[1] && spoken[3] && !content.startsWith('△')) {
        if (voiceOver && /OS/iu.test(spoken[2] ?? '')) {
          throw new HairuiboError(SCRIPT_ERROR_CODES.SCRIPT_EXPORT_FORMAT_UNSUPPORTED,
            `第 ${episode} 集第 ${scene.number} 场同一句同时标注了 OS 和 VO，请选定一种声音标记。`);
        }
        speak(scene, spoken[1], spoken[2] ?? '', spoken[3], voiceOver);
      } else if (voiceOver || /^〖[^〗]+〗(?:△.*)?$/u.test(content)) {
        scene.lines.push(content);
      } else if (block.type === 'CHARACTER') {
        const character = /^([^（）()]+?)\s*(?:[（(]([^（）()]*)[）)])?$/u.exec(content);
        speaker = character?.[1]?.trim() ?? content;
        state = character?.[2] ?? '';
        scene.cast.add(speaker);
      } else if (block.type === 'PARENTHETICAL' && speaker) {
        state = [state, content.replace(/^[（(]|[）)]$/gu, '')].filter(Boolean).join('，');
      } else if (block.type === 'DIALOGUE' && speaker) {
        speak(scene, speaker, state, content, false);
      } else {
        speaker = undefined;
        state = '';
        scene.lines.push(`△${content.replace(/^△\s*/u, '')}`);
      }
    }
  }
  return [...episodes]
    .sort(([a], [b]) => a - b)
    .map(([number, scenes]) => {
      const sceneNumbers = new Set<number>();
      return [
        `第${chineseNumber(number)}集`,
        ...scenes.map((item) => {
          const label = `第 ${number} 集第 ${item.number} 场`;
          let missing: string | undefined;
          if (!sceneHeadingFormat.test(item.heading)) missing = '请在场次标题补齐地点、时间与内外景';
          else if (sceneNumbers.has(item.number)) missing = '场号重复，请检查剧本的场次绑定';
          else if (item.lines.length === 0) missing = '请补充场次正文';
          if (missing) {
            throw new HairuiboError(SCRIPT_ERROR_CODES.SCRIPT_EXPORT_FORMAT_UNSUPPORTED, `${label}：${missing}。`);
          }
          sceneNumbers.add(item.number);
          const cast = [...item.cast].filter((name) => name !== '无');
          return [
            item.heading,
            `出场人物：${cast.join('，') || '无'}`,
            ...item.lines,
          ].join('\n');
        }),
        '（本集完）',
      ].join('\n\n');
    })
    .join('\n\n');
}
