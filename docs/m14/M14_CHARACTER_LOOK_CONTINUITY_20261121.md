# 角色形象时间线与提示词连续性交付记录

日期：2026-11-21（Asia/Taipei）。工作目录：`C:\Users\MECHREVO\Desktop\hairuibo-ai-workstation`，分支 `integration/m14`，基线 commit `fc816c2`。本轮版本 0.1.55，未创建新 commit，未推送。既有工作树另有改动，未回退或覆盖。

本文为 Codex 自测记录，最终 UI 和新生成图像的目视结论由用户给出。

## 目标

角色绑定不能只传名字。同一角色需要按剧本场次管理不同服装、发型、年龄、妆容等形象状态，再由 Codex 读取剧本、默认身份与对应状态生成独立资产；生成提示词时读取当前状态资料和真实图片，保存到作品集时保留该状态。

用户要求角色时间线先优化，沿用软件现有风格，不添加解释性 UI 段落。用户同时提出可以将 UI 需求交给 Opus 5.5；已提供独立交接文件 `CHARACTER_LOOKS_UI_HANDOFF_FOR_OPUS_20261121.md`，视觉设计可继续调整，保留本轮接通的数据链。

## 原问题及证据

1. `CharactersProvider.tsx` 每次取 `character.defaultStateId`，并把默认状态发布为助手当前页。已有多状态 CRUD 没进入正常角色页面；角色资产始终围绕默认状态读写。
2. `CharacterService.getEffectiveProfile` 注释描述默认值继承，实际直接返回当前状态字段；新换装状态的脸、身高和其他身份资料容易丢失。
3. `fact-projection.ts` 只把简介、性格、说话方式、动作习惯等传给 Core，遗漏已有 `profileFields` 的面部、服装、发型、鞋、道具等。
4. `buildWorkspaceDraft` 没有读取角色状态的资产引用。Codex 规划适配器声明 `multimodal:false`，`turn/start` 只构造文本，没有构造 image input。即使数据库有关联图像，也不能由旧 Codex 适配器读取。
5. 作品集角色快照只读取默认形象，工作级同步还把同一角色的所有关联指向同一个默认快照，无法保留不同造型。

内核调查的澄清：公开 Core 的 neutral 入口初始 `built.attachments=[]` **不代表后续规划总是丢图**；runtime 的 ContextDistiller 会按模型能力和阶段重新选取图片。实测真正失败条件是旧适配器声明不支持图片。没有修改 vendor、node_modules 或封装 Core 2.1.1；保留 Core 的素材选择、省 token 策略、连续性验证及分段逻辑。

## 实现

### 角色库与状态归属

- 角色头部加入紧凑形象选择器，各页签、角色资产、助手当前页共用所选 stateId。
- 角色时间线增加一列可展开的形象卡片，收起显示名称、服装摘要、场次数及四视图状态；展开提供图像、年龄、发型、面部、妆容/身体状态、场次及操作。展开后才读取预览图片字节。
- 新建/编辑使用弹窗，支持年龄、发型、发色、面部、五官、身体特征、上衣、下装、鞋、饰品、道具、妆容/身体状态和适用场次。已删除/变更的原场次仍可在弹窗解除关联。
- 既有人生经历节点继续保留，名称与形象状态区分。未新增教程或解释性段落。
- 使用现有 CharacterState；场次分配存入 metadata 的 `sceneLooks:[{scriptId,headingBlockId}]`，不另建角色或数据库。后台验证有效剧本及 SCENE_HEADING 所有权，同角色同一场拒绝重复分配。复制形象保留造型字段、清除场次分配；项目完整克隆/导入映射文档和场标题块 ID。
- 默认状态承接未分配场次。新状态未填写的资料继承默认值，明确填写的字段覆盖默认资料。原默认形象和资产不复制、不覆盖。
- createCharacterState 可在同一事务内写入资料、备注和场次分配；无效资料或场次会回滚，不残留半成品状态。

### Codex 与生图

