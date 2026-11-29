# Hairuibo 悬浮 Codex 助手交付记录

后续进展：同日已定位到旧 npm CLI 0.155.1 被优先调用，改用本机已有 native CLI 0.160.1 后实际使用 6.1 Sol 完成角色三视图生成与入库。下面保留早先阶段的观测；其模型列表不能作为账号全部权限的结论。最新功能、数字和限制见 [当前角色三视图交付记录](M14_CODEX_CHARACTER_THREE_VIEW_DELIVERY.md)。

日期：2026-11-14（Asia/Taipei）。本报告记录 **Codex 自称的实现和实测结果，最终界面 verdict 待用户目视确认**。

源码：`C:\Users\MECHREVO\Desktop\hairuibo-ai-workstation`；分支：`integration/m14`。
功能 commit：`874aa41`（`feat(agent): embed floating Codex chat with managed image generation`）。**未推送，未合并，未打 tag。**

## 1. 用户目标与实际入口

用户需要在 Hairuibo 中发送指令，由本机已登录的 Codex 执行，直接看到过程、回复与图片。此前只配置外部 MCP 客户端，不能满足这个交互目标。用户进一步要求：聊天暂时与原有界面隔离，以悬浮球／桌宠入口展开，风格参考 Codex 和工作站。

现在工作站右下角有可拖动的黑色 **C 悬浮球**，点击展开非模态聊天面板。没有增加左侧导航模块；原有窗口比例、业务页面和付费 API 路由保持原样。收起面板不取消任务，停止按钮才发送取消。当前项目与通用角色库分范围保存对话；执行期间不能切换范围。

此处新建并恢复的是 Hairuibo 自己的 Codex 对话，不同步用户当前 Codex 桌面聊天记录。支持连接状态、流式回复、工具进度、账号返回的模型列表、新对话、断开、停止，以及内置生图的显示与下载入口。

截图：[悬浮对话与实际图片](codex-assistant/preview.png)。数字证据：[verification.json](codex-assistant/verification.json)。

## 2. 实现边界与文件

本次只改 desktop 包，不改数据库 schema，不新增依赖，不修改用户全局 Codex 配置。原有 MCP 实现见 [上一份交付报告](M14_AGENT_ENTRY_DELIVERY.md)。

| 文件（相对仓库根目录）                                    | 本次改动                                                                                                 |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `apps/desktop/src/main/agent/codex-rpc.ts`                | 启动本机官方 Codex App Server，stdio JSON-RPC、分片读取、断线处理和安全错误；图片响应限 64 MiB           |
| `apps/desktop/src/main/agent/codex-session.ts`            | 账号/模型、对话恢复、流式回复、工具调用、请求去重、取消状态与图片事件                                    |
| `apps/desktop/src/main/agent/codex-tools.ts`              | 官方 MCP SDK 内存 transport，复用现有四个工具及其业务校验和取消信号                                      |
| `apps/desktop/src/main/agent/codex-images.ts`             | 将 Codex 生成图片复制到应用自己的存储，校验输出目录、32 MiB 上限和 PNG/JPEG/WebP 类型；使用不透明图片 ID |
| `apps/desktop/src/main/agent/codex-runtime.ts`            | 主进程生命周期、项目权限、严格 IPC 校验和本机对话存储；图片读取仅限当前对话已有 ID                       |
| `apps/desktop/src/main/agent/runtime.ts`                  | 注册助手并在应用退出时清理                                                                               |
| `apps/desktop/src/shared/codex.ts`                        | 共享消息、状态和桥接类型                                                                                 |
| `apps/desktop/src/preload/codex-api.ts`                   | typed IPC bridge，包括图片读取                                                                           |
| `apps/desktop/src/preload/index.ts`                       | 暴露 `window.hairuiboCodex`                                                                              |
| `apps/desktop/src/renderer/vite-env.d.ts`                 | 声明 bridge                                                                                              |
| `apps/desktop/src/renderer/codex/CodexAssistant.tsx`      | 悬浮球、独立 portal 面板、输入/模型/范围/停止、图片与下载链接                                            |
| `apps/desktop/src/renderer/codex/codex-assistant.css`     | 仅 `hrb-codex-*` 选择器，不覆盖原有页面                                                                  |
| `apps/desktop/src/renderer/shell/AppShell.tsx`            | 在现有模块树旁挂载助手，跨模块保持会话                                                                   |
| `apps/desktop/src/main/agent/codex-rpc.test.ts`           | 协议分片、错误脱敏、启动期停止错误分类和进程退出                                                         |
| `apps/desktop/src/main/agent/codex-session.test.ts`       | 11 项生命周期、恢复、去重、取消、过期事件、默认模型与图片测试                                            |
| `apps/desktop/src/main/agent/codex-tools.test.ts`         | 真实 SDK 参数拒绝与业务取消传播                                                                          |
| `apps/desktop/src/main/agent/codex-images.test.ts`        | 图片复制/读取、目录越界与非法内容拒绝                                                                    |
| `apps/desktop/src/renderer/codex/CodexAssistant.test.tsx` | 3 项展开/发送/收起、拖动和图片下载链接测试                                                               |

