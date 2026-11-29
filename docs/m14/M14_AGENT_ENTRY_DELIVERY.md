# Hairuibo Agent 入口与角色三视图交付记录

日期：2026-11-14（Asia/Taipei）。口径：**以下为 Codex 交付物及自测陈述，仍待 harry 验收和用户在 app 内目视 verdict。** 不能用测试色块的入库结果代替真实 GPT 人物出图验收。

## 1. 做了什么、文件与提交状态

- Checkout：`C:\Users\MECHREVO\Desktop\hairuibo-ai-workstation`，分支 `integration/m14`。
- 实现 commit：`ca57584cadc319b8860d3b4b7a1606abffb93515`，`feat(agent): add scoped MCP entry and character three-view generation`。未推送、未合并、未打标签。
- 本次是在原断点继续。基线为 `2799dc044228467afc6adbc39ce688b05885655c`，未修改此前 FACS 工作。
- 已生成开发构建；未制作或安装新的发布安装包，未替换 `E:\dsh\Hairuibo\Hairuibo.exe`，未重启用户评审应用。测试只启动并关闭本次创建的独立 Electron 进程和新 profile。

采用官方 `@modelcontextprotocol/sdk@1.32.2`，提供 `generate_three_view`、`query_reference_db`、`generate_prompt`，额外提供只读 `agent_context`，让客户端先获取授权项目、角色状态 ID、当前提示词草稿和模型选项，不必猜 UUID。

本机入口是 Electron 自带 Node 模式运行的 stdio launcher，通过本机命名管道连接正常应用；正常应用仍是数据库和凭据的唯一持有者。首次使用须先在设置创建客户端令牌。已有应用运行时连接现有进程；应用未运行时可启动同 profile 的正常应用。Windows Electron GUI 进程会关闭标准输入，因此未将 GUI 主进程直接作为 stdio transport。

HTTP 使用 Streamable HTTP，显式启动，默认关闭；只允许选择回环或本机 `100.64.0.0/10` 网卡地址，不监听 `0.0.0.0`。每个令牌具有独立工具清单和项目范围。令牌/API Key 沿用 `CredentialVault` 的 OS 加密存储，设置库仅保存句柄与非秘密元数据。每次调用重验权限；撤销令牌停止其正在执行的任务。HTTP 也检查 Host/Origin、请求体大小和运行请求上限。

三视图：现有角色正面图为默认参考，也支持纯描述。先生成正面，再将生成的正面与原参考一起传给侧面、背面；三张全部成功后导入 Asset Engine，并在事务中替换 `PORTRAIT`、`SIDE_VIEW`、`BACK_VIEW` 三个引用。其他角色资产槽位不变，旧文件不删除。请求 ID 持久化：成功请求重放返回相同资产；开始过但未完成的请求拒绝自动再扣费。部分失败不替换现有引用。

提示词工具调用现有 `PromptWorkspaceService.generate`，然后逐镜头调用现有 `compile`，使用规划返回的配置及每一步的新 revision。未重写 Director Core，未修改其已有网络/语言/计费逻辑，也未触发视频执行。

### 修改现有文件的逐项理由

| 文件                                                       | 原因                                             |
| ---------------------------------------------------------- | ------------------------------------------------ |
| `apps/desktop/package.json`                                | 增加官方 MCP SDK、Zod 直接依赖                   |
| `pnpm-lock.yaml`                                           | 锁定新增依赖                                     |
| `apps/desktop/src/main/index.ts`                           | 注册入口、退出清理、显式测试 profile 支持        |
| `apps/desktop/vite.config.main.ts`                         | 构建独立 `agent-stdio.cjs` 入口                  |
| `apps/desktop/src/preload/index.ts`                        | 暴露新 typed Agent bridge                        |
| `apps/desktop/src/renderer/vite-env.d.ts`                  | 声明 bridge 类型                                 |
| `apps/desktop/src/renderer/settings/SettingsPage.tsx`      | 增加 Agent 设置区                                |
| `apps/desktop/src/renderer/settings/SettingsPage.test.tsx` | 既有设置导航从 15 项更新为 16 项                 |
| `apps/desktop/src/renderer/settings/settings.css`          | Agent 设置区表单样式，限定选择器                 |
| `apps/desktop/src/renderer/characters/tabs/AssetsTab.tsx`  | 增加三视图按钮及当前正面图引用                   |
| `apps/desktop/src/renderer/characters/use-state-assets.ts` | Agent 入库后刷新原有资产槽位                     |
| `packages/database/src/registry/app-setting-repository.ts` | 在既有设置白名单增加 `agent_entry`，无表结构迁移 |

