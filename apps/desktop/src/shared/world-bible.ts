/** One writing specification shared by the world editor, IPC validation and agent context. */
export const WORLD_BIBLE_FORMAT = 'hairuibo.world-bible/v1';
export const WORLD_BIBLE_PREFIX = 'world-bible:';
export const WORLD_FIELD_LIMIT = 2000;

export interface WorldField {
  readonly id: string;
  readonly label: string;
  readonly prompt: string;
  readonly required?: boolean;
}
export interface WorldSection {
  readonly id: string;
  readonly title: string;
  readonly fields: readonly WorldField[];
}

export const WORLD_SECTIONS: readonly WorldSection[] = [
  {
    id: 'time-place',
    title: '时空背景',
    fields: [
      {
        id: 'era',
        label: '年代与时间跨度',
        prompt: '故事发生在哪一年、哪个季节？覆盖几天、几年？',
        required: true,
      },
      {
        id: 'scope',
        label: '地域与活动范围',
        prompt: '主要城市、生活空间、距离和交通边界是什么？',
        required: true,
      },
      {
        id: 'history',
        label: '历史前提',
        prompt: '哪些过去的事件形成了今天的处境？留下哪些可见影响？',
      },
    ],
  },
  {
    id: 'society',
    title: '社会与日常',
    fields: [
      {
        id: 'life',
        label: '生计与生活方式',
        prompt: '人物如何谋生、居住、交流？日常生活如何限制他们？',
        required: true,
      },
      {
        id: 'values',
        label: '身份、习俗与禁忌',
        prompt: '什么受到尊重，什么令人羞耻或被排斥？谁有特权？',
        required: true,
      },
      {
        id: 'culture',
        label: '文化与语言',
        prompt: '家庭、职业、宗教或地方文化怎样进入行动和对白？',
      },
    ],
  },
  {
    id: 'order',
    title: '权力与秩序',
    fields: [
      {
        id: 'power',
        label: '权力与制度',
        prompt: '谁制定规则、控制资源或决定人物的去留？',
        required: true,
      },
      {
        id: 'limits',
        label: '法律与潜规则',
        prompt: '什么能做、什么不能做？公开制度与实际运行有何差别？',
        required: true,
      },
      {
        id: 'enforcement',
        label: '执行与惩罚',
        prompt: '越界由谁发现、怎样追责？权力有哪些制衡和漏洞？',
      },
    ],
  },
  {
    id: 'mechanisms',
    title: '科技与特殊机制',
    fields: [
      {
        id: 'capability',
        label: '能力与现实基准',
        prompt: '科技、医学、信息或特殊能力能做到什么？现实题材写明遵循的现实条件。',
        required: true,
      },
      {
        id: 'limits',
        label: '条件与硬边界',
        prompt: '需要什么条件？哪些事情始终不能发生？',
        required: true,
      },
      { id: 'cost', label: '代价与例外', prompt: '使用机制付出什么代价？例外如何成立并提前交代？' },
    ],
  },
  {
    id: 'pressure',
    title: '冲突与压力',
    fields: [
      {
        id: 'pressure',
        label: '共同困境',
        prompt: '什么问题持续影响这个世界里的人？为什么现在爆发？',
        required: true,
      },
      {
        id: 'opposition',
        label: '稀缺资源与对立',
        prompt: '各方在争夺什么？哪些利益无法同时满足？',
        required: true,
      },
      {
        id: 'stakes',
        label: '失败代价与选择',
        prompt: '妥协、反抗或离开各要付出什么？如何推动人物做出选择？',
        required: true,
      },
    ],
  },
  {
    id: 'tone',
    title: '视听基调',
    fields: [
      {
        id: 'visual',
        label: '可见的世界',
        prompt: '建筑、服装、物件、色彩与空间怎样体现这个世界？',
        required: true,
      },
      { id: 'sound', label: '声音与节奏', prompt: '环境声、对白质感与生活节奏有什么稳定特征？' },
      {
        id: 'boundary',
        label: '表达边界',
        prompt: '现实感、幽默、暴力或浪漫表达应保持什么尺度？',
        required: true,
      },
    ],
  },
  {
    id: 'continuity',
    title: '连续性约束',
    fields: [
      {
        id: 'invariants',
        label: '不可矛盾的事实',
        prompt: '后续剧本必须始终遵守哪些时间、身份、能力、空间或制度事实？',
        required: true,
      },
      {
        id: 'knowledge',
        label: '信息与揭示边界',
        prompt: '哪些是世界事实，哪些只是人物误解？秘密由谁知道、何时可揭示？',
      },
      {
        id: 'questions',
        label: '待定问题',
        prompt: '尚未决定的设定是什么？明确待定，不将猜测当成正式事实。',
      },
    ],
  },
];

export interface WorldBibleBody {
  readonly format: typeof WORLD_BIBLE_FORMAT;
  readonly sectionId: string;
  readonly fields: Readonly<Record<string, string>>;
}

export function worldSection(subtype: string | null | undefined): WorldSection | undefined {
  return WORLD_SECTIONS.find((section) => subtype === WORLD_BIBLE_PREFIX + section.id);
}

