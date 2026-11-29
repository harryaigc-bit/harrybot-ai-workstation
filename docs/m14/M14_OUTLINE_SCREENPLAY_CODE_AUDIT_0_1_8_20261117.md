# 大纲与剧本代码链路审查及交付记录（0.1.8）

2026-11-17。按 Codex 自述记录；最终界面仍待用户目视验收。用户在移除剧本页“撰写下一场”后发现大纲仍有撰写内容，要求深入分析代码。

源码根目录：`C:\Users\MECHREVO\Desktop\hairuibo-ai-workstation`；分支 `integration/m14`。

实现 commit：`685b96e63acc0bd3651bdda79841c7d13e139d9c`。本地提交，未推送、未合并、未打标签。

## 实际复现

在 `E:\dsh\Hairuibo\Hairuibo.exe` 的 0.1.7 安装版打开《长街灯火：栖霞里19号》→大纲：

- 6 幕、24 张场卡，每张都有一个“撰写”状态；左侧另有 22 个“未撰写”。
- 场卡统计为已撰写 1、撰写中 1、未撰写 22；6 个幕标题区显示已撰写计数，分别为 1、0、0、0、0、0。
- 同一作品的 MAIN 剧本实际有 173 段、20130 字，24 场生成正文均可从剧本目录定位。
- 26 个场景标题中，2 个旧空标题有 sceneId，24 个真实生成标题没有 sceneId。
- 仅 5 段有 sceneId：2 个标题、2 个空 ACTION、1 个 126 字 NOTE。旧逻辑把这个 NOTE 当成正文，给第 1 场标“已撰写”。
- 在独立测试作品通过安装版 MCP 调用 `write_screenplay`，显式提供 sceneId 被旧 schema 拒绝；校验前后 revision 一致，没有写入。

证据：源码根目录 `.tmp/m14/outline-writing-before-20261117.json`、`outline-writing-before-20261117.png`、`outline-writing-agent-before-20261117.json`。这些本机文件含私人作品资料，没有提交。

## 根因与完整调用关系

### 1. 三个界面概念曾共用“撰写”用语，但职责不同

剧本页的开始/继续卡片来自 `script/sheet-layout.ts → sheet-dom.ts`，用途是手工插入空标题及正文行。0.1.7 已移除生产页面对该布局的调用，实际 `ScriptEditor` 使用空辅助布局。

大纲残留的文字来自 `outline/SceneCard.tsx` 的状态标签、`OutlineNav.tsx` 的状态副标签、`OutlineBoard.tsx` 的幕级计数。它们没有调用模型、没有创建剧本的点击入口。上一轮删除剧本辅助卡片没有删除这套独立状态模型，所以大纲仍显示。

全仓检索确认，`planAux` 在生产源码中已没有调用方；旧底层辅助绘制函数及控制器能力仍保留供现有低层测试使用。它们与当前大纲的状态不是同一个渲染来源。

### 2. 智能体可写正文，却不能携带场景关联

真实写入链为 `gemini-session/codex-session → desktop-services.invoke → invokeWriting(write_screenplay) → ScriptService.addBlock/updateBlock → t_script_block`。

旧 `apps/desktop/src/main/agent/writing-tools.ts` 的严格 blocks schema 仅接受 id、type、text；没有 sceneId，新增段落也没有转发绑定字段。模型即使提供已知场景 ID 也会遭 schema 拒绝，因此智能体新增的正文通常没有永久场景关联。

手工编辑器通过标题的 sceneId 为后续段落确定归属。这两种写入方式都保存到同一个剧本文档/段落系统，差别发生在接口允许的字段上，并不存在另一个必须点击“撰写下一场”才能调用的智能体写作引擎。

### 3. 大纲将“绑定状态”错误地解释为“撰写完成度”

旧 `outline-loader.ts` 的 `statusOf` 只读 `getScriptNavigatorItems().boundBlocks`：无绑定=未撰写；有非标题非空文字=已撰写；其他=撰写中。

这同时带来三个错误：

1. 已保存但未绑定的真实正文被当成没写。
2. NOTE 等备注也被算成完成正文。
3. 导航器读取失败被 `.catch(() => null)` 吞掉后，也会把所有场景显示成未撰写。

