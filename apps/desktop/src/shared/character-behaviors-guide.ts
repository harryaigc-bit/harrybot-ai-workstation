import type { CharacterBehavior } from '@hairuibo/shared-types';

/** Shared behavior-first authoring & screenplay integration contract (`defaultState.metadata.characterBehaviors`). */
export const CHARACTER_BEHAVIOR_GUIDE = {
  storage: {
    action: 'updateCharacterState',
    targetState: 'character.defaultStateId（角色行为库规范存放在默认状态上，通过每条行为的 lookBinding 反向绑定适用形象，勿把同一行为重复分散写入各换装状态）',
    field: 'metadata',
    key: 'characterBehaviors',
    rule: '采用行为优先（behavior-first）结构：先读取角色默认状态（defaultStateId）的 stateMetadata（保留 sceneLooks、appearanceNotes、relatedAssetCards 等已有键），合并更新 characterBehaviors 数组后再 JSON.stringify 写入默认状态的 metadata。每条行为通过 lookBinding 声明它绑定的形象范围（ALL / SPECIFIC / FROM_TIMELINE）。注意 metadata.sceneLooks 严格仅接受 [{ scriptId, headingBlockId }]（合法 UUID），切勿放入场次标题、编号或外观描述；服装/道具备注请写入 appearanceNotes 或 relatedAssetCards。',
  },
  lookBinding: {
    principle: '以动作/微表情为主线去绑定形象，而非以形象为中心重复维护动作。系统会自动按时间线（年龄回忆 → 默认基准态 → 剧本出场顺序 → 后续阶段态 → 新建未指派态）解析有效形象。',
    modes: [
      {
        mode: 'ALL',
        label: '全形象生效（默认）',
        whenToUse: '角色天生、贯穿全剧的习惯动作、微表情或常态变身能力，对所有现有及今后新增的形象全部生效。',
      },
      {
        mode: 'SPECIFIC',
        label: '指定若干形象',
        schema: { mode: 'SPECIFIC', stateIds: ['<stateId>'] },
        whenToUse: '仅在特定穿戴/形态下才成立的动作（如身穿重甲才有的动作、拿特定道具时的手势）。',
      },
      {
        mode: 'FROM_TIMELINE',
        label: '从某时间线节点/场次/形象起自动延续后续所有形象',
        schemas: [
          { mode: 'FROM_TIMELINE', anchorKind: 'STATE', fromStateId: '<stateId>', anchorLabel: '断腿术后态' },
          { mode: 'FROM_TIMELINE', anchorKind: 'SCENE', fromScene: { scriptId: '<uuid>', headingBlockId: '<uuid>' }, anchorLabel: '第5场 医院急救' },
          { mode: 'FROM_TIMELINE', anchorKind: 'TIMELINE_EVENT', fromTimelineEventId: '<eventId>', anchorLabel: '右腿骨折（第5场）' },
        ],
        whenToUse: '剧情发生不可逆变化后的永久/长期体态与习惯（例如：某场戏腿断后从此一直跛脚走路、失去左臂、获得疤痕后的掩饰动作），绑定一次即可自动延续至该时间点之后的所有形象及未来新增形象。',
      },
    ],
  },
  kinds: [
    {
      kind: 'SIGNATURE_SEQUENCE',
      label: '招牌动作序列',
      whenToUse: '角色拥有变身、绝招、召唤器激活或标志性出场仪式时使用；支持按拍（beats）拆解动作节奏，变身后换装可在 targetStateId 指向目标状态 ID，并通过 lookBinding 标明触发前适用形象。',
      fields: ['id', 'kind', 'name', 'triggers[]', 'triggerContext', 'beats[]', 'videoPrompt', 'targetStateId', 'lookBinding'],
    },
    {
      kind: 'HABIT_ACTION',
      label: '习惯小动作 / 长期体态习惯',
      whenToUse: '角色思考、紧张、等待、撒谎时的下意识肢体细节，或伤残/转折后的持续步态/体态特征（如腿伤后跛脚走路、推眼镜、转手环、扯袖口）。',
      fields: ['id', 'kind', 'name', 'triggers[]', 'alwaysActive', 'triggerContext', 'videoPrompt', 'lookBinding'],
    },
    {
      kind: 'MICRO_EXPRESSION',
      label: '下意识微表情 / 特征神态',
      whenToUse: '角色压抑情绪、察觉异常或动摇一瞬的面部微动（如单边挑眉、抿唇停顿、视线微垂、眼尾轻颤），用于外化潜台词与心理节奏。',
      fields: ['id', 'kind', 'name', 'triggers[]', 'alwaysActive', 'triggerContext', 'videoPrompt', 'lookBinding'],
    },
  ],
  examples: [
    {
      id: 'ex-sig-transform',
      kind: 'SIGNATURE_SEQUENCE',
      name: '炽焰铠甲召唤',
      triggers: ['召唤铠甲', '变身'],
      triggerContext: '危机迫近且决定迎战时',
      beats: [
        {
          id: 'beat-1',
          title: '亮出召唤器',
          durationHint: '1.5秒',
          action: '右手从腰侧甩出召唤器举至胸前，拇指扣下火晶开关',
          cameraOrVfx: '近景推进，橘红色焰环自核心炸开',
        },
        {
          id: 'beat-2',
          title: '铠甲合体定格',
          durationHint: '2秒',
          action: '光甲片沿双臂胸甲迅速咬合落锁，双脚重踏地面抬眸锁敌',
          cameraOrVfx: '仰拍半身慢动作，热浪扬起衣角与火花',
        },
      ],
      videoPrompt:
        '角色举起胸前召唤器并触发烈焰光环包裹全身，金属赤红铠甲片逐节咬合落锁，随后重踏稳立、目光锐利直视前方。',
      targetStateId: null,
      lookBinding: { mode: 'ALL' },
    },
    {
      id: 'ex-habit-cuff',
      kind: 'HABIT_ACTION',
      name: '说谎前摩挲左袖扣',
      triggers: ['摩挲袖扣', '碰袖扣'],
      alwaysActive: false,
      triggerContext: '隐瞒真相、试探对方或压抑焦虑时',
      videoPrompt:
        '说话前右手手指短暂收拢，拇指在左腕金属袖扣边缘反复轻摩一圈后松开，肩线仍保持克制挺直。',
      lookBinding: { mode: 'ALL' },
    },
    {
      id: 'ex-habit-limp',
      kind: 'HABIT_ACTION',
      name: '腿伤后右腿跛行步态',
      triggers: ['走路', '起身走动', '缓步'],
      alwaysActive: true,
      triggerContext: '第5场骨折受伤之后的全部出场动作',
      videoPrompt:
        '行走时重心明显向左侧倾斜，右脚落地略微迟缓且右膝微屈借力，步幅一长一短，上身微晃保持平衡。',
      lookBinding: {
        mode: 'FROM_TIMELINE',
        anchorKind: 'TIMELINE_EVENT',
        fromTimelineEventId: 'ev-leg-fracture',
        anchorLabel: '第5场 右腿骨折',
      },
    },
    {
      id: 'ex-expr-brow',
      kind: 'MICRO_EXPRESSION',
      name: '被戳中痛处时半秒抿唇垂眸',
      triggers: ['抿唇垂眸', '沉默半秒'],
      alwaysActive: false,
      triggerContext: '被质问往事或强忍情绪失控时',
      videoPrompt:
        '面部特写：听到关键话语瞬间睫毛微颤，视线向下避开半拍，下唇极轻地内抿一下，随即重新抬眼恢复冷静。',
      lookBinding: { mode: 'ALL' },
    },
  ] satisfies readonly CharacterBehavior[],
  workflow: [
    '随角色创建：每当通过 createCharacter 建立主要或重要配角并用 updateCharacterState 填写性格/背景时，同步在默认状态（defaultStateId）的 metadata.characterBehaviors 中写入 1-3 条贴合人设的习惯小动作（HABIT_ACTION）和下意识微表情（MICRO_EXPRESSION），并设置准确的 lookBinding（固有特征用 ALL，特定装束用 SPECIFIC）。',
    '时间线永久变化自动延续：若角色在剧情某个时间线节点、场次或阶段形象后发生永久性体态/习惯变化（如腿断后一直跛脚走路），务必将 lookBinding 设为 FROM_TIMELINE（anchorKind 为 STATE / SCENE / TIMELINE_EVENT），使该点之后的所有现存及未来新增形象自动继承该行为。',
    '随剧本创作：写大纲与 write_screenplay 正文前，先查看 read_writing.castPersonas（以及 agent_context）中各角色的性格、说话方式与 characterBehaviors（按当前场次/形象生效的行为），在情绪转折、潜台词、对抗与关键动作节点自然写出可见的微表情、习惯小动作、持续体态或变身触发词。',
    '反向沉淀：若写戏过程中为人物设计了新的标志性习惯、伤病后体态或微表情，写完场次后一并追加到角色默认状态的 metadata.characterBehaviors，并绑定对应 lookBinding。',
  ],
} as const;

