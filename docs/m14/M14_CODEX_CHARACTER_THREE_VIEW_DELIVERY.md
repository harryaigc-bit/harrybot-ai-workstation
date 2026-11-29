# 当前角色上下文与 Codex 三视图入库交付记录

> 本文记录早期三次独立生图的实测。当前已改为单张总图生成后裁片、专用超分，旧的三图保存工具已替换，见 [单张四视图交付](M14_CHARACTER_SINGLE_SHEET_DELIVERY.md)。

2026-11-14，Asia/Taipei。**Codex 自称的交付与实测，视觉效果和最终 app verdict 待用户确认。**

仓库：`C:\Users\MECHREVO\Desktop\hairuibo-ai-workstation`；分支 `integration/m14`。
功能 commit：`2da9a68`，`feat(agent): use current character context and save built-in three views`。
未推送、未合并、未打 tag；安装包没有更新。前置实现见 [MCP 入口](M14_AGENT_ENTRY_DELIVERY.md) 和 [悬浮助手](M14_CODEX_FLOATING_ASSISTANT_DELIVERY.md)。

## 用户目标与入口的作用

用户要求在软件内直接说“给这个角色生成三视图”，助手应读取当前页面选中的角色、关联信息及已有图片，实际生成并写回角色资产。此前只有项目角色名称/状态编号的列表，助手不知道用户当前选中了谁；内置生图也只能显示在聊天中，没有角色入库操作。

原 Agent 入口是软件对外的操作接口，供本机外部 MCP 客户端或 Tailscale 远程客户端使用，令牌按项目和工具授权。内置 Codex 不需要手工开启远程 HTTP 或创建客户端令牌：它通过官方 SDK 内存 transport 复用相同业务服务。此轮又增加了仅在内置会话使用的参考图读取和生成图片入库工具。

现在接通的是角色三视图这一条具体写入链路，并非给 Codex 任意修改源码或所有业务数据的能力。其他模块的写操作仍需接入对应业务工具。

## 当前链路

1. 角色库 provider 发布当前角色、默认状态、项目/通用库范围和页签；发送指令时捕获一次。生成中切换页面不会改变目标。
2. 助手按当前页面自动连接对应范围。`agent_context` 提供完整已保存档案、外观扩展字段、所属合集、关联人物及关系说明、最多 50 条关联时间线、当前状态的资产引用，以及本会话生成图片的 ID/提示描述。
3. 角色有参考图片时，通过 `read_character_reference` 验证其绑定关系并读取实际图片，以原生图像内容交给模型，而非把图片 base64 塞进文字回复。
4. Codex 内置 image_gen 依次生成正面、90°侧面、背面三个独立图像；后两张使用生成的正面作一致性参考。
5. `save_character_three_view` 只接受当前会话持有的三个不同图片 ID，调用既有 Asset/Character 服务导入并绑定 `PORTRAIT`、`SIDE_VIEW`、`BACK_VIEW`。三个图片导入完成后才在事务中替换原引用；成功后通知原角色资产页刷新。
6. 请求编号由软件取当前用户消息 UUID，模型不用编造。相同参数在同一指令中重试返回同一组资产 ID，不再次导入。只在工具返回三个实际资产 ID 后报告入库完成。

原 `generate_three_view` 付费 API 通道保留，也会自动补充角色档案和已有参考图片。原界面“使用当前正面图作为参考”的勾选被保留；取消勾选会显式传 `useExistingReference=false`，防止自动补图覆盖用户选择。没有修改密钥、定价、计费或 Director Core。

## 实机证据和数字

隔离 profile：`.tmp/m14/codex-character-1794657315505/profile`。测试 app 使用独立隐藏窗口，未关闭或重启用户正在使用的评审窗口。

测试角色“沈砚 · Agent 测试”：28 岁、175 cm、中性外观、短黑发、灰 T 恤/黑长裤/白鞋；有“林知夏 · 关联测试”这一工作搭档及“老建筑修复项目”时间线。绑定的是此前生成的虚构亚洲中性正面参考照 `docs/m14/facs-photo-reference/asian-neutral-reference-v1.png`。测试数据只写入这个 profile。

证据：[真实生成全过程](codex-character/generation-evidence.json)、[保存重试](codex-character/replay-evidence.json)、[独立数据库计数](codex-character/database-counts.json)、[实际角色资产页](codex-character/character-assets.png)。

![三张实际生成图的排版对照，非软件截图](codex-character/three-views.png)