另外，`packages/screenplay-engine/src/scene-navigator-service.ts` 本来用于融合绑定和发现跨文档冲突，它会遍历当前作品的多个剧本文档。大纲直接把它的聚合结果作为当前 MAIN 稿的完成度，调用层语义不正确。该导航服务本身仍有绑定管理用途，本次没有更改其契约。

### 4. 实时刷新还存在独立的既有缺陷

静态审查发现 `use-outline.ts` 不订阅智能体写作/结构变化通知。即使简单增加父级 reload，已展开的 `SceneEdit` 字段也不会自动同步新的 initial 值；Beat 和场景目的有各自的局部读取生命周期，角色出场变更则可能来自 characters 模块。

**这组实时刷新问题本次未修改，也未宣称通过验证。** 需要单独处理脏草稿保护、场景字段同步、Beat/目的失效刷新和角色关联通知。不能靠每次智能体写一个剧本段落就全量重载大纲来处理，否则会增加重复查询且不能保证展开中的编辑字段正确。复核时曾准备过局部监听，最终撤回；`use-outline.ts` 与修改前一致。

## 本次修改与边界

按用户之前删除撰写入口和简化界面的要求，移除大纲的整套撰写状态模型、查询、标签、计数及状态专用 CSS，不是 CSS 隐藏。每幕只保留实际场景数，场卡继续编辑大纲资料。删除场景的确认不再根据错误状态声称“没有正文”，统一说明标题和正文保留、关联解除；删除幕的影响检查与确认仍保留。

`write_screenplay` 新增可选 `blocks[].sceneId`，在新增和更新时转发。显式 ID 必须属于当前作品的完整、未删除场景结构，拒绝同项目其他作品的场景；校验在同一事务中完成。省略该字段的旧调用兼容，更新时不抹掉已有绑定。现有项目/文档/段落归属校验、revision 冲突检查、编辑前版本与事务保持。

新契约示例：从 `read_writing.outline` 读取场景 ID，然后为场景标题和已知归属的正文传入 sceneId。不要猜 UUID，也不要按标题自动给旧原稿写入永久绑定。本次没有迁移、重绑或重写用户的 173 段原文；旧正文继续使用既有只读目录定位。

| 修改文件（相对源码根目录）                                          | 内容                                                    |
| ------------------------------------------------------------------- | ------------------------------------------------------- |
| `apps/desktop/src/main/agent/writing-tools.ts`                      | 场景关联输入、同作品校验、写入转发和工具描述            |
| `apps/desktop/src/renderer/writing-desk/outline/outline-model.ts`   | 删除 SceneStatusKind/status 字段及标签函数              |
| 同目录 `outline-loader.ts`                                          | 删除 navigator 依赖与状态推导/吞错回退                  |
| 同目录 `SceneCard.tsx`、`OutlineNav.tsx`、`OutlineBoard.tsx`        | 删除场卡/导航状态和幕级已撰写计数                       |
| 同目录 `OutlineTab.tsx`、`RemoveUnitDialog.tsx`                     | 删除依赖撰写状态的移除判断，保留内容保护与真实影响确认  |
| 同目录 `OutlineTab.test.tsx`                                        | 无状态标签、无 navigator 查询及影响文案回归用例         |
| `apps/desktop/src/renderer/writing-desk/script/sheet-controller.ts` | 删除确认不再声称大纲会变回未撰写，描述实际关联/正文影响 |
| `apps/desktop/src/renderer/writing-desk/writing-desk.css`           | 删除废弃状态样式                                        |
| `package.json`、`apps/desktop/package.json`                         | 0.1.7→0.1.8                                             |

没有移动或删除既有源码文件，没有新增产品解释段落，没有改模型选择、密钥、计费或商业 API 通道。原有脏文档未纳入提交。

## 安装版验证数字

所有功能检查使用已安装程序，不启动源码评审应用；模型提示调用 0 次。

