/** Prompt builders & assistant composer dispatchers for character wardrobe planning. */

export function dispatchAssistantPrompt(
  projectId: string,
  text: string,
  provider?: 'codex' | 'gemini',
): void {
  window.dispatchEvent(
    new CustomEvent('hairuibo:assistant:compose', {
      detail: provider ? { projectId, text, provider } : { projectId, text },
    }),
  );
}

export function composeCharacterWardrobePrompt(characterName: string, characterId: string): string {
  return (
    `请严格按剧本真实时间跨度、生活处境与正文物理事件，为角色 ${characterName}（characterId=${characterId}）规划完整换装并精确绑定全部适用场次（严禁用默认形象从头穿到尾）。` +
    `1) 先用 agent_context 与 read_writing 读取 writing.scriptScenes（获知每场 scriptId、headingBlockId 与出场人物），并用 read_writing(storyId, documentId) 通读剧本正文；` +
    `2) 核算各场实际经历的天数/过夜/季节与天气变化（同一天连续无意外事件时保持连戏，跨天、转凉/下雨、居家/工作/会面/医院/正式场合按真实人换衣频率更换）；` +
    `3) 分析该角色的经济收入与生活习惯：富裕/讲究者勤换多套服装；若人设极其贫困、节俭或无条件换衣，也要随天数拆出同一套衣服“越来越旧、起皱发黄、袖口发黑污损”的递进形象；` +
    `4) 严密核对剧本正文事件：凡写到把水碰倒洒湿衣服出现水渍、淋雨湿透、沾染油污/颜料/泥点、撕破、受伤包扎或哭花妆容等，必须单建对应形象态，并在未洗换前的后续相关场次延续该状态；` +
    `5) 通过 createCharacterState / updateCharacterState 写清各状态 profileFields 与 metadata.appearanceNotes，再用 metadata.sceneLooks=[{scriptId,headingBlockId}] 精确绑定全部适用场次（保留 characterBehaviors、relatedAssetCards 等已有 metadata 键，同一场只绑 1 个状态，严禁猜 UUID）。` +
    `完成后汇报时间推算依据、生活处境分析、每套形象及对应场次清单。`
  );
}

export function composeEnsembleWardrobePrompt(workTitle: string): string {
  return (
    `请严格对照剧本时间线、人物生活处境与正文事件，为《${workTitle}》全剧角色规划贴近真实世界的分场服装演变并绑定全部场次（严禁任何主力角色一个默认形象从头用到尾）。` +
    `1) 先调用 agent_context 与 read_writing 读取 writing.scriptScenes（全部场次的 scriptId、headingBlockId），并用 read_writing(storyId, documentId) 完整读取剧本正文；` +
    `2) 根据日夜更替、隔夜跨天、天气（梅雨/暴雨/台风/初冬）推算每位角色何时连戏、何时必须换衣（主角一般 4-8 套，配角 2-5 套）；` +
    `3) 结合各人贫富处境与职业特点设计：条件较好或爱整洁者按天/场合多套轮换；极其贫困或无暇换洗的角色，同一套衣服须随剧情天数出现渐进变脏、褶皱发旧、磨毛破损等状态；` +
    `4) 捕捉剧本正文全部物理触发事件（例如打翻水洒身留下水渍、雨淋湿透、厨烟油渍、涂料泥点、伤口包扎、泪痕倦容），为其建出独立状态并一直延续到剧本写明换洗为止；` +
    `5) 调用 createCharacterState / updateCharacterState 写入 profileFields 与 metadata.appearanceNotes，并在每套非默认形象的 metadata.sceneLooks=[{scriptId,headingBlockId}] 完整绑定对应场次（保留已有 characterBehaviors 与 relatedAssetCards 等键，同角色同场仅 1 个形象，绝不猜 UUID）。` +
    `完成后按角色汇报每套服装的设计依据与覆盖场次。`
  );
}

export function composeLookSheetPrompt(
  characterName: string,
  characterId: string,
  stateName: string,
  stateId: string,
): string {
  return `根据当前作品剧本，为角色 ${characterName}（characterId=${characterId}）的「${stateName}」形象（stateId=${stateId}）生成并保存四视图。先读取该状态适用场次的正文、默认形象面部参考和当前状态外貌服装；保留同一张脸与体型，只改变剧本明确要求的年龄、发型、衣着、妆容和伤病状态。缺少剧情依据的造型不要自作主张。生成一张完整四视图总图，再裁切保存到这个 stateId，保留其他形象的资产。`;
}
