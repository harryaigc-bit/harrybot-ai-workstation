import candidates from '../../../resources/skills/hairuibo-creative-production/knowledge/candidates-v0.1.json?raw';
import skill from '../../../resources/skills/hairuibo-creative-production/SKILL.md?raw';
import trackRules from '../../../resources/skills/hairuibo-creative-production/references/10-电影台与抖音短剧台.md?raw';
import { CREATIVE_STAGES, type CreativeStageId } from '../../shared/creative-flow';

interface Atom {
  readonly id: string;
  readonly domain: string;
  readonly title: string;
  readonly triggers: readonly string[];
}

export const creativeMcpCallRules = skill.split('## Gemini MCP 调用规则', 2)[1]?.split('\n## ', 1)[0]?.trim() ?? '';

const atoms = JSON.parse(candidates) as readonly Atom[];
const references = import.meta.glob<string>(
  '../../../resources/skills/hairuibo-creative-production/references/*.md',
  { eager: true, import: 'default', query: '?raw' },
);

export function creativeKnowledge(stages: readonly CreativeStageId[], context = ''): readonly Atom[] {
  const chosen = new Map<string, Atom>();
  for (const [id, , , domains] of CREATIVE_STAGES) {
    if (!stages.includes(id)) continue;
    for (const domain of domains) {
      const eligible = atoms.filter((atom) => atom.domain === domain);
      const atom = eligible.find((item) => item.triggers.some((trigger) => context.includes(trigger))) ?? eligible[0];
      if (atom) chosen.set(atom.id, atom);
    }
  }
  return [...chosen.values()];
}

export function portableCreativeSkill(track: 'MOVIE' | 'SHORT_DRAMA'): Readonly<Record<string, string>> {
  const movie = trackRules.indexOf('## 电影台写作');
  const short = trackRules.indexOf('## 抖音短剧台写作');
  const shared = trackRules.indexOf('## 智能分段与导演提示词');
  const section = track === 'MOVIE' ? trackRules.slice(movie, short) : trackRules.slice(short, shared);
  const alternate = track === 'MOVIE' ? '短剧台' : '电影台';
  const handoff = trackRules.slice(shared).split(/\r?\n/u)
    .filter((line) => !line.startsWith('- **' + alternate) && (track === 'SHORT_DRAMA' || !line.startsWith('正文格式依据')))
    .join('\n');
  return {
    ...Object.fromEntries(Object.entries(references).map(([name, contents]) => ['references/' + name.split('/').at(-1), contents])),
    'SKILL.md': skill,
    'references/10-电影台与抖音短剧台.md': section + handoff,
  };
}
