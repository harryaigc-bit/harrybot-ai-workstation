# Antigravity 创作入口 0.1.3–0.1.4 交付记录

日期：2026-11-16。本文为 Codex 自报交付记录，软件内目视 verdict 仍由用户给出。

## 目标与交付位置

用户要求 Antigravity 直接操作软件写剧本，并进一步要求开放软件的全部创作能力，与内置 Codex 共用业务权限。用户指定在已经安装的程序中验收，允许更新后直接打开程序。

- 源码：`C:/Users/MECHREVO/Desktop/hairuibo-ai-workstation`，分支 `integration/m14`。
- 安装程序：`E:/dsh/Hairuibo/Hairuibo.exe`，当前版本 **0.1.4**。
- 安装包：`C:/Users/MECHREVO/Desktop/hairuibo-release/Hairuibo-AI-Workstation-Setup-0.1.4.exe`。
- 安装包大小：**164,734,585 bytes**。
- SHA-256：`fda74f20122b8a62a10abf388cfccb304e25fd1a8425b148697dc8c311beacf3`。
- 既有评审资料目录：源码下 `.tmp/m14/codex-floating-review-20261114/profile`。没有改用空白资料目录替代用户的评审资料。
- 代码提交：`8a5230da8a784b5f31940c173a6ee66f7ee68851`（剧本读写），`3c35b8c`（跨模块创作入口）。**未推送、未合并、未打标签**。

## 原因与实现

### 连接成功曾经只代表文字会话可用

原来的 Antigravity 会话没有接通 Hairuibo 的业务工具，且使用纯文字创作指令，因此模型会要求用户复制正文。仅在提示词里要求“拥有权限”，不能让它读写页面。

0.1.3 将现有 Hairuibo MCP 服务通过 stdio 注入 Antigravity 的 ACP 会话。每次请求绑定项目范围和提交时的页面选择，已接入 `agent_context`、参考库查询、提示词与四视图生成，以及 `read_writing`、`write_work`、`write_screenplay`。

真实 CLI 的权限请求使用 `toolCall.name = mcp_hairuibo_<tool>`；它没有此前假定的 MCP `_meta` 字段。权限判断现在识别真实格式，只批准当前活动回合、当前授权项目、已注册 Hairuibo 工具的单次请求。文件、终端及其他 MCP 服务请求沿用限制。普通文字对话不要求调用工具。

剧本保存通过现有 Story / WorkLink / Screenplay 服务；修改已有内容必须先读取得到 SHA-256 revision。修改单个段落保留其余段落、ID、引用及场景关系，写入前使用 ScriptVersionService 创建可恢复的 BEFORE_AI_EDIT 检查点。过期版本、其他项目或其他剧本的段落均会被拒绝。界面先提交待保存的手工修改；执行期间发生新手工编辑时保留用户草稿并停止旧的自动保存。

### 创作范围扩展为可查询的现有业务目录

0.1.4 增加两项工具，Antigravity 和内置 Codex 共用：

1. `list_creative_actions`：先查询模块和操作，按精确 action 取得嵌套 requestSchema；支持分页。
2. `execute_creative_action`：只执行目录中的固定方法，将业务参数作为 JSON 传给现有 preload / IPC 处理器，复用其验证及服务。模型不能提交 JavaScript、SQL 或任意方法路径。

目录从 TypeScript preload 接口生成。共 **522 个操作、12 个模块**：

| 模块                                   | 操作数 |
| -------------------------------------- | -----: |
| writing                                |    176 |
| characters                             |     66 |
| assets                                 |     35 |
| database，包括表情/FACS 整体载入和保存 |    113 |
| map，现有地图/地点业务接口             |     69 |
| mapEditor，新版实时 3D 地图编辑器      |     10 |
| worldMapV2，地图目录/模板/交付         |      8 |
| portfolio                              |     10 |
| promptWorkspace                        |     14 |
| workflow                               |     10 |
| execution                              |      7 |
| comfyui                                |      4 |

