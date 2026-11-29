# Gemini 剧本对话交付记录

日期：2026-11-15。以下为 Codex 的实现与测试记录；实际使用效果仍由用户在软件内验收。

## 用户最终要求

“我实际只需要他能够在软件内对话就行了，我让 gemini 写剧本。”

Gemini 作为悬浮球里的文字创作对话入口，使用本机 Google 登录。保留现有 Codex 入口。用户此前关于 Gemini 控制项目、查询角色、调用 Director Core 的探索，不再作为这次 Gemini 对话的要求。

## 环境、提交与安装状态

- 源码：`C:\Users\MECHREVO\Desktop\hairuibo-ai-workstation`，分支 `integration/m14`。
- 实现提交：862fd52d061ed4a39a1d78acb0ad67e91ff92f8e。
- 推送状态：未推送；未合并、未打标签。
- 官方 Antigravity CLI `agy 1.5.9`：已安装至 `%LOCALAPPDATA%\agy\bin\agy.exe`。下载源来自 Google 官方安装脚本指定的清单，执行前通过清单 SHA-512 校验。没有改用户 PATH 或 shell 配置。
- 已构建源码版；`E:\dsh\Hairuibo\Hairuibo.exe` 和安装包未更新。
- 用户已确认加载新版；源码评审窗口已使用原 profile 重新打开。实测 Gemini 状态 ready、Google 本机登录、返回 3 个 Gemini 选项、输入框可用，无项目授权范围控件。未向用户实际对话加入测试消息。隔离验证窗口已正常关闭。

## 先前失败条件与证据

1. 官方旧 Gemini CLI `0.68.0` 能完成 ACP 初始化，但创建会话返回 `-32000`，公开原因开头是 “This client is no longer supported for Gemini Code Assist for individuals”。因此浏览器登录完成后，旧个人账号通道仍不能建立模型会话，实测成功写作轮次为 0。
2. 旧试作还用 `oauth_creds.json` 是否存在判断登录；官方 CLI 支持系统凭据库，该判断会误报。本版交给官方连接程序验证，不读取、复制或输出凭据。
3. 旧试作要求 HTTP MCP 能力并绑定当前项目。最终要求只需要文字对话，已移除这些依赖。ACP 只需协商 v1，会话的 `mcpServers` 是空数组。

Google 官方 Gemini CLI README 说明个人 Free / Google AI Pro / Ultra 用户已迁至 Antigravity CLI；Antigravity 官方 ACP 文档支持个人 Google 登录及自定义客户端。本机真实验证取得可用会话和模型后才记录为已连接。

## 实际行为

- 悬浮球展开后可选择 Codex / Gemini；Gemini 显示实际可用的 Gemini 模型。
- Gemini 直接接收对话文字，流式展示回复，支持停止、开启新对话、断开和本机历史恢复。
- 本机这次返回 3 个 Gemini 选项：Gemini 3.8 Flash 的 High / Medium / Low。代码过滤其它提供方模型，未硬编码虚构可用模型。
- Gemini 对话不附带页面、角色或项目资料，也不连接软件 MCP 工具。用户需要把创作素材放进对话。
- Gemini 历史独立保存在 app profile 的 `gemini-assistant/chat.json`。官方 CLI 自己的会话数据位于独立的 `~/.gemini/hairuibo-chat-<profile hash>/`；凭据继续由 Google 的共享登录管理。
- 使用独立空工作目录、CLI 专用权限配置与 plan 模式；对 ACP 工具权限请求返回取消。未接入软件写入、图片生成或单独计费的 API 通道。
- Codex 保留原有工具、图片读取和历史。复核发现切换提供方可能重置 Codex 所选范围，已把范围状态上移到外层，并增加回归用例。

## 实测数字

| 检查                                   | 结果                                                                               |
| -------------------------------------- | ---------------------------------------------------------------------------------- |
| 旧 Gemini CLI 个人账号路线             | 创建会话被服务拒绝；成功写作 0 轮                                                  |
| 官方 agy ACP 建立会话                  | 成功；返回 3 个 Gemini 选项                                                        |
| 生产会话代码：中文短剧场景             | 4.088 秒返回，状态 ready，无错误                                                   |
| 同一会话：保留人物并修改最后一句对白   | 3.597 秒返回“许夏：……好久不见。”，状态 ready                                       |
| 生产会话代码：断开后恢复               | 同一会话编号，4 条消息保留                                                         |
| 隔离 Electron：从文本框提交中文短剧    | 3.662 秒返回，2 条消息；当前模型为 Gemini 3.8 Flash Low                            |
| 隔离 Electron：Gemini → Codex → Gemini | Codex 输入区可见；返回后 Gemini 原有 2 条消息保留                                  |
| 隔离 Electron：完整关闭并重新启动      | 同一会话编号，2 条消息和原回复恢复                                                 |
| 隔离 Electron：停止一次长篇回复        | 点击停止后 0.029 秒恢复 ready，无错误；未等待完整长篇生成                          |
| 独立工具权限探针                       | 发出 1 次工具请求、1 次权限请求；权限被拒绝，测试目标文件创建数 0                  |
| Codex 范围回归                         | 修正前 GENERAL → Gemini → Codex 错误落到 project-1；修正后最后一次连接仍是 GENERAL |

