// Renders docs/pre-m14/PRE_M14_WRITING_DESK_INTERFACE_ATLAS.md from the runtime-evidence CSV
// (docs/pre-m14/PRE_M14_FINAL_INTERFACE_ATLAS.csv written by generate-interface-atlas.mjs).
// Run: node scripts/pre-m14/render-writing-desk-atlas.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const repo = resolve(import.meta.dirname, '../..');
const csv = readFileSync(join(repo, 'docs/pre-m14/PRE_M14_FINAL_INTERFACE_ATLAS.csv'), 'utf8');
const rows = csv
  .trim()
  .split('\n')
  .slice(1)
  .map((line) => line.slice(1, -1).split('","'))
  .map(([channel, group, action, , , status, preload, handler, renderer]) => ({
    channel,
    group,
    action,
    status,
    preload,
    handler,
    renderer,
  }));

const startsWith = (prefixes) => (row) => prefixes.some((prefix) => row.action.startsWith(prefix));
const TABS = [
  ['作品 (U2 list and header)', 'EXISTING (G-11)', (r) => r.group === 'work'],
  ['故事', 'EXISTING (G-11)', (r) => r.group === 'story' && startsWith(['story-', 'profile-'])(r)],
  [
    '大纲',
    'EXISTING (G-11)',
    (r) => r.group === 'story' && startsWith(['act-', 'sequence-', 'scene-', 'beat-'])(r),
  ],
  ['剧本', 'EXISTING (G-06)', (r) => r.group === 'script'],
  [
    '人物',
    'EXISTING (G-08, G-11)',
    (r) =>
      (r.group === 'story' && r.action.startsWith('cast-')) ||
      (r.group === 'character' && r.action.startsWith('relation-')),
  ],
  ['世界观', 'NEW (DEC-01)', (r) => r.group === 'writing' && r.action.startsWith('world-')],
  [
    '资料 and 评论 / 备注',
    'NEW (DEC-01)',
    (r) => r.group === 'writing' && r.action.startsWith('note-'),
  ],
  [
    '时间线 (故事事件, 角色状态变化)',
    'NEW (DEC-01)',
    (r) => r.group === 'writing' && (r.action.startsWith('event-') || r.action.startsWith('arc-')),
  ],
  [
    '分析 (computed overview)',
    'NEW (DEC-01)',
    (r) => r.group === 'writing' && r.action === 'overview-get',
  ],
];

const lines = [];
lines.push('# Pre-M14 Writing Desk — Interface Atlas');
lines.push('');
lines.push(
  'Rendered by `scripts/pre-m14/render-writing-desk-atlas.mjs` from the runtime-evidence inventory (`PRE_M14_FINAL_INTERFACE_ATLAS.csv`, see `PRE_M14_FINAL_INTERFACE_ATLAS.md` for the method). Every channel below is registered by one real `registerIpcHandlers()` call and reachable through the named Preload method. The design is `PRE_M14_WRITING_DESK_PROFESSIONAL_DESIGN.md`.',
);
lines.push('');
const total = rows.length;
const served = rows.filter(
  (r) => r.status !== 'DECLARED_NOT_SERVED' && r.status !== 'BLOCKED_BY_USER_DECISION',
).length;
lines.push(
  `Whole registry at this commit: **${total} channels, ${served} served and exposed**, 8 declared and not served (script autosave ×3, AI writing ×5; see the gap register).`,
);
lines.push('');
let counted = 0;
for (const [title, origin, filter] of TABS) {
  const list = rows.filter(filter);
  counted += list.length;
  lines.push(`## ${title} — ${origin} — ${list.length} channels`);
  lines.push('');
  lines.push('| Preload method | Channel | Status |');
  lines.push('| --- | --- | --- |');
  for (const r of list) lines.push(`| \`${r.preload || '—'}\` | \`${r.channel}\` | ${r.status} |`);
  lines.push('');
}
lines.push(
  `Channels listed for the eight tabs and the 作品 header: ${counted}. Character-library channels (\`character:*\`, \`location:*\`, \`asset:*\`) are used by the tabs but belong to their own pages; they are listed in the full atlas.`,
);
lines.push('');
lines.push('## Services (main process, `@hairuibo/story-engine` unless noted)');
lines.push('');
lines.push('| Service | Responsibility | Tables |');
lines.push('| --- | --- | --- |');
lines.push(
  '| `WritingWorldService` | 世界规则, 阵营 / 组织, background setting; character and location links | `t_wd_world_entry`, `t_wd_world_link` |',
);
lines.push(
  '| `WritingEventService` | 故事事件, chronological key, derived narrative order, scene / beat / character links | `t_wd_event`, `t_wd_event_link` |',
);
lines.push(
  '| `WritingArcService` | 角色状态变化 (arc points) with event / scene / relation / state references | `t_wd_arc_point` |',
);
lines.push(
  '| `WritingNoteService` | 资料, 评论 / 备注, continuity, saved analysis; Asset attachments through the Asset Engine reference | `t_wd_note`, `t_asset_reference` (existing) |',
);
lines.push('| `WritingOverviewService` | computed 分析 overview | none |');
lines.push(
  '| `WritingDeskContextService` | read-only Director Core context with provenance | none |',
);
lines.push(
  '| `StoryProfileService`, `StoryCastService` | story profile, scene purpose, Beat title; story cast | `t_story.metadata`, `t_cast_member` (existing, G-11) |',
);
lines.push(
  '| `WorkLinkService` (`@hairuibo/portfolio-production`) | 作品 category lock, bound collection, 作品集 work | `t_work_link` (existing, G-11) |',
);
lines.push('');
lines.push('## Director Core context (no IPC channel)');
lines.push('');
lines.push(
  '`WritingDeskContextService.build(projectId, storyId, { includeDrafts, includeSuggestions, includeNotes })` returns `WritingDeskStoryContext` (`schemaVersion: "hairuibo-writing-desk-context/1"`): story, outline, cast, relations, world, events, arc points, notes, script document ids, `gaps[]`, `fingerprint`. Each item has `provenance` ∈ `CANONICAL_FACT`, `DRAFT_CONTENT`, `USER_NOTE`, `ANALYSIS_RESULT`, `AI_SUGGESTION`. It is a main-process read-only boundary: it writes nothing, calls no model and imports no sealed Director Core or prompt package. Its adapter to the sealed Core input is documented in the design (§13) and not implemented.',
);
lines.push('');
writeFileSync(
  join(repo, 'docs/pre-m14/PRE_M14_WRITING_DESK_INTERFACE_ATLAS.md'),
  lines.join('\n'),
  'utf8',
);
console.log('writing desk atlas written', counted);