内置客户端获得全部 9 项顶层 Hairuibo 工具。已经发给外部客户端的令牌不会自动增权；外部客户端需要在 Agent 入口中另选所需工具。创作目录排除密钥、计费/账号设置、安装和环境管理、项目删除/搬迁等管理接口，并过滤返回值中的凭据字段。请求自动填入当前 projectId/sessionId/requestId；只读与项目一致性检查仍然有效，执行前会再次检查主窗口的项目会话。

新版地图的地形和物体状态不在普通数据库 IPC 中，因此额外通过编辑器自身的 operations 接入：读取状态、采样、创建地图、修改高程、笔刷、创建物体、场景命令、扩展、撤销/重做、保存。编辑必须提供当前 worldMapId 和 expectedRevision；没有替换成旧地图数据库写入。角色、剧本、提示词等变更会通知相应页面重新读取，提示词有未保存手工草稿时先保存或拒绝操作，避免覆盖。

### 安装版 stdio 启动回归及证据

首次扩展目录后，真实安装版会话没有工具。独立 SDK stdio 客户端复现为 **Connection closed、0 项可用工具**，捕获子进程错误 **`Cannot find module 'electron'`**。原因是服务端工具声明引用了包含 Electron 执行代码的模块，使 stdio 子进程错误加载主进程依赖。

现在工具声明独立于执行实现：`creative-contracts.ts` 只依赖 Zod 和纯契约；`creative-tools.ts` 留在 Electron 主进程，项目访问通过参数传入。没有向 stdio 启动器额外安装 Electron，也没有让子进程直接访问数据库。

通过新的 NSIS 安装包更新后，同一个安装版 stdio 客户端成功握手、列出授权的 **3/3** 项顶层工具，并查询到 **522** 个操作、**12** 个模块。随后真实 Antigravity 会话完成了写入与恢复读取，见下表。

## 安装版验收数字

所有功能验收均连接 `E:/dsh/Hairuibo/` 下的 renderer；未启动源码应用做功能验收。创建独立测试项目和作品进行写入，没有用用户原来的作品作为写入目标。

| 检查                   | 之前的失败条件                                            | 本次结果                                                                                                                                                                                           |
| ---------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0.1.3 真实模型剧本写入 | 纯文字回复，不能写入写作台；最初权限格式不匹配时 0 个段落 | Gemini 4 Argon Medium，**73 秒**，4 次业务工具调用；保存 **10 个段落、219 个原始文本字符**，并显示在剧本页；主题“重逢与和解”、观众“成年观众”读回一致。UI 字数统计为 215，不能将 219 描述为 UI 字数 |
| 0.1.3 写作保护         | 不安全覆盖/错误归属需要验证                               | **7/7**：单段修改保留另 9 段、检查点恢复、过期 revision、跨项目、外来段落、只读、重开读回                                                                                                          |
| 0.1.4 stdio            | Connection closed；工具启动器引用 Electron                | **3/3** 授权工具可列出，522 操作目录可查询                                                                                                                                                         |
| 0.1.4 真实跨模块创作   | 修正启动器前 2 个模型回合均未写入，角色 0、笔记 0         | **175 秒**，**26 次成功工具调用、1 次工具失败**；创建“林舟”，标签“主角”，年龄 28 岁，人物资料含修表师/克制但重情；写入“灯塔线索”及指定正文，并读回                                                 |
| 0.1.4 恢复同一模型对话 | 重连后仍需证明工具可调用                                  | **72 秒、2 次成功调用**；保持同一 thread，读回林舟年龄/职业和笔记正文；本回合未请求修改                                                                                                            |
| 实时地图               | 只有数据库接口不能证明编辑当前 3D 场景                    | 高程设为 **55 米**，采样返回 VALID/55；建筑东向 **120 米**、北向 **180 米**，读回一致；保存 revision **1**，重开后数值和建筑仍一致                                                                 |
| 0.1.4 接口与边界检查   | 未验证各模块实际 handler / 权限边界                       | **19/19** 通过，详见下方                                                                                                                                                                           |
| 安装资源               | 不能只凭源码构建宣称已更新                                | 安装目录与打包目录 **1,989 个资源文件**逐一 SHA-256 比对，**0 个不一致**                                                                                                                           |
| 用户资料与界面         | 不能丢失旧对话或改变模型布局                              | 旧通用对话 thread 和消息 SHA-256 一致；原项目恢复；授权范围为当前项目；模型 **18** 个；两级选择器宽 **160 / 60 CSS px**                                                                            |