### 新增文件

- `apps/desktop/src/main/agent/`：`contracts.ts`（校验与安全错误）、`settings.ts`（令牌与配置）、`server.ts`（MCP/HTTP）、`local-pipe.ts`（本机桥接）、`stdio.ts`（launcher）、`runtime.ts`（应用生命周期/IPC）、`image-provider.ts`（新生图 adapter）、`three-view.ts`（编排/重放）、`desktop-services.ts`（接入既有业务服务）。对应测试：`settings.test.ts`、`server.test.ts`、`local-pipe.test.ts`、`image-provider.test.ts`、`three-view.test.ts`、`desktop-services.test.ts`。
- `apps/desktop/src/shared/agent.ts`、`apps/desktop/src/preload/agent-api.ts`：共享类型和 preload。
- `apps/desktop/src/renderer/settings/AgentSection.tsx`、`AgentSection.test.tsx`：设置 UI 与测试。
- `apps/desktop/src/renderer/characters/ThreeViewControl.tsx`、`three-view-control.css`：角色页入口与局部样式。
- `scripts/agent/smoke.mjs`：隔离 Electron + 真 SDK 联通测试；仅该测试 bootstrap 替换图片服务为确定性 PNG，生产代码没有模拟出图分支。
- 本报告、`docs/m14/M14_AGENT_IMPLEMENTATION_PLAN.md`、`docs/m14/agent-entry/` 下的证据 JSON 和两张截图。

## 2. 本机 stdio、回归数字与配置

已用真实官方 SDK `Client`、`StdioClientTransport` 连到新构建 Electron，测试角色为“**MCP 测试角色（非生图）**”，位于测试 profile 的通用角色库。

证据：[SDK/Electron 记录](agent-entry/evidence.json)、[Agent 设置截图](agent-entry/agent-settings.png)、[角色资产截图](agent-entry/character-three-view.png)。最后一次运行时间为 **14:44:09–14:44:11**；测试服务随测试结束已关闭。

| 原条件 / 检查项                                | 当前观测数字                                                                                           |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 原软件没有 MCP 入口                            | stdio 初始化成功，列出 4 个工具；冷启动后仍列出 4 个                                                   |
| 没有生图配置                                   | `generate_three_view` 返回 `IMAGE_NOT_CONFIGURED`，0 次 provider 调用                                  |
| 纯描述三视图入库                               | 3 次模拟图片调用，依次携带 0/1/1 张参考；导入 3 张 PNG，绑定 3 个槽位                                  |
| 带正面参考图的三视图                           | 3 次模拟图片调用，依次携带 1/2/2 张参考；替换后仍为 3 个当前引用                                       |
| 同 requestId 重试                              | 不新增图片调用；应用重启后重放仍返回同 3 个资产 ID                                                     |
| 第二张模拟 HTTP 500                            | 本次只调用 2 次，没有背面调用/自动重试；原有 3 个引用完全保留；重复同 ID 返回 `THREE_VIEW_INTERRUPTED` |
| 参考库查询“微笑”                               | 总匹配 42，stdio 返回首 5 条；数据库 SHA-256 前后相同                                                  |
| Agent 最初只接规划，后又发现默认编译只选首镜头 | adapter 回归现在对 2 场景 / 3 镜头调用 3 次 compile，revision 8→9→10→11；规划仍只调用 1 次             |
| HTTP 最初取消通知落入另一个请求实例            | 红灯测试观测 aborted=false；现在 SDK 取消后原调用 aborted=true                                         |
| 项目关闭后再取消会抛 uncaught exception        | 红灯运行出现 1 个未处理异常；加入回归后 0 个未处理异常，后续 compile 0 次                              |
| 满载时取消被并发限制拒绝                       | 16 个调用同时运行仍接收取消（202）；其他令牌取消造成 0 个 abort，本令牌取消造成 1 个 abort             |

### 自动化与构建

| 检查                             | 实测结果                                                                                     |
| -------------------------------- | -------------------------------------------------------------------------------------------- |
| 全 renderer Vitest               | 159 文件，1881 测试通过，479.00 秒                                                           |
| 数据库包全量 Vitest              | 83 文件，1729 测试通过，15.66 秒                                                             |
| 最终 Agent + 设置目标回归        | 8 文件，44 测试通过，3.87 秒                                                                 |
| 原有 PromptWorkspaceService 回归 | 20 测试通过；与当时 Agent/设置测试一起运行共 63 项通过；后续新增满载取消测试另纳入上行 44 项 |
| desktop / database typecheck     | 两包均 exit 0                                                                                |
| desktop 全构建                   | exit 0；最后局部样式调整后 renderer 再构建 exit 0                                            |
| 新增 Agent TS/TSX 定向 ESLint    | 0 errors，15 warnings（非空断言/显式返回类型）；不称 lint 无警告                             |
| 提交钩子全仓 Prettier            | 首次报告 3 文件格式问题，调整后全仓通过；未跳过钩子                                          |
| Git diff whitespace 检查         | 提交前通过                                                                                   |