export const CHARACTER_BEHAVIOR_AGENT_INSTRUCTIONS =
  '特征行为（characterBehaviors）采用「行为优先、反向绑定形象」模型，并与角色创建及剧本创作协同完成：用 createCharacter 创建角色并调用 updateCharacterState 完善资料时，将所有行为统一沉淀在默认状态（defaultStateId）的 metadata.characterBehaviors 中，并通过 lookBinding 指定适用形象：全剧固有习惯与微表情用 { mode: "ALL" }；仅某几套造型成立的行为用 { mode: "SPECIFIC", stateIds: [...] }；剧情某时间点后的不可逆/持续特征（如角色某场断腿后从此一直跛脚走路）用 { mode: "FROM_TIMELINE", anchorKind: "STATE" | "SCENE" | "TIMELINE_EVENT", ... }，以自动绑定该点及之后全部现有与新增形象。写入 metadata 前务必保留 sceneLooks、appearanceNotes、relatedAssetCards 等已有键，且 metadata.sceneLooks 仅允许传入 [{ scriptId, headingBlockId }]（有效 UUID，规范与示例见 agent_context / read_writing 返回的 characterBehaviorGuide）。创作剧本大纲与执行 write_screenplay 前，先读取 read_writing.castPersonas 与角色各形象生效的 characterBehaviors，在潜台词、犹豫、受伤后体态连续性、对峙或变身高潮处自然呼应写出；剧本新长出的标志性动作或转折后持续体态也应通过 updateCharacterState 回写到默认状态的 metadata.characterBehaviors 并设置准确 lookBinding。';