App Server 子进程禁用其他 MCP 连接、Apps、shell 和多智能体；线程使用 read-only sandbox 与 never approval。工作站修改只能通过已有业务工具进入。内置 image generation 单独启用，由 Codex 管理生成输出。没有从 renderer 暴露任意文件读取能力；原始 provider 错误、凭据和 token 不进入工作站日志或 UI。

对话存于所用 profile 的 `codex-assistant/<projectId>.json`，图片存于 `codex-assistant/images/<opaque UUID>`。快照使用递增 revision，防止迟到 IPC 响应覆盖新的流式内容。相同请求 ID 不重发模型任务；取消只重试特定启动期停止请求，不重试生图或业务调用。

## 3. 原条件、定位证据和当前数字

实机验证通过 Playwright CDP 操作隔离 Electron 窗口中的真实悬浮面板，使用本机真实 ChatGPT 登录和 Codex 模型；没有用模拟回复或模拟生图代替下表的实测。

| 原来失败条件 / 检查项                                                                                                 | 当前观测及数字                                                                                                                                                                                                                                                  |
| --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 用户只能在外部 MCP 客户端发指令，软件内无聊天入口                                                                     | 新增 1 个可拖动悬浮入口，0 个新增导航模块；面板内实际调用工作站工具并显示结果                                                                                                                                                                                   |
| CLI 默认配置是 `gpt-6.1-sol`，账号模型列表没有它，真实 turn 返回 HTTP 400，0 次业务工具执行                           | 从账号返回的 6 个模型中采用 advertised default `gpt-6-astra`，并在 thread/start 与 turn/start 显式传入；真实默认模型回复“已连接”                                                                                                                                |
| 需要验证助手真正访问资料库，而非仅输出猜测                                                                            | 最终默认模型真实调用 `agent_context` 和 `query_reference_db`，查询“微笑”、pageSize=3，匹配 **42 条**，返回 **3 条标题**；状态 ready、error=null                                                                                                                 |
| 内置生图事件原先没有呈现路径                                                                                          | 19:09:33 完成 **1 张实际图片**，耗时 **39 秒**，原图 **1254×1254**；面板 img.complete=true；独立生图 API 配置没有用于此测试                                                                                                                                     |
| 需要验证重连和应用重启后图片可用                                                                                      | 断开重连恢复同一 thread，保留 **1 张图片**；随后仅重开隔离测试 app，仍恢复同一对话和 **1 张图片**；读取原图 data URL 长度 **2,961,490 字符**                                                                                                                    |
| 快速停止在任务启动期返回 `No active turn to interrupt`，曾立即进入 error；仅等待通知时又触发约 **10,229 ms** 停止超时 | 独立 App Server 探针证实 turn/start 已返回 inProgress 时，首次 interrupt 仍返回 -32600；延后 500 ms 再发停止成功。现在识别这一个安全错误，只每 200 ms 重发停止、最多等待 10 秒；实际面板快速停止 **441 ms** 返回 ready，error=null，并显示 **1 条“任务已停止”** |
| 停止后需能继续使用                                                                                                    | 同一对话停止后再次实际查询，仍返回上述 **42 / 3** 结果，图片仍为 **1 张**                                                                                                                                                                                       |
| 迟到停止 RPC 或旧 turn 结束事件会污染当前状态                                                                         | 新增有意义的回归；迟到停止失败测试修改前 1 项失败（error），修改后 ready；过期 turn 完成和工具请求不终止当前任务                                                                                                                                                |

查询返回标题为：`微笑`、`AU6 · 脸颊上提与眼睑压缩`、`AU12 · 嘴角上拉`。

只读查询与内置生图通过上述真实链路验证。此轮没有再次付费执行 Director 提示词生成或三视图入库；它们使用前次已有业务链路，不能把“内置图片显示成功”写成“三视图已进入角色管理页”。

## 4. Image 2.5 的准确口径

用户追问 Image 2.5 后核对了官方发布页和 API 模型文档。2.5 有 `gpt-image-2.5-flare` 和 `gpt-image-2.5-sunburst`，官方发布页说明面向 ChatGPT、Work 和 Codex 提供。

但本机 App Server 的内置 image generation 可调用参数没有指定图像子型号的字段；`imageGeneration` 结果也没有可核实的 model 字段。**这次真实出图只证明内置 GPT Image 可用，不能证明或保证这张图来自 2.5 Flare / Sunburst。** 软件因此只标 `GPT Image`，不伪造“2.5 已选中”。本机技能/部分 Codex 指南仍写 gpt-image-2，与 2.5 发布信息不是同一层面的型号选择保证。