全 renderer 测试之后的变化为主进程取消/编译修正和新控件局部 CSS；主进程已跑上述最终目标回归、类型检查及新构建的 Electron smoke，CSS 已通过 renderer 构建与实机截图复核。未声称重新跑过第二轮完整 1881 项。

已有构建警告包括 world-map 循环导出、Three.js 静态/动态混合 import、大 chunk；Vitest 配置已有重复 `testTimeout` 警告。本次没有改动这些模块。

本地原始日志保存在 `.tmp/m14/agent-{renderer-tests,database-tests,final-tests,final-targeted,typecheck-desktop,typecheck-database,build,renderer-build,lint,smoke-final}.log`。不提交测试 profile、vault 或凭据。

复跑联通测试前，在此 checkout 构建 desktop 并执行 `pnpm native:ensure-electron`，再运行 `node scripts/agent/smoke.mjs`。当前脚本的真实只读参考库位置是 `C:/Users/MECHREVO/Desktop/hairuibo-reference-db/v1.9.2`；其他机器需调整该路径。Node 单测与 Electron 的 SQLite ABI 不同，本次 Node 单测使用 `.tmp/m14/node-sqlite-binding.cjs` 预加载正确 binding，Electron smoke 使用 Electron ABI；没有在运行的用户应用中换库。

### Codex 配置位置和配置行

已用 `Get-Item` 确认本机配置文件实际存在：**`C:\Users\MECHREVO\.codex\config.toml`**。本次没有修改它。

在新版应用 **设置 → Agent 入口 → 复制 Codex 本机配置** 获取准确配置；按钮从运行时读取 executable、app path、userData，避免猜安装位置或 profile。将复制内容加入上面的 TOML。源 checkout 结构如下；`<实际 userData>` 必须使用按钮返回值，不能把测试 profile 当作用户正式 profile：

```toml
[mcp_servers.hairuibo]
command = "C:\\Users\\MECHREVO\\Desktop\\hairuibo-ai-workstation\\node_modules\\.pnpm\\electron@33.4.11_supports-color@8.1.1\\node_modules\\electron\\dist\\electron.exe"
args = ["C:\\Users\\MECHREVO\\Desktop\\hairuibo-ai-workstation\\apps\\desktop\\dist\\main\\agent-stdio.cjs", "C:\\Users\\MECHREVO\\Desktop\\hairuibo-ai-workstation\\apps\\desktop"]
env_vars = ["HAIRUIBO_AGENT_TOKEN"]
startup_timeout_sec = 45
tool_timeout_sec = 900
[mcp_servers.hairuibo.env]
ELECTRON_RUN_AS_NODE = "1"
HAIRUIBO_AGENT_USER_DATA = "<实际 userData：由应用复制按钮提供>"
```

先在 app 创建客户端，选择授权范围与工具，再将该令牌提供给 **Codex 进程继承的环境变量** `HAIRUIBO_AGENT_TOKEN`。不要把令牌写入本报告、Git 或 TOML。当前已运行的 Codex 不会自动继承另一个终端新设的变量。本次验证的是官方 SDK 客户端联通，未改动或重启用户 Codex 来宣称其 UI 已连接。

