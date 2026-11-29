/** Shared realistic wardrobe, time-progression & physical-event continuity guide for AI assistants and 角色库 UI. */
export const CHARACTER_WARDROBE_GUIDE = {
  philosophy:
    '剧本世界遵循真实生活与物理时间规律：角色换衣服的频率必须与现实世界对齐，严禁一部多天或多场剧只用一个静态「默认状态」从头用到尾。',
  noSingleDefaultRule:
    '「默认状态」仅作为角色基础外观底稿。跨多场、多天的剧本中，禁止让任何有持续戏份的角色全程靠默认形象撑完；必须为不同天次、气候、场合与事件阶段建出具体造型，并用 metadata.sceneLooks=[{scriptId,headingBlockId}] 把每一场精确映射到位。',
  timeCalculationRule:
    '按剧本时间跨度精确计算换装：先通读全部场次标题（日/夜/清晨/黄昏、天气、倒计时天数、季节变化）与正文时间线锚点，换算出哪几场发生在「同一天连续时段」、哪几场「已过夜次日」「间隔数天/数周」或「跨季」。同一天连续戏（除非发生弄湿/弄脏/特意更衣）应连戏穿同一套；只要跨天过夜、时间推进或天气转季，就按现实生活节奏自然更换或增减衣物。',
  lifestyleAndWearRule:
    '结合人物经济处境、职业特征、居住条件与性格习惯设计穿衣逻辑：' +
    '1) 经济宽裕、体制内/白领、爱整洁或高频社交角色，跨天应明显勤换不同日常私服、外套与正式场合着装；' +
    '2) 极度贫困、流浪、长期加班拮据或节俭守旧的角色（现实中确实没条件天天换新衣、可能一连数日只穿同一套工服/旧衣），严禁只留一套“永远干干净净的默认装”，必须按经过的天数与劳动强度拆出「同一套衣服的渐进脏污/磨损状态」（例如：初期尚整洁 → 穿数日后领口袖口泛黄发黑、肘膝起皱泛旧 → 长期未洗后沾灰油渍、开线起毛或破损）；' +
    '3) 厨师/修表匠/骑手/学生等有职业习惯的角色，须体现「工作服/围裙/头盔装备」与「居家/外出换下工装」的切换。',
  scriptEventAlignmentRule:
    '必须用 read_writing(storyId, documentId) 通读剧本正文（不可只看场次标题），捕捉所有作用于衣着或身体外观的剧情事件并建立对应状态：' +
    '1) 液体与污渍事件（如把水/茶/汤碰倒洒在身上产生大片水渍或油汤污渍、被雨水浇透、沾到油漆/炭灰/泥点）→ 必须专门建立「湿身/水渍/污渍」形象状态；' +
    '2) 场内突发变化（如某场前半段干爽、中途水洒身前或衣物撕裂）→ 在角色库建好湿/脏形象并绑定之后尚未洗换的后续场次，同时可在作品集制作段做场内分段切换（A → B）；' +
    '3) 伤病与疲惫状态（红肿、纱布绷带、术后剃发帽、通宵凌乱黑眼圈、哭花妆容）与特殊场合（法庭正装、节庆盛装、医院病号服）均须与剧本正文动作严格对齐。',
  frequencyRules: [
    '时间换算跨天轮换：按剧本经历的天数/周数安排日常便服与工作服轮换，普通长片主要角色通常需要 4–8 套写实变化（含日常轮换+场合+物理状态），重要配角 2–5 套。',
    '贫困与不换衣角色的渐进脏污：若人设极度贫困或特殊困境确实长期不换衣服，必须沿剧情天数建出「同款衣服越来越旧、领口袖口变黑、褶皱油渍增多」的递进形象，而不能全程复用干净默认值。',
    '季节与天气穿脱：梅雨、暴雨/台风、深夜天台、入秋转冷、初冬保暖须匹配相应雨衣/夹克/毛衣/呢大衣/围巾增减。',
    '正文物理事件对齐：碰倒水杯洒湿前襟（水渍形象）、淋雨湿发贴面、厨房溅油渍、摔倒沾泥、撕破袖口、包扎伤处等，只要剧本正文写了，后续未换洗前的场次就必须承接该状态。',
  ],
  continuityRules: [
    '同日同段连戏：同一天的连续几场若无弄湿、污损或刻意更衣情节，复用同一个非默认/当日状态保持连戏。',
    '同人同脸增量修改：所有形象继承默认状态的姓名、基本脸型与体型；只在 profileFields 和 metadata.appearanceNotes 写清具体服装层次、湿痕/污渍位置、破损与妆发变化。',
    '严格一对一绑定：同一角色同一场只能绑定 1 个形象（在 metadata.sceneLooks 写 [{scriptId,headingBlockId}]）。',
  ],
  quantityHint:
    '单日短片视剧情事件建 2–3 套（含弄湿/污损等事件态）；跨越多日多幕（10–30 场）的长片中，主要角色一般应规划 4–8 套（富裕角色多套轮换，贫困守旧角色也须有工装/居家区分 + 同衣渐进变脏变旧 + 剧情湿身/水渍/伤病态），重要配角 2–5 套。',
  storage: {
    actions: ['createCharacterState', 'updateCharacterState'],
    sceneIndexSource:
      '先通过 agent_context / read_writing(storyId) 获取 writing.scriptScenes（含精确的 scriptId、headingBlockId、场次标题与出场人物）与 writing.documents 列表，再用 read_writing(storyId, documentId) 完整读取剧本正文段落（不要只看大纲或标题），核算真实时间跨度并核对弄湿/水渍/脏污/换衣情节。',
    metadataRule:
      '通过 updateCharacterState 的 metadata.sceneLooks=[{scriptId,headingBlockId}] 为全部非默认形象精确绑定每一场（保留 characterBehaviors、appearanceNotes、relatedAssetCards 等已有 metadata 键，严禁猜 UUID）。禁止只建状态不绑 sceneLooks。',
  },
} as const;