0.1.4 的 19 项检查包括：目录计数、嵌套 schema、设置/凭据/代码路径不可执行、顶层和嵌套跨项目参数、凭据参数、角色资料读写、人物关系读写、资产/资料库/提示词/作品集/工作流/执行任务/ComfyUI/地图目录的实际处理器应答、地图过期 revision 拦截、建筑坐标、高程和版本保存、只读时读可用但写被拒绝。

测试项目名为“Antigravity 全模块验收 20261116”，作品“雾港来信”。角色在测试合集下可查看，已关联故事阵容；该测试作品尚未锁定电影/短剧类别，测试合集是独立合集，不能据此声称已经验证 WorkLink 的类别锁定/合集绑定流程。该流程仍沿用现有软件规则。

本轮 0.1.4 共发起 4 个实测模型回合：启动问题阶段 2 次未写入，随后 1 次创作成功和 1 次恢复读取成功。没有用自动无限重发来掩盖失败；没有调用收费生图或 Director 规划接口进行本轮验收。

## 代码文件与检查

0.1.4 提交 `3c35b8c` 修改/新增以下文件：

- `package.json`、`apps/desktop/package.json`：版本 0.1.4，增加创作目录生成命令并纳入 build。
- `apps/desktop/tsconfig.json`：包含生成的 JSON 契约。
- `apps/desktop/scripts/generate-creative-catalog.cjs`：从现有类型生成目录，使用仓库 Prettier 配置保证输出可重复。
- `apps/desktop/src/shared/creative-actions.json`：生成目录，不应手工维护。
- `apps/desktop/src/shared/agent.ts`：两项新工具及变更事件。
- `apps/desktop/src/main/agent/creative-contracts.ts`、`creative-tools.ts`：独立契约和执行器。
- `apps/desktop/src/main/agent/server.ts`、`desktop-services.ts`：注册与派发，通用执行工具标记为可能有破坏性的业务操作。
- `apps/desktop/src/main/agent/gemini-session.ts`、`codex-session.ts`：创作指导和工具活动；Codex 工具版本升到 6。
- `apps/desktop/src/preload/agent-api.ts`：创作变更订阅。
- `apps/desktop/src/renderer/codex/CodexAssistant.tsx`：写入前提交和结构变更通知。
- `apps/desktop/src/renderer/characters/CharactersProvider.tsx`：角色与状态重新读取。
- `apps/desktop/src/renderer/prompt-workspace/PromptProvider.tsx`、`promptWorkspaceStore.ts`：手工草稿保护与外部结果读取。
- `apps/desktop/src/renderer/worldmap/creative-api.ts`、`WorldMapProvider.tsx`：当前地图编辑器业务入口。
- `apps/desktop/src/renderer/settings/AgentSection.tsx`：外部令牌可选的两项工具名称。

0.1.3 的剧本基础实现位于 `8a5230d`：新增 `writing-tools.ts`，并修改 `gemini-runtime.ts`、`gemini-session.ts`、`codex-runtime.ts`、`codex-session.ts`、`contracts.ts`、`desktop-services.ts`、`runtime.ts`、`server.ts`、`preload/agent-api.ts`、`shared/agent.ts`、`shared/codex.ts`、`renderer/codex/CodexAssistant.tsx`、`page-context.ts`、`settings/AgentSection.tsx`、`writing-desk/WritingDeskProvider.tsx`、`script/sheet-sync.ts`、`script/use-script-document.ts`，及相应 GeminiSession/助手界面测试文件和版本文件。可用 `git show --stat 8a5230d` 查看完整清单。