| 原条件 / 检查                                                        | 本轮观测                                                                                                                                                                               |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 找不到 6.1 Sol：启动逻辑先选了 npm CLI 0.155.1                       | 同机已有桌面 native CLI 0.160.1；旧版返回 6 个可见型号，新版返回 8 个，包含 6.1 Sol/Terra。改为先检查 PATH 中的 native 程序，再回退 npm wrapper；实际完整任务使用 **gpt-6.1-sol** 成功 |
| 只知道角色名称和状态 ID，不知道当前页目标                            | 无需在指令中重复姓名/状态 ID，助手实际读取当前选中角色，并准确复述年龄、身高、服装和与林知夏的关联；读取了绑定参考照和时间线                                                           |
| 内置图片停留在聊天，没有角色入库工具                                 | **174 秒，3 张实际生成图片，3 个实际资产 ID，3 个当前资产槽位引用**；第二个角色引用数为 **0**                                                                                          |
| 第一次实际保存时，模型编造的 requestId 不符合 UUID，校验拒绝后才改正 | 改为软件自动提供编号。最终跟进实测 **25 秒**，连续调用保存两次，**2 次完成、0 次失败**，两次返回相同三个资产 ID；没有传 requestId，没有新增生图                                        |
| 需要独立核实第二次保存没有重复导入                                   | 测试数据库最终 **7 个资产、3 条当前引用**：原参考 1 + 第一次完整生成导入 3 + 新指令的第一次保存导入 3；同一指令第二次重试新增 **0** 个资产，而非变成 10 个                             |
| 页面切换/跨角色、跨项目的风险                                        | 原生服务回归拒绝不匹配角色/状态及跨项目状态；UI 回归验证提交时携带选中角色和页签。另一测试角色没有被写入                                                                               |
| 自动参考可能覆盖手工取消勾选                                         | 新增核心与 UI 回归：明确取消后正面调用参考图数为 **0**，后续两张仍使用新正面锚点                                                                                                       |

第一次完整任务通过前确实出现过一次 UUID 校验拒绝，证据中保留该日志，没有删成“全程零失败”。自动编号之后的双保存实测已无该错误。三张图不是模拟 fixture，没有调用另配 Key 的生图 API。模型返回没有可核实的图像子型号字段，不能据此宣称这些图片使用 Image 2.0 或 2.5。

独立查看了三张图片：正面、侧面、背面方向符合要求，人物和服装基本一致；精细面貌和比例仍由用户目视验收，不宣称像素级一致。

## 文件变化与维护位置

此轮只改 desktop 包及测试脚本，无数据库 schema/其他包改动，无新增依赖。没有移动或删除原有文件。

| 文件（仓库相对路径）                                                                                 | 作用                                                                          |
| ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `apps/desktop/src/main/agent/character-context.ts`（新增）                                           | 从实际 Character/Asset 服务读取完整角色上下文、关系和时间线                   |
| `apps/desktop/src/main/agent/character-context.native.test.ts`（新增）                               | 生产迁移/真实数据库的资料读取和范围拒绝回归                                   |
| `apps/desktop/src/main/agent/codex-runtime.ts`                                                       | 捕获当前页、补充 context、注册内置参考图/入库工具、自动请求编号和图片归属校验 |
| `apps/desktop/src/main/agent/codex-session.ts`                                                       | 原生图像工具结果、三视图工作指令、工具集升级后开启新后端会话并保留本地记录    |
| `apps/desktop/src/main/agent/codex-tools.ts`                                                         | 允许内存 MCP server 扩展内置工具                                              |
| `apps/desktop/src/main/agent/codex-rpc.ts`、`codex-rpc.test.ts`                                      | native runtime 优先选择及回归                                                 |
| `apps/desktop/src/main/agent/desktop-services.ts`                                                    | 自动角色资料/参考图、受限参考图读取；内置生成结果复用既有导入/绑定事务        |
| `apps/desktop/src/main/agent/three-view.ts`、`three-view.test.ts`                                    | 档案/参考自动补全、保持重放幂等、显式关闭参考与正面锚点校验                   |
| `apps/desktop/src/main/agent/server.ts`、`contracts.ts`                                              | `agent_context` 可按角色/状态查询；可选参考开关，原四个外部工具继续兼容       |
| `apps/desktop/src/main/agent/runtime.ts`                                                             | 向内置 bridge 注入原有服务                                                    |
| `apps/desktop/src/shared/codex.ts`、`shared/agent.ts`、`preload/codex-api.ts`                        | 页上下文、图像提示描述、可选参考开关的 typed 契约                             |
| `apps/desktop/src/renderer/codex/page-context.ts`（新增）                                            | 设备内的当前角色选择快照                                                      |
| `apps/desktop/src/renderer/codex/CodexAssistant.tsx`、`CodexAssistant.test.tsx`                      | 发送时随页选择范围并携带角色快照                                              |
| `apps/desktop/src/renderer/characters/CharactersProvider.tsx`                                        | 活跃页面发布选择，不改变原布局                                                |
| `apps/desktop/src/renderer/characters/ThreeViewControl.tsx`、`ThreeViewControl.test.tsx`（测试新增） | 保留原勾选语义并回归                                                          |
| `apps/desktop/src/renderer/shell/AppShell.tsx`                                                       | 向助手传递实际活跃模块                                                        |
| `scripts/agent/codex-character-smoke.mjs`（新增）                                                    | 独立隐藏 profile 的真实账号/实际三视图完整测试；会使用 Codex 额度             |
| `scripts/agent/codex-character-replay.mjs`（新增）                                                   | 对该隔离 profile 验证重复保存，不重新生图                                     |