上述创作内容都是测试文本，使用隔离 profile，没有写入用户剧本。模型调用使用本机 Google 登录的账号额度，没有配置 API Key。

软件内实测截图：

![隔离窗口中的 Gemini 剧本回复](assets/gemini-chat-20261115.png)

## 测试与构建

- `pnpm --dir apps/desktop exec vitest run src/renderer src/main/agent`：176 个文件 / 1946 项通过，402.34 秒。使用现有隔离 Node SQLite binding hook，保留 Electron 原生 binding。
- 上述整组回归后补充模型过滤和 Codex 范围回归，最终针对性运行：`gemini-rpc.test.ts`、`gemini-session.test.ts`、`CodexAssistant.test.tsx` 共 3 个文件 / 17 项通过，1.51 秒。
- 最终 desktop typecheck：通过。
- 最终修改源码与测试 ESLint：0 错误、0 警告。
- 最终完整 desktop build：通过；main 5.97 秒，两个 preload 260 / 155 毫秒，renderer 4.07 秒。
- 只读代码复核：指出 1 个 Codex 范围切换问题；增加失败用例并修改后，复核无剩余问题。
- 已知仓库提示：Vitest 配置存在重复 `testTimeout`；构建有既存循环依赖和大 chunk 提示，未造成此次检查失败。
- 不把上述“完整回归后的针对性补测”写成又一次完整回归。安装包验收尚未进行，本次未构建或覆盖安装包。

## 最终文件清单

以下源码路径均相对于源码根目录：

- `apps/desktop/src/main/agent/gemini-rpc.ts`：发现官方 agy、受限 ACP stdio 传输、错误分类。
- `apps/desktop/src/main/agent/gemini-session.ts`：文字会话、模型选择、流式回复、停止、恢复与权限拒绝。
- `apps/desktop/src/main/agent/gemini-runtime.ts`：独立历史、CLI 配置、受验证 IPC、安装／登录入口。
- `apps/desktop/src/main/agent/gemini-rpc.test.ts`、`gemini-session.test.ts`：对应行为测试。
- `apps/desktop/src/main/agent/runtime.ts`：注册和关闭 Gemini 对话运行时。
- `apps/desktop/src/main/agent/codex-runtime.ts`：导出已有校验 schema 供复用。
- `apps/desktop/src/preload/codex-api.ts`、`apps/desktop/src/preload/index.ts`：独立 Gemini 通道及 preload API。
- `apps/desktop/src/shared/codex.ts`、`apps/desktop/src/renderer/vite-env.d.ts`：共享通道和类型声明。
- `apps/desktop/src/renderer/codex/CodexAssistant.tsx`、`CodexAssistant.test.tsx`、`codex-assistant.css`：提供方选择与纯对话呈现、状态隔离、Codex 范围保留和测试。
- `docs/m14/M14_GEMINI_ASSISTANT_PLAN.md`：最终范围与验证计划。
- `docs/m14/assets/gemini-chat-20261115.png`：隔离窗口截图。
- 本交付记录。

已有 8 个角色资料页 UI 文件的未提交改动保留，未混入 Gemini 提交。没有修改、移动或删除其它原有业务文件；本轮试作的 Gemini MCP 扩展和测试没有进入最终提交。

## 用户在软件中的检查

源码评审窗口现已按用户确认使用原 profile 打开，Gemini 对话框已展开并连接。用户可进行以下检查：

1. 点击悬浮球，在顶部选择 Gemini；应显示“已连接 · Google 本机登录”，无需选择项目授权范围。
2. 输入“写一场雨夜车站重逢的中文短剧，人物林舟与许夏，包含动作和对白”，应直接在对话中返回正文。
3. 继续输入“保留人物，把最后一句对白改得更克制”，检查上下文承接。
4. 收起并展开面板、切换 Codex 后返回 Gemini、退出并重新打开，分别检查聊天内容保留。
5. 发送较长的创作请求，点击停止，检查输入区恢复可用。
6. 检查原有 Codex 对话及韩立角色四视图仍可查看。

新电脑需要安装含本次代码的新版 Hairuibo，以及官方 Antigravity CLI；完成本机 Google 登录后连接。当前旧安装包不会自动包含这次源码改动。新电脑首次登录及完整安装包交付未在本次执行。

## 官方资料

- [Gemini CLI 的个人账号迁移说明](https://github.com/google-gemini/gemini-cli/blob/main/README.md)
- [Antigravity ACP 自定义客户端与认证](https://antigravity.google/docs/ide/extensions/acp/)
- [官方 Windows CLI 安装说明](https://antigravity.google/docs/getting-started)
- [个人 Google 登录与共享凭据](https://antigravity.google/docs/install/)
- [CLI 权限配置](https://antigravity.google/docs/permissions)