- 时间线“交给 Codex”及卡片的 Codex 按钮打开悬浮助手，预填角色/状态任务，用户发送后执行。任务包含实际 ID、读取剧本、复用造型、分配场次、读取默认脸部参考、生成单张四视图总图并保存到对应状态等要求。
- `agent_context(stateId)` 返回有效状态资料、状态列表/适用场次、当前状态资产，以及独立的 `identityAssets`（同角色默认面部特写）。不能把其他角色的图片作为继承参考。
- API 生图入口保留。新状态没有独立面部参考时可使用默认面部特写锁定身份，衣着与妆容按当前状态资料。当前状态四视图没生成就显示待补，不拿默认四视图充数。
- 四视图仍一次生成一张完整总图，再裁切和独立超分；保留原生图通道、当前账号和密钥配置。

### 提示词与作品集

- 按剧本文档和场标题块 ID 解析角色状态，未分配使用默认形象；不根据状态名字或故事时间猜测。
- 有效资料映射到公开 Core 的 appearance、body、hairstyle、face、clothing、shoes、accessories、carriedItems、generalState 和 currentState。
- 自动选择当前状态四视图；没有总图时读取其已有合适图片，必要时单独加入默认面部特写，标明 identity 用途。切换状态时删除旧状态的自动引用，保留用户手动选择的素材。subjectBindings 始终关联真实 characterId。
- 真实图片通过原素材字节读取/hash/项目目录检查传入，保留来源和版本。Codex 规划现支持 image input 的 data URL/HTTPS 格式，拒绝把本地路径当图像；规划模型不支持看图时明确提示选择 Codex 或支持图片的规划模型，不静默略过。
- 在既有规划适配边界补充保存的外貌/服装连续性事实及“当前附件 → 角色状态”映射，并去重相同附件；保留 Core 对各阶段、省 token 和附件复用的选择，不强行每阶段重发全部图像。
- 保存到作品集时携带 stateId 及该角色使用的参考素材。状态快照保存对应形象名与肖像，工作级同步按每条关联的状态分别同步，避免全部回到默认形象。已有不可变快照和历史记录保留。

## 验证

使用真实 profile 的隔离副本，先将当前实库通过 SQLite backup 复制到私有目录。测试形象只在副本里创建，未写入真实项目。复制的图片均校验 SHA-256，读取到的仍是现有资产。

### 实机程序

在 0.1.55 打包应用中使用《长街灯火：栖霞里19号》的林知夏：

- 从 1 个默认状态新增为 2 个状态；新增测试状态“雨夜外套·隔离验证”，绑定第一场，填写黑色防水短外套及低马尾。
- 通过真实 UI 保存、切换形象，刷新后状态及场次关系保留。
- 新状态自身图片引用为 0，默认形象资产引用完全不变，界面准确显示待补四视图。
- 点击 Codex 按钮，悬浮助手预填任务包含新 stateId，并要求保留其他形象资产。没有提交生成任务。
- 构建所选场的真实提示词上下文，自动选中测试 stateId、正确服装及发型；本场读取 5 张真实图片、全部具备实际 modelInput，并明确绑定角色。其中测试角色只借用默认面部特写作为 identity，其余角色读取自己的四视图。
- 打开新状态的 API 四视图弹窗，默认身份图片可见，“使用角色参考图”勾选。未调用生图接口。

证据：`.tmp/m14/looks-ui-result.json`、`looks-ui-state.png`、`looks-ui-dialog.png`、`looks-identity-reference.png`。

### 真实 Core 的失败/通过对照

使用公开 Core 及确定性模型夹具，同一份含图片、状态“雨夜形象”、服装“黑色防水外套”的上下文：旧 text-only 能力声明向规划阶段发送 0 张图；改用图像能力后实际规划请求携带 1 张图，未重复发送，同一次规划通过 Core 验证（errors=0）。独立 Codex RPC 测试确认该媒体进入 `turn/start.input` 的 `{type:"image",url:"data:image/...;base64,..."}`，本地磁盘路径被拒绝，失败后连接仍可继续使用。

