# Antigravity 助手及紧凑模型选择交付记录

日期：2026-11-15。以下为 Codex 自述的实现与实机检查结果，外观和实际写作效果由用户在软件内验收。

## 交付位置与提交

- 源码：`C:\Users\MECHREVO\Desktop\hairuibo-ai-workstation`，分支 `integration/m14`。
- 安装并打开：`E:\dsh\Hairuibo\Hairuibo.exe`，版本 `0.1.2`。
- 安装包：`C:\Users\MECHREVO\Desktop\hairuibo-release\Hairuibo-AI-Workstation-Setup-0.1.2.exe`，162,204,014 字节。
- 安装包 SHA-256：`b91bba7396fb32e56465a809071bb19e13b14f67360adf1c81249147eec9eafe`。
- `d5c9603`：Antigravity 命名、连接状态及完整 CLI 模型目录。
- `b34d490`：模型系列与思考强度分开选择。
- `1650178`：模型框和强度框收窄。
- 未推送、未合并、未打标签。原封板 `0.1.1` 的安装包和源码导出保留。

## 实现与文件

`apps/desktop/src/main/agent/gemini-session.ts`、`gemini-rpc.ts`、`gemini-runtime.ts`：展示实际 Antigravity 身份，保留 CLI 返回的全部模型，移除仅接受 Gemini 型号的过滤。

`apps/desktop/src/renderer/codex/CodexAssistant.tsx`：助手显示 Antigravity，悬浮球标记 A；保持原会话，发送时验证所选型号仍在当前返回目录中。

新增 `apps/desktop/src/renderer/codex/AntigravityModelPicker.tsx`：按厂商分组显示模型系列，单独选择该系列实际提供的思考强度。切换系列优先保留同档强度，否则选中档或该系列首项；提交仍使用 CLI 的真实模型 ID。

`apps/desktop/src/renderer/codex/codex-assistant.css`：取消模型框横向撑满，将模型框设为 160 CSS 像素、强度框 60 CSS 像素、间隔 8 像素，空间不足时允许模型框收缩。

`gemini-session.test.ts`、`CodexAssistant.test.tsx`：同步命名与完整目录预期，供后续 CI 使用。本轮按用户要求未执行源码测试。

根及 desktop 的 `package.json`：版本更新为 `0.1.2`。内部 `gemini` IPC、目录及提供方标识继续保留，以兼容现有设置和历史；界面身份使用 Antigravity，模型名称保留提供方实际名称。

## 安装版实测数字

功能检查仅使用已安装的 `E:\dsh\Hairuibo\Hairuibo.exe` 与用户原有 profile，没有启动源码程序，也没有发送测试提示词。

| 原先条件                             | 更新后的安装版检查                                                                   |
| ------------------------------------ | ------------------------------------------------------------------------------------ |
| 助手仍显示 Gemini                    | 下拉项为 Antigravity、球标为 A；本机 Google 登录状态 ready                           |
| 按 Gemini 前缀过滤，仅展示 11 个变体 | 使用实际 CLI 会话目录，18 个变体可选                                                 |
| 18 个变体平铺                        | 7 个模型系列，分为 Gemini、Claude、OpenAI；每个系列单独选择强度                      |
| 模型框约 300.33 像素、强度框 72 像素 | 安装版实测分别为 160 和 60 CSS 像素                                                  |
| 担心收窄后溢出或选项丢失             | 操作行无溢出；逐一切换 7 个系列及其全部强度，选中 ID 集合与 CLI 的 18 个 ID 完全一致 |
| 更新可能丢失历史或选择               | 会话标识与消息摘要前后一致，恢复更新前所选型号；页面错误 0                           |

当前返回目录包含 Gemini 4 Argon（3 档）、Gemini 4 Hydrogen（4 档）、Orchestrator (Argon)（1 档）、Gemini 3.8 Flash（3 档）、Claude Opus 5.5（3 档）、Claude Sonnet 5.5（3 档）、GPT-OSS 120B（1 档）。这是本次账号会话返回结果，不作为永久型号清单硬编码。

本轮模型调用 0 次；未验证模型推理、账号额度或付费能力，仅验证连接、目录和实际控件交互。未读取、复制或输出凭据。

## 构建与校验

- desktop TypeScript `tsc --noEmit`、所改 TS/TSX 的 ESLint、格式检查通过。
- 收窄样式后重新构建、NSIS 打包、静默升级安装，退出码均为 0。
- Director Core 1,697 个文件校验通过，FACS 包加载验证为 READY。
- 安装目录与本次打包目录的 1,979 个资源文件逐一 SHA-256 比对，差异 0。
- 沿用既有非阻塞构建提示：包体积、循环重导出、未配置签名；启动仍有 11 个 before-quit 监听器提示，本轮未修改相关功能。
- 没有运行源码 Vitest 或源码评审应用，遵循用户“在软件内进行”的要求；不能将先前版本的测试总数算作本版结果。

原始本机证据位于 `.tmp/m14/`：`antigravity-20261115-installed.json`、`antigravity-model-picker-installed.json`、`antigravity-model-picker-width-preview.json`、`antigravity-model-picker-compact-installed.json`、`antigravity-model-picker-compact-installed.png`、`antigravity-model-picker-compact-resource-check.json` 及对应构建日志。临时证据未提交用户会话内容。

## 用户在程序内检查

1. 点击悬浮球，选择 Antigravity，确认显示已连接。
2. 打开输入区左下角模型菜单：按厂商显示 7 个模型系列；右侧为该系列实际思考强度，两个控件紧凑靠左。
3. 切换系列并选择强度，确认名称和布局符合预期；只有一个档位的型号不能选择不存在的强度。
4. 用自己的剧本素材发送一条消息，目视验收回复与账号可用额度。这一步本轮未代发。
