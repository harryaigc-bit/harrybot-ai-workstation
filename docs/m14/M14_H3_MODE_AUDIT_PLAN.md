# H3 两台全部档位与 token 策略检查计划

本文件记录实施顺序和验收项目；最终结论以同目录总报告的真实证据和测试数字为准。

**Goal:** 修复两台当前 H3 提示词链路，覆盖四档位、三种 token 策略，并记录后续 Skill 的修改与接入接口。

**Architecture:** 沿用模型中立导演规划与 H3 编译边界。共用网络恢复、生成契约和原始 Core 校验；测试使用真实 Core 与隔离配置副本，不改用户正在使用的版本历史。新模型接口说明基于现有 registry / adapter，不新增空模板或把 H3 规则硬编码到 UI。

**Tech Stack:** TypeScript、Electron、React、Vitest、Node test、固定 Director Core 2.1.1 及已有可追溯 overlay。

**Spec:** 用户 2026-11-03 本聊天追加要求；背景和证据见 `M14_PRECISION_NETWORK_RECOVERY_REPORT.md`。

## Global Constraints

- 只把 `minimax_h3 / h3 / hairuibo_native_h3` 作为本次目标；规划 API 继续使用已存京东云 DeepSeek 配置。
- `MOVIE / SHORT_DRAMA` × `quick / director / professional / precision` × `quality / balanced / economy`，24 组合。
- 不放宽 Core 规则、不把失败结果作为完成；保留 H3 Skill 可修改、新模型 Skill 可补充能力。
- 不推送、合并、打标签；不记录密钥；真实生成只在 profile 副本。

## Review Focus

- economy 的压缩不能丢失执行约束、情绪表演或有效最终提示词。
- quick 可省分析，不能因共用指令被强制生成非本档位字段。
- professional 的分阶段调用必须保持各阶段字段归属和语言一致。
- precision 的容量分段、镜头连续性、情绪执行不能被 UI 页签隐藏而绕过。
- 当前 H3 实现升级与未来目标模型适配不能误用规划 API 的模型名称。

### Task 1：关闭已观察的失败链

**Files:** `apps/desktop/src/main/ipc/prompt-planning-gateway{,.test}.ts`、`prompt-chat-stream{,.test}.ts`；`packages/prompt-engine/src/output-language-guidance{,.test}.ts`。

**Interfaces:** 保持 `createPromptPlanningGateway` / `PromptModelAdapter.generate` / `generateWorkspaceDirector`；受限恢复只重放当前文本生成调用。

- [x] 记录原 reset → connect timeout、正文中断、情绪与连续性失败证据。
- [x] 回归先失败，再实现重试／完整流收集／生成契约，保持原校验。
- [x] 相同真实输入、短剧精准中文智能分段最终完成，192 秒／3,120 字／0 错误，详见专项报告。

### Task 2：两台 24 组合

**Files:** `packages/prompt-engine/tests/h3-mode-matrix.test.mjs`；必要时修复真实失败所属的共用生成指令或桥接代码，不为测试降低校验。

**Interfaces:** 正式 `generateWorkspaceDirector(context, adapter)` → 正式 `compileWorkspaceDirector(...)`。使用 H3 target、真实 Core、确定性 transport 检查配置流转、校验、非空原生输出，记录调用与预算。

- [x] 阅读四档位与三种 token 策略的实际 Core 路由、预算和阶段契约。
- [x] 建立 24 组合的真实 Core 集成检查，覆盖需要修复的真实条件。
- [x] 隔离应用实测两台／所有档位／token 策略，逐项记录通过或失败，不用离线结果冒充真实 API 成功。
- [x] 修复复现的共用缺口并重跑受影响组合。

### Task 3：可继续修改和扩展 Skill 的交接

**Files:** `docs/m14/M14_H3_SKILL_EXTENSION_GUIDE.md`；最终报告与本计划状态。

**Interfaces:** `core-loader.ts`、`core-release-pin.ts`、`model-selection.ts`、Core 的 Skill / target model registry、H3 adapter / compiler、vendor / patch / inventory provenance。

- [x] 标明当前实际实现与保留接口；其他模型只说明接入点，不宣称本次已验收。
- [x] 给出 H3 Skill 修改、测试、更新 overlay / pin / inventory 的顺序；不让开发者直接修改安装缓存。
- [x] 运行所有被修改包测试和 typecheck、完整 renderer，完成复核、本地提交和独立报告。

## 执行记录

2026-11-03：用户在精准网络修复过程中追加上述全模式检查；沿用当前指定工作树。网络和精准验证的中间失败如实保留，启动时尚未宣称 24 组合通过。最终核对：真实 API 24/24，确定性真实 Core 24/24；最终 Core 1,592、desktop 2,774、engine 128＋68 均通过，typecheck、构建与独立复核通过；本地提交和交接报告见同目录总报告。