export const CHARACTER_WARDROBE_AGENT_INSTRUCTIONS =
  '写实换装、时间推演与剧本动作严格对齐：严禁在多场/多日剧本中让角色用同一个「默认状态」从头用到尾！为角色规划形象时必须执行以下步骤：1) 先用 agent_context 与 read_writing(storyId) 取得 writing.scriptScenes，并用 read_writing(storyId, documentId) 完整读取剧本正文（不可只看场次标题），结合世界观与场次日夜/天气/倒计时锚点，按真实时间推算每场相隔是一小时内、隔夜次日、数天后还是换季；2) 深入分析每个角色的生活处境与经济条件——有换衣条件的人物随天数、天气和场合（居家/工作/外出/法庭/医院/节庆）以现实生活频率勤换着装（长片主角一般 4–8 套，配角 2–5 套；同天未出事时连戏）；若角色极度贫困、落魄节俭或特殊处境确实长期不换洗衣服，也绝不复用一张干净默认值，必须按天数拆出「同一套衣服逐渐起皱、泛黄变旧、袖口发黑或沾污」的渐进变脏状态；3) 只要剧本正文写到物理事件——如把水碰倒洒在身上形成可见水渍、淋雨湿透、厨房溅油、颜料泥点、撕裂破损或受伤包扎——必须建立对应的状态（例如「水渍污损态」「湿透态」）并绑定到该场起直至剧本交代洗换前的后续相关场次（单场中途变化在作品集分段切换）；4) 每个换装状态写清 profileFields 与 metadata.appearanceNotes（精准描述脏污/水渍位置与材质），并用 metadata.sceneLooks=[{scriptId,headingBlockId}] 精确绑定适用场次（保留 characterBehaviors、relatedAssetCards 等已有键，不猜 UUID；完整规范见 characterWardrobeGuide）。';