后续增加业务能力：外部 MCP 工具由 `shared/agent.ts`、`main/agent/server.ts` 和 `desktop-services.ts` 接入；仅针对内置会话生成图片的工具由 `codex-runtime.ts` 注册。页面选择快照由模块 provider 发布，原始资料从主进程服务重读，不信任 renderer 提供的档案正文。现有付费生图模型仍在 Agent 设置中配置；内置生图版本受 Codex 实际能力约束。

## 自动化和构建

| 项目                                      | 实测结果                                                                                                               |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 完整 renderer                             | **160 文件、1885 项通过，432.83 秒**                                                                                   |
| 最终 Agent + 全角色 UI + 悬浮助手目标回归 | **17 文件、97 项通过，7.44 秒**；包含完整 renderer 运行后新增的 1 项手工取消参考图 UI 回归，以及最后的核心参考逻辑修正 |
| desktop typecheck                         | 通过                                                                                                                   |
| 本次新增/改动核心与 UI 的 ESLint          | **0 errors、0 warnings**；外部 HTTP server 原有断言 warning 未计为新增代码的结论                                       |
| desktop 完整 build                        | 通过；随后最终 main 构建通过（4.96 秒），renderer 未在之后变更                                                         |
| 功能 commit 的完整仓库 Prettier hook      | 通过                                                                                                                   |

Node 24 测试使用已有隔离 SQLite preload `.tmp/m14/node-sqlite-binding.cjs`；未替换运行中 Electron 的 native binding。完整日志在 `.tmp/m14/codex-character-*.log`，不提交。测试中仍出现既有 Vitest 重复 testTimeout 和 Vite 大 bundle 提示。

可复现命令：

```powershell
pnpm --dir apps/desktop build
pnpm native:ensure-electron
node scripts/agent/codex-character-smoke.mjs
node scripts/agent/codex-character-replay.mjs .tmp/m14/<上一步的输出目录>
```

Tailscale 跨设备测试本轮未重跑。明确指定 Image 2.5 的付费 API 调用未验证。安装包未同步；用户正在运行的源码评审窗口也未重启，因此它尚未加载本次能力。

## 用户 app 内检查

需要用户允许后重启源码评审窗口，才能加载新代码。依据用户原始 Agent 指令：**“不重启用户正在跑的评审应用……等用户说重启再动。”** 本轮仅启动并关闭了自动化自己的独立隐藏 app。

1. 在角色库选择一个角色，填好并保存基础资料、外观设定和参考照。
2. 点 C 悬浮球，发送：`给当前这个角色生成正面、90度侧面、背面三视图，保存到角色资产。使用内置生图。`
3. 检查助手读取的是当前人物及所属范围；无需手工输入 UUID，也无需开启远程 MCP 服务。
4. 检查三张实际图像和“保存角色三视图完成”；角色资产页应出现正面、侧面、背面三个引用。确认其他角色没有变化。
5. 生成中切换到别的角色，检查结果仍写回提交任务时的原角色；任务不会随当前 UI 改目标。
6. 模型列表应包含 6.1 Sol/Terra。若本机 PATH 的 Codex 安装发生变化，需重新核对实际被选中的 runtime。

仍待产品决定：把同类写入能力继续接到哪些其他模块；此轮不把尚未提供业务工具的功能称为可执行。
