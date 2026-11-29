# 角色形象与时间线 UI 需求交接

本文件用于后续交给 Opus 5.5 调整视觉设计。当前实现位于 `C:\Users\MECHREVO\Desktop\hairuibo-ai-workstation` 的 `integration/m14` 分支，版本 0.1.55。不要从空仓库重做，也不要回退现有角色、资产、助手或提示词功能。用户尚未给出本轮目视验收结论。

## 用户目标

一部电影里的同一个角色可以有多个形象：不同时间的年龄、换装、发型、妆容、受伤或淋雨状态。脸部身份仍属于同一个角色。角色时间线需要让用户清楚管理这些形象，以及每场戏具体使用哪个形象。

剧本转提示词必须读取对应状态的外貌、衣着与真实参考图片，并保存状态和素材关联到作品集。不能只关联姓名，也不能把所有场次都套用一张默认四视图。

## 视觉与布局约束

- 沿用软件现有黑白灰、蓝色强调、圆角、字体、按钮和弹窗风格；复用 `design-system.css` 的 token。
- 不新增解释性段落、教程、技术名词说明或“这个区域用于……”之类辅助文字。正常字段名、状态、按钮、错误信息可以保留。
- 主要界面用一列紧凑矩形卡片。默认收起，点击展开详细资料与操作，不能把整页变成长表单。
- 角色头部保留姓名、标签、保存状态与既有操作，增加紧凑形象选择器；不要改变窗口尺寸或缩放。
- 时间线页上半部分为“形象状态”，下半部分保留真实的“经历节点”。形象切换与人生经历是两种信息，不要把普通表情拆成新的形象。
- 单个收起卡片显示形象名、默认标记、服装摘要、适用场次数、四视图就绪状态。
- 展开卡片可查看当前形象总图、年龄、发型、面部、妆容/身体状态、适用场次，并提供编辑、角色资产、Codex 任务入口。
- 新建/编辑使用弹窗。适用场次必须可多选；长场名要换行或截断，不能把卡片撑出操作区。
- 角色资产页继续保持一个完整四视图总图位置，关联服装与道具放在下方。资产按状态隔离。

## 必须保留的产品行为

1. 新形象沿用同一个 characterId，拥有自己的 stateId；未填写的资料继承默认形象，当前状态的字段覆盖默认值。
2. 用户可以分别修改发型、发色、面部、五官、身体特征、上衣、下装、鞋、配饰、道具、年龄及妆容/身体状态。
3. 每场指定一个状态。同一角色在同一场不能分配两个状态；发生冲突时拒绝保存，并指出已使用的形象。
4. 默认状态承接未分配给其他形象的场次。不能按状态名、剧情日期或模糊标题猜测归属。
5. 状态拥有独立的四视图及关联资产；不能把默认四视图复制为新状态、伪装成已生成新造型。
6. 当前状态没有四视图时显示待补。生成新造型可以读取默认形象的面部特写锁定身份，但不能继承默认四视图里的旧服装。
7. “交给 Codex”和卡片上的 Codex 入口打开悬浮助手并预填当前角色/状态任务，用户发送后由助手执行。既有四视图 API 入口保留；不改变收费通道或登录账号。
8. Codex 先读剧本、状态和参考图，复用没有变化的造型，按实际需要创建状态并绑定场次，生成单张四视图总图后裁切入对应状态。
9. 既有用户资料、默认形象资产和其他场次都保留。禁止把测试形象写进真实项目。

## 现有接入位置

- `apps/desktop/src/renderer/characters/CharacterLooks.tsx`：形象卡片、新建/编辑、场次分配、Codex 任务入口。
- `apps/desktop/src/renderer/characters/character-looks.css`：形象布局及弹窗样式。
- `apps/desktop/src/renderer/characters/CharactersProvider.tsx`：状态列表与选择，角色页各页签共用。
- `apps/desktop/src/renderer/characters/CharactersU3.tsx`：角色头部状态选择器。
- `apps/desktop/src/renderer/characters/tabs/TimelineTab.tsx`：形象状态及既有经历节点。
- `apps/desktop/src/renderer/characters/tabs/AssetsTab.tsx`：当前状态资产，默认面部特写可作为身份参考。
- `apps/desktop/src/renderer/codex/CodexAssistant.tsx`：`hairuibo:assistant:compose` 事件打开 Codex 并预填任务。

## 数据与接口契约

形象使用既有 `CharacterState`，不另建角色库。已接入的公开创作动作名称是 `listCharacterStates`、`getCharacterState`、`createCharacterState`、`updateCharacterState`，模块为 `characters`；通过 `list_creative_actions` 获取参数，`execute_creative_action` 执行。不要把模块名前缀拼进 action 名字。

`createCharacterState` 已支持一次事务写入 `profileFields`、`generalNotesOverride`、`metadata`，失败不会残留半个形象。`updateCharacterState` 使用同样的字段；合并 metadata 时必须保留其他键。

```json
{
  "sceneLooks": [{ "scriptId": "实际剧本文档UUID", "headingBlockId": "实际SCENE_HEADING块UUID" }]
}
```

该 JSON 作为字符串保存在状态 `metadata`，由 shared-types 的 `characterLookScenes` / `withCharacterLookScenes` 读写。后端验证场次属于当前项目且剧本有效，并拒绝同角色的重叠分配。复制形象会保留造型字段、清除场次分配；项目克隆/导入要映射这两个 ID。

新建形象没有必要复制图片。图片通过既有资产引用关联到 stateId，角色页面切换状态后所有资产读写都使用所选 ID。`agent_context(stateId)` 返回有效资料、状态列表、当前状态资产及独立的 `identityAssets`（默认面部特写），不能混用二者。

## 提示词与作品集边界

这里的视觉调整不得拆掉已经接通的后端链路：

- `script-character-selection.ts` 按文档及场标题块 ID 选中状态，未分配时用默认形象。
- `fact-projection.ts` 将外貌、身材、发型、脸、服装、鞋、饰品、道具、年龄和当前状态放入公开 Core 字段。
- `prompt-character-assets.ts` 每次重建该状态的自动图片引用，清除前一个状态的自动引用，保留用户手动素材。
- Codex 规划适配器传真实 image input，不将本地路径冒充模型已见图片。不支持图片的规划模型会明确报错。
- 作品集角色绑定保留 stateId、所需素材及对应状态快照。“一键同步”按每条关联的状态同步，不能把不同造型全部改回默认图。

## 目视验收

同一角色创建“日常”和“雨夜”两个状态，只让雨夜绑定指定场次。切换角色资产应切换对应 stateId；刷新后状态和场次关系仍存在。雨夜四视图未生成时不能显示“已就绪”。打开 Codex 的任务必须包含当前角色与雨夜状态 ID。

随后分别从两个场次构建提示词上下文：身份 ID 相同，状态、服装、图片引用不同；旧状态的图片不能累积进新上下文。新增或修改状态不能更改既有剧本、提示词正文或作品集时间线。

回归入口和本轮实际结果详见同目录的 `M14_CHARACTER_LOOK_CONTINUITY_20261121.md`。调整后运行相关 Renderer 测试、类型检查，并在隔离 profile 的实际程序中截图检查窄窗口、展开卡片和编辑弹窗。

妆容 / 身体状态单独保存在状态 metadata.appearanceNotes（文字，最多 4000 字），不覆盖原 generalNotesOverride。有效资料按默认状态继承这个可见状态备注；原有剧情备注、人物弧光不会被映射成外貌字段。
