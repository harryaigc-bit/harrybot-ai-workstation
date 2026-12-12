import type { ScriptBlock } from '@hairuibo/screenplay-engine';
import { AgentError } from './contracts';
import { isShotDirection, screenplayLineType } from '../../shared/screenplay-shot';
import { shortDramaPunctuation } from './ollama-short-drama-punctuation';
export type DraftBlock = Pick<ScriptBlock, 'type' | 'text'>;
const dialogue = /^([^：:（）()〖〗【】]{1,32})（([^（）()]+)）：(.+)$/u;
const production = /^(?:△\s*)?(?:场景需求|道具需求|美术需求|素材绑定|分镜|镜头号|制作备注|集尾钩子)[：:]/u;
const mental = /(?:心中|心里|内心|不由得想|想起|想象|脑海|暗想|暗自(?:想|盘算)|思索|陷入沉思|(?:不|才|便|却|并不)?(?:知道|认为|相信|意识到|以为|明白|觉得|记得)|五味杂陈|仿佛|命运)/u;
const directorCue = /镜头|运镜|摄影机|景别|机位|摇到|音乐|配乐|[0-9]+秒/u;
const soundTag = /^(?:〖VO〗)/u;
export function spokenWords(block: DraftBlock): string | undefined {
  const content = block.text.trim().replace(/^(?:〖VO〗|【VO】)/u, '');
  const spoken = dialogue.exec(content);
  if (spoken && (block.type === 'DIALOGUE' || block.type === 'ACTION')) return spoken[3];
  return block.type === 'DIALOGUE' ? content : undefined;
}
function invalid(message: string): never {
  throw new AgentError('OLLAMA_SCRIPT_FORMAT', message);
}
function cleanLines(lines: readonly string[]): string[] {
  if (lines.length < 2 || lines.length > 90) invalid('每场填写 2 到 90 行正文。');
  return lines.map((raw) => {
    const line = raw.trim();
    if (!line || line.length > 700 || /[\r\n]/u.test(line) || production.test(line) ||
        /^(?:第[一二三四五六七八九十百千\d]+集|EP\d+|\d+\s*-\s*\d+|[（(]?(?:本集完|本集结束|未完待续)|To be continued|[#*\x60])/iu.test(line))
      invalid('每项只写一行正文。集标题、场标题和集尾由工作站根据大纲填写。');
    return line;
  });
}
export function parseSceneBody(
  lines: readonly string[],
  track: 'MOVIE' | 'SHORT_DRAMA',
  introduced: ReadonlySet<string> = new Set(),
  punctuationContext: readonly string[] = [],
): DraftBlock[] {
  const clean = cleanLines(lines);
  if (track === 'MOVIE') return clean.flatMap((line): DraftBlock[] => {
    if (line.startsWith('出场人物：') || line.startsWith('△') || /〖(?:VO|字幕)/u.test(line))
      return invalid('电影场只填可拍动作和对白，不用短剧标记。');
    if (isShotDirection(line)) return [{ type: 'SHOT', text: line }];
    const spoken = dialogue.exec(line);
    return spoken
      ? [{ type: 'CHARACTER', text: spoken[1]!.trim() }, { type: 'PARENTHETICAL', text: '（' + spoken[2] + '）' },
        { type: 'DIALOGUE', text: spoken[3]! }]
      : [{ type: 'ACTION', text: line }];
  });
  const [participants, ...body] = clean;
  const punctuate = shortDramaPunctuation([...punctuationContext, ...body]);
  if (!participants?.startsWith('出场人物：')) invalid('第一行填写出场人物：姓名，姓名。人物名单末尾不用标点。');
  const names = participants.slice('出场人物：'.length).split('，');
  if (new Set(names).size !== names.length || names.some((name) => !/^[\p{Script=Han}\p{L}\d·]{1,24}$/u.test(name)) ||
      (names.includes('无') && names.length > 1))
    invalid('出场人物使用中文逗号分隔，姓名不重复；无人时填“无”。');
  const actions: string[] = [];
  const speakers = new Set<string>();
  const visibleSpeakers = new Set<string>();
  const subtitles = new Set<string>();
  const blocks: DraftBlock[] = [{ type: 'NOTE', text: participants }];
  for (const [index, raw] of body.entries()) {
    const line = punctuate(raw, index + 1);
    const spoken = dialogue.exec(line.replace(soundTag, ''));
    if (spoken && !line.startsWith('△') && !line.startsWith('〖字幕：')) {
      const [, name, cue] = spoken;
      if (!names.includes(name!) || directorCue.test(cue!) || (soundTag.test(line) && /OS/iu.test(cue!)))
        invalid('对白和 OS、VO 的发声者须列入名单。括号只写表演提示，OS 和 VO 不得混用。');
      speakers.add(name!);
      if (!soundTag.test(line) && !/OS/iu.test(cue!)) visibleSpeakers.add(name!);
      blocks.push({ type: 'DIALOGUE', text: line });
    } else if (/^〖VO〗[^〖〗：:（）()]+$/u.test(line) || /^〖字幕：[^〖〗]+〗$/u.test(line)) {
      blocks.push({ type: 'ACTION', text: line });
    } else if (/^(?:〖(?:空镜|特写|快闪|主观|黑屏)〗)?△.+$/u.test(line) && !mental.test(line) &&
      !/〖(?:OS|VO)〗|[【】]/u.test(line)) {
      for (const match of line.matchAll(/〖字幕：([^/〗]+)(?:\/[^〗]+)?〗/gu)) {
        const name = match[1]!;
        if (!names.includes(name) || subtitles.has(name) || introduced.has(name))
          invalid('人物首次亮相字幕须对应名单，且同一人物只标一次。');
        subtitles.add(name);
      }
      actions.push(line);
      blocks.push({ type: screenplayLineType('ACTION', line), text: line });
    } else {
      const row = '正文第 ' + (index + 1) + ' 行';
      const unfilmable = line.includes('△') ? mental.exec(line)?.[0] : undefined;
      if (unfilmable) invalid(row + '含心理叙述「' + unfilmable + '」。请改成能看到的动作或用对应人物的 OS。');
      if (soundTag.test(line)) invalid(row + '的声音格式不完整。拟音只填声音与声源，画外对白须填发声者。');
      invalid(row + '格式有误。动作须用 △ 开头；对白须写成 人物（语气）：台词。');
    }
  }
  if (actions.length === 0) invalid('请至少写一个可拍动作。');
  for (const name of names) {
    const onCamera = visibleSpeakers.has(name) || actions.some((line) => line.includes(name));
    if (name !== '无' && !onCamera && !speakers.has(name))
      invalid('“' + name + '”没有出现或发声，请删除该名字或补足正文。');
    if (onCamera && name !== '无' && !introduced.has(name) && !subtitles.has(name))
      invalid('“' + name + '”首次出场时须在同一动作行写可见特征与〖字幕：姓名/身份〗。');
  }
  return blocks;
}
export function introducedNames(blocks: readonly Pick<ScriptBlock, 'type' | 'text'>[]): Set<string> {
  return new Set(blocks.filter((block) => block.type === 'ACTION' || block.type === 'SHOT').flatMap((block) =>
    [...block.text.matchAll(/〖字幕：([^/〗]+)(?:\/[^〗]+)?〗/gu)].map((match) => match[1]!)));
}
