# Gemini 剧本对话：实施与验证计划

日期：2026-11-15。用户最终范围：Gemini 只需要在 Hairuibo 内对话、写剧本，使用本机 Google 账号登录。

## 已采用的方案

- 复用悬浮球的对话面板，选择 Codex / Gemini，各自保留会话。
- Gemini 使用 Google 官方 Antigravity CLI（agy）的 ACP v1 接口。旧 Gemini CLI 的个人账号通道实际返回服务拒绝；官方 README 已说明个人账号迁移路线。
- Gemini 只发送用户的对话文字。会话不注入当前项目、角色、页面、MCP 服务；不调用 Director Core 或生图接口。
- 提供实际返回的 Gemini 模型选择、流式回复、停止、新对话和本机历史恢复。
- 通过空工作目录、独立 CLI 配置、plan 模式、工具权限拒绝收敛为文字对话；凭据始终由官方 CLI 管理。

## 完成检查

- [x] 官方 agy 1.5.9 下载、SHA-512 验证及用户目录安装。
- [x] 本机 Google 登录与 ACP 会话建立。
- [x] 真实中文剧本、承接上下文修改对白、原会话恢复。
- [x] 隔离 Electron 窗口中的发送、模型选择、提供方切换和历史恢复。
- [x] 去掉 Gemini 的项目授权范围和页面资料传递。
- [x] 回归测试与类型检查、构建、代码复核。
- [x] 复核发现的 Codex 范围切换问题：补充失败用例后修正，并通过针对性测试。

最终测试数字、文件清单、提交和待用户检查内容见同目录 M14_GEMINI_CHAT_DELIVERY_20261115.md。

官方参考：

- https://github.com/google-gemini/gemini-cli/blob/main/README.md
- https://antigravity.google/docs/ide/extensions/acp/
- https://antigravity.google/docs/getting-started
- https://antigravity.google/docs/install/
- https://antigravity.google/docs/permissions