export function encodeWorldSection(
  section: WorldSection,
  fields: Readonly<Record<string, string>>,
): string {
  return JSON.stringify({
    format: WORLD_BIBLE_FORMAT,
    sectionId: section.id,
    fields: Object.fromEntries(section.fields.map((field) => [field.id, fields[field.id] ?? ''])),
  });
}

export function decodeWorldSection(body: string | null, section: WorldSection): WorldBibleBody {
  let value: unknown;
  try {
    value = JSON.parse(body ?? '');
  } catch {
    throw new Error('设定内容格式不正确。');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('设定内容格式不正确。');
  const record = value as Record<string, unknown>;
  if (
    record['format'] !== WORLD_BIBLE_FORMAT ||
    record['sectionId'] !== section.id ||
    Object.keys(record).some((key) => !['format', 'sectionId', 'fields'].includes(key))
  )
    throw new Error('设定类别或格式版本不匹配。');
  const fields = record['fields'];
  if (!fields || typeof fields !== 'object' || Array.isArray(fields))
    throw new Error('设定字段格式不正确。');
  const values = fields as Record<string, unknown>;
  if (Object.keys(values).some((key) => !section.fields.some((field) => field.id === key)))
    throw new Error('设定包含未定义的字段。');
  for (const field of section.fields) {
    const text = values[field.id];
    if (text !== undefined && (typeof text !== 'string' || text.length > WORLD_FIELD_LIMIT))
      throw new Error(`${field.label}必须是${WORLD_FIELD_LIMIT}字以内的文字。`);
  }
  return {
    format: WORLD_BIBLE_FORMAT,
    sectionId: section.id,
    fields: Object.fromEntries(
      section.fields.map((field) => [field.id, (values[field.id] as string | undefined) ?? '']),
    ),
  };
}

export function validateWorldSection(
  kind: string,
  subtype: string | null,
  body: string | null,
  status: string,
): void {
  if (!subtype?.startsWith(WORLD_BIBLE_PREFIX)) return;
  const section = worldSection(subtype);
  if (kind !== 'SETTING' || !section) throw new Error('设定类别不正确。');
  const data = decodeWorldSection(body, section);
  if (status === 'CANONICAL') {
    const missing = section.fields.filter(
      (field) => field.required && !data.fields[field.id]?.trim(),
    );
    if (missing.length)
      throw new Error(`正式设定还需填写：${missing.map((field) => field.label).join('、')}。`);
  }
}

export const WORLD_BIBLE_GUIDE = {
  version: WORLD_BIBLE_FORMAT,
  sections: WORLD_SECTIONS.map((section) => ({
    ...section,
    kind: 'SETTING',
    subtype: WORLD_BIBLE_PREFIX + section.id,
    bodyTemplate: encodeWorldSection(section, {}),
  })),
  rules: { kind: 'RULE', fields: ['成立条件', '允许与禁止', '代价与后果', '例外与剧情影响'] },
  factions: {
    kind: 'FACTION',
    fields: ['组织类型', '目标与利益', '资源与手段', '权力边界', '盟友对手', '剧情作用'],
    subtype:
      '填写可读的组织类型，例如居民联盟、商业公司、政府部门；未知时留空。不要填写 faction: 前缀、标识符或机器代码。已有阵营按 entry.id 更新，不用组织类型作为唯一标识。',
    members: '角色使用 addWritingWorldLink 关联，不复制人物档案',
  },
  operations: {
    read: 'listWritingWorld',
    create: 'createWritingWorldEntry',
    update: 'updateWritingWorldEntry',
    link: 'addWritingWorldLink',
  },
  instructions:
    '使用当前作品 storyId；先读取已有条目，按 subtype 更新原条目，保留其他内容。背景设定 body 使用 bodyTemplate 的格式填写字段；更新传 entry.revision 作为 expectedRevision。未知项留空，提案保存为 DRAFT，已确认事实与设想分开；缺项草稿不算正式设定。规则和阵营的 body 写清所列要素。通过 execute_creative_action 使用 operations 中的现有接口，先查操作签名；读回核对，不能只输出聊天文本。',
  sources: [
    'https://www.screenaustralia.gov.au/getmedia/133af42b-7abe-4ebc-a164-799c1c7a4614/Story-Documents-Drama.pdf',
    'https://collab.sundance.org/catalog/Worldbuilding-Designing-the-World-Behind-the-Story',
    'https://assets.cdn.bbcmaestro.com/fb6bcb97c856a4db3429dc092eed5b05.pdf?version=1623169272',
  ],
};

export const WORLD_AGENT_INSTRUCTIONS =
  '世界观创作先读取 read_writing 返回的 world.guide 与 world.entries，遵循共享字段规范。背景设定、世界规则、阵营组织都保存到当前作品的真实世界观条目：先查询 world.guide.operations 中的接口，再用 execute_creative_action 创建或更新。不要重复创建同一 subtype 的设定，不将待定内容冒充已确认事实。修改规范设定传 expectedRevision，冲突后重新读取；保存后读回核对，向用户报告实际写入的类别和条目数量。写剧本前读取相关正式设定，持续遵守其边界。';