配置键依据 [Codex 官方 MCP 文档](https://developers.openai.com/codex/mcp)；服务使用 [官方 TypeScript SDK](https://ts.sdk.modelcontextprotocol.io/server)。

## 3. Tailscale / Streamable HTTP 结果

已验证本机 HTTP：最后测试地址 `http://127.0.0.1:44475/mcp`，测试结束已关闭。只读客户端仅列出 **1 个**被授权工具，真实库查询返回 **3 条**；调用未授权工具被拒绝；撤销后返回 **401**；跨项目生成返回 `PROJECT_FORBIDDEN`。缺少鉴权、恶意 Origin、错误 Host、非 POST 方法也有回归覆盖。

**没有完成 Tailscale 跨设备联通。** 开发机未发现 `tailscale` 命令，也没有发现本机 `100.64.0.0/10` IPv4（证据 `tailscaleHosts: []`）。没有可报告的已验证远程地址；未安装 Tailscale、改防火墙或开放公网端口。

用户的 Tailscale 连通后，在 app 选择出现的本机 Tailscale 地址、启动服务，复制实际 `/mcp` 地址。远程 Codex 配置模板如下，地址必须换为 app 显示值：

```toml
[mcp_servers.hairuibo_remote]
url = "http://<app 显示的 Tailscale IP>:43127/mcp"
bearer_token_env_var = "HAIRUIBO_AGENT_TOKEN"
tool_timeout_sec = 900
```

每个远程客户端单独发令牌。没有给 Claude、cue 或 today 建适配器；它们的 MCP 兼容性未验证。

## 4. 测试角色三视图和入库结果

两批完整任务共导入 **6 张确定性测试 PNG**，每张 **64×64、154 bytes**；第二批成为正/侧/背三个当前引用。之后模拟失败任务未替换任何引用。截图中角色资产三个槽位均显示“已引用”，展开生成区后能读取已有正面参考图。

**真实 GPT 人物出图数量：0。** 用户已明确原三视图流程只是构想；本次新增配置尚无可用真实生图凭据，未挪用 DeepSeek 规划凭据、未替用户猜测付费模型。测试 bootstrap 的色块只证明请求、返回解析、入库和引用路径；不证明真实接口兼容性、人物一致性或生成画质。

新 adapter 采用 GPT Image 兼容接口：文本输入 `/images/generations`，带参考 `/images/edits`，`image[]` multipart，单图 `1024x1536`、PNG `b64_json`，每张超时 240 秒，不做自动付费重试。仅返回 URL 或不支持这些参数的第三方接口需要适配，不能宣称任意图像模型通用。参数依据 [官方 Images API](https://developers.openai.com/api/reference/resources/images)。

## 5. 与原稿不同、待决定事项与 app 内检查

原稿称复用“现有 GPT 生图 API／沈砚流程”，用户随后确认没有这段代码。因此新增独立生图 adapter 和设置；既有 Prompt/Video 商用配置和调用路径未改。多了一个只读 `agent_context` 工具用于获取合法参数。Windows stdio 采用自带 Node launcher + 应用内命名管道，外部仍是标准 MCP stdio。

输入目前支持“参考图为主、文字补充”和纯文字；不需要再定才能使用。用户仍需提供的实际运行条件是：在 app 内配置其生图接口地址/模型/Key，并连接所用的 Tailscale 网络。不要把 Key 发进聊天。

请在用户明确允许启动新版之后做以下目视检查；本次没有自行重启评审 app：

1. **设置 → Agent 入口**：确认新增区正常排版；既有 Prompt/Video 配置未变。填生图地址、真实支持的 GPT Image 模型和 Key，保存；再次打开只显示“已保存”，不应显示原 Key。
2. **角色库 → 通用角色库（或当前作品角色）→ 选择测试角色 → 角色资产**：使用可丢弃测试角色，先放入正面参考。展开“一键生成三视图”，核对“使用当前正面图作为参考”默认勾选，填写衣着/人物补充描述。
3. 点击“生成正／侧／背三张”，等待实际接口返回。确认正面、侧面、背面三个槽位出现引用；检查资产图像的人物身份、衣着、比例是否一致，侧面是否严格侧视、背面是否背对镜头。三张必须是独立图片。既有“三视图”拼图槽位本次不自动合成。
4. 模拟无效生图配置时应明确失败，旧三张引用保留。不要用新 requestId 重复真实收费测试来代替成功请求重放检查。
5. 新建只读客户端只勾选参考库查询：客户端只列出授权工具，查询有结果；生成工具不可用。另发生成客户端令牌后，用 `agent_context` 取得角色状态/项目 ID，调用 `generate_three_view`；相同 requestId 重放应返回同三个资产。
6. 在作品项目中，给生成客户端 `agent_context` 和 `generate_prompt` 权限。获取当前草稿与规划模型 ID，调用生成；核对返回 history 中包含计划每个镜头的编译版本，并与电影台/短剧台设置的语言相符。真实付费规划调用未在本次 MCP 冒烟中验收。
7. 撤销该客户端令牌后再次查询，HTTP 应为 401、本机连接应被终止。停止远程服务后该 HTTP 地址应不可用。
8. Tailscale 两端上线后用手机/另一台设备连接 app 显示地址；先 list/query，再用单独授权的测试角色做一次真实三视图。此项与真实出图完成前，远程可用性及人物一致性继续标记“待验证”。

本报告随后作为独立文档提交；实现 commit 见第 1 节，两个提交均留在本地。最终验收结论留给用户。