验证结果：

- Desktop `tsc --noEmit -p apps/desktop/tsconfig.json`：退出 0。
- 变更 TS/TSX 文件 ESLint：**0 errors / 10 warnings**。9 条为现存 non-null assertion，1 条为地图 API 工厂采用推断返回类型。
- 全仓 Prettier 提交检查：通过。首次生成器未应用仓库配置时格式检查失败，现已按配置生成并重新通过。
- Desktop main/preload/renderer、Electron 分发与 NSIS 构建：退出 0。
- Director Core 打包副本：**1,697 个文件**验证通过；FACS runtime bundle loader：**READY**。
- 依照用户“在安装软件内进行”的要求，没有执行源码 Vitest/renderer 测试套件；0.1.3 已更新的测试文件本轮也没有声称运行通过。不能将安装版抽验描述为完整 renderer 覆盖。
- 原有大 chunk、循环重导出及未配置签名证书的构建提示未在此范围内处理。

本次没有修改商用接口、模型选择来源、密钥或计费配置；没有重写 Director Core 或 MiniMax H3 skill。既有生图、超分和规划服务仍需其原来的配置和额度。

## 使用与目视验收

1. 在安装版打开作品项目，点击悬浮球，选择 **Antigravity**，授权范围选择 **当前项目**。内置客户端不用另发令牌；总设置的 Agent 入口继续服务外部 MCP 客户端。
2. 在写作台选中作品后发送：“读取这部作品的简介，直接续写下一场并保存到剧本页。”检查段落和存储结果，而非只看对话回复。
3. 发送：“为当前作品建立角色与人物关系，并把线索保存到写作笔记。”指定作品类别及目标合集能避免独立合集与作品绑定含混；检查角色姓名旁标签、基础资料和笔记正文。
4. 在数据库→场景库→作品地图，或作品集→地图，打开一张地图。发送：“读取当前地图，把指定建筑移到东向120米、北向180米并保存，报告读回数值。”检查编辑器中的实际建筑和重开后的保存版本。
5. 按需要测试提示词、四视图、工作流任务。这些操作已经在目录中接入，但本轮没有为验收执行付费生成，也没有逐项执行全部 522 个操作。**目录数量不是 522 项功能全部验收通过的声明。**

导入/导出保留现有原生文件选择窗口；需要用户选择文件时不会绕过。实时地图入口要求先有当前作品/地图；不会静默丢弃未保存地图。不可见的 UI 页面、原始存储协议和任意文件系统操作不因开放创作业务权限而自动开放。

后续新增创作接口时，修改现有 preload 类型与业务实现，再运行 `pnpm --filter @hairuibo/desktop creative:catalog` 并审阅生成差异；修改生成器可扩充模块规则。新增 Electron 执行依赖不得从 `creative-contracts.ts` 引入，以免再次破坏 stdio 子进程。

## 本机复核材料

以下材料在源码 `.tmp/m14/` 内，未提交用户资料、模型回复或令牌：

- `antigravity-writing-installed.json`、`antigravity-writing-guards.json`：0.1.3 模型与写作保护验收。
- `antigravity-creative-stdio-before.json`、`antigravity-creative-stdio-final.json`：stdio 失败/通过对比。
- `antigravity-creative-installed.json`：真实创作回合及读回结果。
- `antigravity-creative-guards.json`：19 项检查和模块计数。
- `antigravity-creative-persistence.json`：重开地图、角色可见性、同一模型对话恢复读取。
- `antigravity-creative-character.png`：测试角色页面截图。
- `antigravity-creative-resource-check.json`、`antigravity-creative-final.json`：安装资源比对与原资料恢复。
- `antigravity-creative-typecheck.log`、`antigravity-creative-lint.log`、`antigravity-creative-package.log`、`antigravity-creative-installer.log`：构建检查记录。

本轮没有执行 Tailscale 远程连通测试；已安装程序中的本机 stdio 和临时令牌 HTTP 业务调用已验证，临时验收令牌已撤销，HTTP 服务恢复测试前状态。