`character-look-context.test.ts` 同时验证场次选状态、继承身份、覆盖服装、重复场次拒绝、非法场次拒绝且资料无部分写入。`character-state-snapshot.test.mjs` 验证两个造型保留各自快照，整部作品同步后仍不会串用。

以上为确定性回归及实机资料读取验证，本轮真实模型/生图调用为 0。未替用户批量生成新造型、未重新生成既有提示词，也未宣称新造型的视觉一致性已经完成目视验收。

### 自动检查

- 角色 Core、提示词 engine/domain、作品集 domain：39 个文件、349 项通过。
- Desktop 角色库/悬浮助手/提示词/作品集 Renderer 与相关 Main：32 个文件、361 项通过。
- shared-types / IPC contracts：13 个文件、133 项通过。
- Portfolio production 原生测试：原有批次 123 项通过，新增状态快照 1 项通过，共 124 项；最后对快照、克隆/导入、清除、提示词填充的 12 项再次通过。
- Prompt engine 原生模式/编译/契约测试：68 项通过。
- 不重复计数合计 **1035 项通过**。最后单独重跑展开卡片相关 30 项，亦通过。
- shared-types、character-core、ipc-contracts、prompt-domain、prompt-engine、portfolio-domain、portfolio-production、desktop 类型检查均通过。
- 本轮文件 ESLint 无错误。Main / Renderer 构建、打包资源 READY、封装 Core 1697 文件校验和 NSIS 构建通过。
- 既有构建警告仍包括 world-map 循环 chunk、Three.js 混合导入/大 chunk、未配置签名；测试中仍有原有 Vite 配置重复 testTimeout、React SSR useLayoutEffect 警告，均未扩大本轮修改范围。
- 初次原生测试遇到 shared-types 新增星号重导出的 Node20 CJS 命名导出问题，已改成显式导出并重跑通过。新增权限测试的图片解码使用独立 mock，真实资产字节读取及图片显示由隔离应用另行验证。完整 Core 前后对照耗时约 22 秒，单独设置 30 秒超时后跑通，未增加网络重试。

没有不能运行的必需测试。未真实提交新一轮模型或生图任务，因此最终生成图片的视觉一致性仍待用户目视验收。

## 安装与真实项目核对

已更新并打开 `E:\dsh\Hairuibo\Hairuibo.exe` **0.1.55**，安装后与打包产物的 **422 个 dist 文件**逐一核对哈希一致。窗口停在林知夏的“角色时间线”，已展开默认形象，现有完整四视图正常显示。

