import { AgentError } from './contracts';

const words = new Intl.Segmenter('zh', { granularity: 'word' });
const hanWord = /^\p{Script=Han}{2,}$/u;
const intrawordComma = /(?<=\p{Script=Han})[ \t]*,[ \t]*(?=\p{Script=Han})/gu;
const chinesePunctuation: Readonly<Record<string, string>> = {
  ',': '，', ';': '；', ':': '：', '?': '？', '!': '！',
};

export function shortDramaPunctuation(context: readonly string[]) {
  const knownWords = new Set<string>();
  for (const text of context) {
    for (const { segment } of words.segment(text)) {
      if (hanWord.test(segment)) knownWords.add(segment);
    }
  }
  return (line: string, row: number): string => {
    // Captions and VO tags are screenplay syntax; only inspect the prose around them.
    return line.split(/(〖[^〗]*〗)/u).map((part, piece) => {
      if (piece % 2) return part;
      const repaired = part.replace(intrawordComma, (comma: string, index: number) => {
        const joined = part.slice(0, index) + part.slice(index + comma.length);
        const token = words.segment(joined).containing(index);
        if (!token || token.index >= index || !hanWord.test(token.segment)) return '，';
        if (knownWords.has(token.segment)) return '';
        throw new AgentError('OLLAMA_SHORT_DRAMA_PUNCTUATION',
          '正文第 ' + row + ' 行的英文逗号疑似切开了「' + token.segment +
          '」。请核对词语；若这里确实需要停顿，请使用中文逗号。');
      });
      return repaired.replace(/(?<=\p{Script=Han})[,;:?!](?=$|[\s\p{P}\p{Script=Han}])/gu,
        (mark) => chinesePunctuation[mark]!);
    }).join('');
  };
}