现有“总设置 → Agent 入口 → GPT 生图”已有模型字符串输入，原有 API adapter 将该值原样传入 Images API。需要明确指定 2.5 时，可以在支持它的接口上配置上述 API 型号；需要该接口的 Key/额度。本轮没有提供此配置或实际调用它，不能将 API 型号可填写算作付费 2.5 出图已验证。没有把内置生图失败静默转到付费 API。

核对来源（2026-11-14）：

- [官方 Images 2.5 发布说明](https://openai.com/index/introducing-chatgpt-images-2-5/)
- [Flare 模型](https://developers.openai.com/api/docs/models/gpt-image-2.5-flare)
- [Sunburst 模型](https://developers.openai.com/api/docs/models/gpt-image-2.5-sunburst)
- [Codex 图像生成说明](https://learn.chatgpt.com/docs/image-generation?surface=app)
- [App Server 协议与生命周期](https://learn.chatgpt.com/docs/app-server)

## 5. 自动化、构建和未覆盖项

| 检查                            | 结果                                                         |
| ------------------------------- | ------------------------------------------------------------ |
| 最终完整 renderer Vitest        | **160 文件，1884 测试通过，408.45 秒**                       |
| 最终新增主进程核心回归          | **4 文件，16 测试通过，0.671 秒**（renderer 另含 UI 3 项）   |
| desktop TypeScript              | `pnpm --dir apps/desktop typecheck` 通过                     |
| 本次新代码及 AppShell 的 ESLint | 0 errors、0 warnings                                         |
| desktop 完整 build              | 通过；随后最终取消逻辑的 main 重构建也通过（4.25 秒）        |
| commit 前仓库 Prettier hook     | 通过                                                         |
| Electron native ABI             | `pnpm native:ensure-electron` 验证 Electron 33 / ABI130 通过 |

renderer 完整测试命令为 `pnpm --dir apps/desktop exec vitest run src/renderer`。主进程新增回归为 `vitest run src/main/agent/codex-session.test.ts src/main/agent/codex-rpc.test.ts src/main/agent/codex-tools.test.ts src/main/agent/codex-images.test.ts`。

Node 24 跑测试需要隔离 Node ABI137 SQLite binding，使用已有 `.tmp/m14/node-sqlite-binding.cjs` preload；未替换运行中 Electron 所用 binding。测试环境另指定只读参考库 `C:\Users\MECHREVO\Desktop\hairuibo-reference-db\v1.9.2`。构建仍有既有大 bundle 提示；Vitest 配置原有重复 testTimeout 提示也未在本任务中调整。

本次没有修改其他包，不重复跑未改包的全量测试。没有做 Tailscale 外部设备连通、本轮没有真实付费三视图入库、没有验证明确指定 2.5 的真实 API 调用，也未在其他操作系统实测。下载链接的目标和文件名已自动化检查；系统实际下载保存交互仍待用户检查。

完整临时日志位于本 checkout 的 `.tmp/m14/`：`codex-floating-renderer-final.log`、`codex-floating-final-core.log`、`codex-floating-final-typecheck.log`、`codex-floating-final-lint.log`、`codex-floating-final-build.log`、`codex-floating-main-build.log`。它们未提交。

## 6. 用户在 app 内的检查步骤

此次只启动隔离源码评审 app，没有更新或重装 `E:\dsh\Hairuibo\Hairuibo.exe`。评审 profile 为 `.tmp/m14/codex-floating-review-20261114/profile`，CDP 仅绑定 `127.0.0.1:9340`。最终窗口已打开；原有软件业务数据没有用于这些测试。此 profile 显示的测试对话可以用面板右上角“新对话”清空，不影响其他 profile。

1. 在当前源码评审窗口找到黑色 **C 球**；拖动到另一位置，确认松开不会误展开。点击展开；确认原来左侧栏和页面布局未改变。
2. 顶部看到“已连接 · ChatGPT 已登录”；下方模型列表来自当前账号。收起后再展开，确认记录仍在。
3. 输入 `查询资料库里的“微笑”，返回总数和前3条标题`，应看到读取项目/查询进度和实际 **42 / 3** 结果。
4. 输入 `生成一张窗边灰猫照片，只用内置生图`。应生成并显示图片；点击下载，检查系统保存交互与原图。此项会使用 Codex 生图额度。
5. 对同一对话图片提出小幅修改需求，检查实际内容与显示；这项多轮编辑的视觉效果尚未做实机验收。
6. 发送一条较长的文字任务，立即按方形停止按钮；应返回可发送状态，随后还能继续查询。收起面板本身应继续任务。
7. 断开再连接，确认对话与图片仍能恢复；没有登录时应明确提示先在本机 Codex 登录。
8. 若要明确使用 2.5，配置原有 Agent 生图 API 的具体型号，再从角色管理页测试三视图生成和三个资产槽位。内置聊天图片不会自动声称为已入库。

仍待用户决定：是否以后给内置生图增加“导入角色/素材”的直接操作，以及是否需要单独的 API 生图型号选择 UI。本轮没有为未知平台做适配器，没有把未验证子型号显示为已验证能力。