| 检查                 | 修改前 0.1.7                 | 修改后 0.1.8              |
| -------------------- | ---------------------------- | ------------------------- |
| 大纲场卡撰写标签     | 24 个，1/1/22 状态与正文脱节 | 0 个                      |
| 左侧未撰写标签       | 22 个                        | 0 个                      |
| 幕级已撰写计数       | 6 个                         | 0 个；6 幕均显示实际 4 场 |
| 场卡可展开编辑       | 原有能力                     | 24/24 场，标题输入可达    |
| 真实正文目录逐场定位 | 原有能力                     | 24/24 标题、选中状态一致  |
| 正文辅助撰写卡片     | 0.1.7 已删除                 | 继续为 0 个               |
| 显式 sceneId 写入    | schema 拒绝                  | 修改、新增均可保存        |

通过安装版 MCP 在独立测试作品执行 7 项检查，7/7 通过：

1. 原有标题/正文加入绑定，段落 ID、类型、文字不变，产生编辑前版本。
2. 后续修改省略 sceneId，原绑定保留。
3. 不存在的场景拒绝，revision 不变，没有部分写入。
4. 同项目另一个作品的场景拒绝，revision 不变。
5. 不带 sceneId 的旧式新增调用仍可保存。
6. 过期 revision 继续被拒绝。
7. 新增标题和正文均保存显式 sceneId。

测试前后用户原作完整文档 SHA-256 一致：`19dc1fa594b5c0f50643c40bc170d24f3bde2377fbd4fcdf00ca5165eba45047`；173 段原稿、131 条 Antigravity 对话、作品与角色列表校验一致。手动滚至第 12 场，目录选中正确。renderer 异常 0 个。已恢复原项目，打开大纲页，可见安装版窗口 1 个。

测试脚本有两次准备阶段错误，均已修正后重跑：旧 schema 的 MCP 校验错误返回文本而非 JSON；新建测试作品不自带第一幕，脚本最初误用 `.acts[0]`。前者修正错误解析，后者复用测试作品并显式创建幕，兼容 acts/records 返回形状。均未写入用户原作。

## 工程检查和安装包

- Desktop `tsc --noEmit -p apps/desktop/tsconfig.json`：退出 0。
- 修改的 TS/TSX 文件 ESLint、Prettier 与 `git diff --check`：退出 0。
- 源码 renderer/Vitest：未运行，沿用用户要求在已安装软件中验证的约束；更新后的源测试通过类型检查，不能视为已执行 Vitest。
- Desktop 构建、NSIS 打包和安装器：退出 0；Director Core 1697 文件校验，FACS 加载器 READY。构建的地图循环导出/动态导入和大包提示仍存在，本次未改动地图。
- 安装资源逐文件 SHA-256 比对：2006 文件、0 差异，EXE 一致。
- 没有重跑付费模型创作，没有验证模型在自然语言任务中一定会选择传入 sceneId；已验证实际 MCP 契约及数据库保存行为。

安装器：`C:\Users\MECHREVO\Desktop\hairuibo-release\Hairuibo-AI-Workstation-Setup-0.1.8.exe`，168292533 字节。

SHA-256：`01795d94ff02ef0b29d16ac78a87eed8e538cab358ddab2f8f9b62f1e81d326f`。安装包与已安装程序均已更新，已打开 0.1.8。

本机证据位于 `.tmp/m14/`：`outline-integrity-outline-20261117.cjs/.json` 为大纲 24 卡检查；`outline-integrity-installed-20261117.cjs/.json` 为剧本 24 场/原稿/对话；`outline-writing-agent-20261117.cjs` 及 `outline-writing-agent-{before,after}-20261117.json` 为接口前后回归；`outline-integrity-{scroll,resources,final}-20261117.*` 为同步、安装资源和最终数据保护；`outline-integrity-final-20261117.png` 为已目视复核的安装版大纲截图。临时客户端令牌仅在内存使用，测试结束已吊销，未写入证据。

## 用户目视检查

在当前已打开的“大纲”页，场卡及左侧不应出现已撰写/撰写中/未撰写；幕标题区只显示场数。点几张场卡仍可编辑标题、地点、时间和概要。切到“剧本”，点第 1、12、24 场，应显示原有正文；不应出现开始/继续撰写卡片。