安装包及 blockmap 已同步至 `C:\Users\MECHREVO\Desktop\hairuibo-release\`。最终安装包：`Hairuibo-AI-Workstation-Setup-0.1.55.exe`，204,187,581 字节，SHA-256：`B8A2D3EEFD9743B634D6FCB52C73A375078A93359163A7D6AD6437C70ECC2A9A`。桌面目录与构建目录安装包哈希一致。

最终更新前数据库备份：`C:\Users\MECHREVO\AppData\Local\Hairuibo-Recovery\20261121-manual-workflow\before-ca7cb819-cc84-4c29-87b3-17a47ad87898.db`。

更新及实际页面检查后，对真实数据库与备份逐表比较：除重启正常更新的 `t_project.updated_at/last_opened_at` 外，全部创作表完全一致。仍为 9 个角色状态、44 个资产、5 份作品角色快照、68 个段、18 条角色关联、10 条提示词绑定；真实项目没有创建测试形象，没有改写剧本或提示词。证据：`.tmp/m14/looks-live-result.json`、`looks-live-db-result.json`、`looks-live.png`。

本轮中间 0.1.54 安装包的清理操作被自动审批审查拒绝，工具仅返回 `blocked by policy`，没有更具体理由。没有改用其他方式删除，文件保留；最终 0.1.55 可正常使用。

## 本轮文件

新增：

- `packages/shared-types/src/character-looks.ts`：场次分配格式及读写。
- `apps/desktop/src/renderer/characters/CharacterLooks.tsx`、`character-looks.css`：卡片与编辑弹窗。
- `apps/desktop/src/main/ipc/prompt-character-assets.ts`、对应 `.test.ts`：当前状态图片选取与切换清理。
- `packages/prompt-engine/src/character-look-context.test.ts`、`character-look-guidance.ts`：连续性事实/图片映射与公开 Core 回归。
- `packages/portfolio-production/tests/character-state-snapshot.test.mjs`：不同状态快照同步回归。
- 本报告与 `CHARACTER_LOOKS_UI_HANDOFF_FOR_OPUS_20261121.md`。

修改：

- `packages/shared-types/src/index.ts` 导出；`character-core/src/types.ts`、`character-service.ts`、`character-state-repository.ts`、`character-project-lifecycle-contributor.ts` 状态继承/验证/复制/生命周期。
- `packages/ipc-contracts/src/requests.ts`、`responses.ts`、`apps/desktop/src/main/ipc/character-handlers.ts` 原子创建资料及可见形象备注；`apps/desktop/src/shared/creative-actions.json` 更新真实创作参数目录（仍为 522 个动作）。
- 角色 Renderer 的 `CharactersProvider.tsx`、`CharactersU3.tsx`、`tabs/TimelineTab.tsx`、`tabs/AssetsTab.tsx`、测试夹具及 `CharacterEntryPoints.test.tsx`、`CharacterTabs.test.tsx`。
- `apps/desktop/src/renderer/codex/CodexAssistant.tsx` 打开并预填任务；Main agent 的 `character-context.ts`、`character-context.native.test.ts`、`desktop-services.ts`、`codex-session.ts`、`codex-planning.ts`、`codex-planning.test.ts`。
- Prompt engine 的 `fact-contract.ts`、`script-character-selection.ts`、`fact-projection.ts`、`director-bridge.ts`、`director-bridge.test.ts`；Main 的 `prompt-fact-readers.ts`、`prompt-context-builder.ts`、`prompt-workspace-service.ts`；`m14-character-timeline.native.test.ts`。
- Portfolio domain 的 `character-snapshot-contract.ts`；production 的 `character-source.ts`、`character-snapshot-repository.ts`、`character-binding-mutations.ts`、`character-binding-service.ts`、`character-snapshot-remap.ts`、`prompt-fill-service.ts`；Renderer 的 `portfolio-character-panel.tsx`。
- 根及 desktop `package.json` 版本 0.1.55。

没有删除、移动现有产品文件。没有修改计费、登录密钥、模型目录选择或 vendor 内核。测试仅通过夹具/mock 使用解码、CLI 及生图边界；真实图片字节读取和页面预览另经隔离应用验证。

## 用户检查

1. 角色库 → 角色 → 角色时间线：检查形象卡片及经历节点布局。展开默认形象应看到现有四视图。
2. 新增一个确有剧情依据的换装状态，填写服装/妆容并勾选适用场次。角色头部切换状态，再打开“角色资产”，应进入该状态自己的资产页。
3. 点击“交给 Codex”规划必要形象；或展开具体状态点击“Codex 生成四视图”，核对助手任务后发送。生成后应落入该状态，不改变其他状态图像。
4. 专注该作品，从对应场次生成提示词。日志应显示角色及状态、参考图数量；图片应随状态切换，服装不应沿用上一场。实际新生成的文字和图像仍请用户目视验收。
5. 保存到作品集对应场，检查角色页的形象标签、素材引用；不同状态的两个段各自同步后仍应保持不同形象。

妆容 / 身体状态单独保存在状态 metadata.appearanceNotes（文字，最多 4000 字），不覆盖原 generalNotesOverride。有效资料按默认状态继承这个可见状态备注；原有剧情备注、人物弧光不会被映射成外貌字段。
