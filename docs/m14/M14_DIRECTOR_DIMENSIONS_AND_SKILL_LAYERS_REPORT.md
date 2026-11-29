# M14：八维展示与短剧台 Skill 分层核验

日期：2026-11-02。分支：`integration/m14`。工作树：`D:\hairuibo-worktrees\hairuibo-m14-merge-batch-20261026`。

实现提交：`82b72b7`（八维读取、格式指导和回归）及 `4254340 fix(m14): keep short drama output focused on the final prompt`（短剧台固定隐藏辅助页签及回归）。最终行为以两提交叠加结果为准。仅本地提交，未推送、合并或打标签。

## 背景与最终行为

最初报告的生成失败已在 `45f1e8d` 修复，整份版本列表与清除当前台的行为在 `80f067d` 修复，完整调查见 [规划失败报告](M14_PROMPT_PLANNING_FAILURE_REPORT.md)。原始观察如下，供没有会话上下文的接手工程师定位：

| 时间                                         | 已成功返回的模型调用                                     | 随后的故障                                                     |
| -------------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------- |
| 11 月 2 日 11:02–11:04，电影台，智能分段 OFF | 理解需求 7 秒 / 466 tokens；方案 62 秒 / 3,689 tokens    | “导演规划没有完成”；界面仅通用失败提示，旧结果留在框中         |
| 11 月 2 日 15:53–15:54，开关状态未记录       | 理解需求 16 秒 / 1,234 tokens；方案 80 秒 / 5,995 tokens | 同样失败；清除后版本显示 1，但框内仍是较旧的 5 段 / 5 镜头结果 |

此次追加问题：用户认为“组装结果”像操作按钮，点击无反应；电影台“八维公式”每次为空；最初要求短剧台移除八维和情绪页签，随后要求先检查个人 Skill 的分层结构。核验确认短剧台也可能生成八维和情绪后，用户明确选择“仍隐藏页签，只保留最终提示词”。

最终实现：

- “组装结果”更名为“最终提示词”。它切换结果视图；生成仍由“生成提示词”发起。
- 电影台保留“最终提示词 / 八维公式 / 情绪弧线”。八维接入选中版本已保存的规划和分镜内容。
- 短剧台始终只显示静态标题“最终提示词”和正文，不显示八维或情绪页签；即使后台已有这些数据，界面也保持简洁。Skill 仍按所选档位生成规划，供最终提示词编译使用。
- 切换历史版本时，八维和曲线跟随该版本；没有保存规划的旧导入版本显示缺失提示，不借用最近另一次生成的规划。
- 新模型请求补全八维的嵌套字段格式；旧结果可从已保存的分镜中显示依据，确实缺失的维度明确标出。

## Skill 分层核验

已读取个人 `C:\Users\MECHREVO\.codex\skills\h3-prompt-director\SKILL.md`、`README.md` 和 `references/integration-contract.md`。本地 Skill 文档版本为 V1.1.3；应用实际使用固定安装包 `vendor/hairuibo-director-core-v2.1.1-m09-execution-final.tgz`，运行行为以该固定 Core 的公共接口与执行策略为准。

| 档位                | 八维             | 情绪弧线         | 规划结构                                           |
| ------------------- | ---------------- | ---------------- | -------------------------------------------------- |
| 快速 `quick`        | 可选，不强制     | 不强制           | `quick_generate`                                   |
| 导演增强 `director` | 合同明确要求     | 合同明确要求     | `director_plan`                                    |
| 专业 `professional` | 故事分析阶段提供 | 独立情绪阶段提供 | `story_analyze → emotion_direct → storyboard_plan` |
| 精密 `precision`    | 合同明确要求     | 合同明确要求     | `precision_plan`，程序锁定约束                     |

证据：固定 Core 的 `dist/skills/execution-policy.js` 中，后三档的 `requiresEightDimensions` 和 `requiresEmotionArc` 都为 `true`，快速档为 `false`；`dist/core/director-planning-contract.js` 列出各阶段的返回合同；`dist/core/neutral-planning.js` 使用 `registry.get(request.skillId).executor.plan` 执行规划。`creativeProfile` 另行进入 `resolveCreativeStrategyContext`。

应用 `packages/prompt-engine/src/control-projection.ts` 将 `creativeProfile` 与 `professionalLevel → skillId` 分开传入。短剧台设置 `SHORT_DRAMA` 创作策略，仍沿用这些生成档位。不能根据“电影 / 短剧”直接判断有无八维或情绪。合同要求也不等于每次回答一定提供了有效内容，例如没有可用角色或旧数据本身为空时，曲线可能缺失。

没有修改个人 Skill、固定 Core 安装包或规划分层。电影台展示保存的结果；短剧台按用户选择隐藏辅助视图，没有在 UI 复制或削减 Skill ID 的执行规则。

## 根因及证据

### 1. 八维页签一直渲染固定空状态

原 `OutputPanel.tsx` 的 `tab === 'dims'` 分支只检查当前草稿是否为快速档，然后在两条空状态文案中选择。没有读取任何规划维度。因此即使规划已经存在，八维内容也不会显示；改当前草稿档位还会影响旧版本的显示。

修复后读取选中版本的 `sourceDirectorIR.legacy`：`scene`、`globalDirection`、`storyBeats`、`subjects` 和 `segments[].shots[]`。八张卡片为叙事、空间、主体、节奏、摄影、光线、表演、声音。字符去重，主体 ID 对应已存名称；目标中的宿主 JSON 包装只提取原始创作文本。不会把任意对象序列化成说明，也不会从“晴天”等环境描述推断未保存的灯光设计。

### 2. 模型没有得到八维内部字段的明确格式

固定 Core 的中立规划请求只列出八个维度名称，没有完整列出嵌套属性；`PlanNormalizer.normalizeEightDimensions` 却要求每维是对象，且使用确定的字段和字符串数组。

此前保存的真实回答中：`before-off/call-2.json`、`after-live-off/call-2.json` 都有 8 个维度，但全部为字符串；`after-live-on/call-3.json` 的 8 个维度是对象，却有 `coreConflict`、`causalChain`、`spatialRelationships` 等不同属性。Core 不会把这些任意结构猜测转换成自己的字段，因此得到默认值或空数组。

新增指导明确如 `narrative.objective/conflict/beats`、`space.spatialRelations`、`performance.facialExpressions/dialoguePerformance` 等完整属性，区分字符串和字符串数组，要求使用已有主体 ID。只加在拥有这些数据的规划阶段；语义理解、智能分段、情绪专用和分镜专用阶段不添加。快速档仍允许省略。指导放在原提示词前，保留原有阶段数据和边界。

### 3. 平台不能代替 Skill 档位

短剧台确实会在导演增强及以上档位生成辅助规划；用户确认后仍要求隐藏页签。因此只简化短剧台结果视图，保留其内部规划、保存数据和编译流程。旧页签记忆即使是八维或情绪，也显示最终提示词；电影台保持三个入口。

## 数字验证

所有应用核验均使用 `.tmp/m14/electron-runtime/pd` 的用户资料副本。正式资料未用于生成、清除或界面自动操作。此轮新增真实模型请求 **0 次**；以下界面生成使用此前记录的 JDCloud 回答，传输层拦截返回录制响应，不使用密钥发起请求。

| 核验                                  | 修改前 / 失败条件                                    | 修改后                                                                                                                |
| ------------------------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| 页面回归                              | 八维页签始终空；旧短剧布局未满足只保留最终文本的选择 | 回归先失败再通过；短剧纯文本、已有八维、已有八维加情绪三种情况均隐藏辅助页签，内部数据保留                            |
| 复制资料中的旧电影结果                | 0 张八维卡片                                         | 8 张卡片，其中 7 维有保存内容；光线明确缺失，未补造                                                                   |
| 旧电影内容一致性                      | 框内 6,735 字符                                      | 核验后仍为同一份 6,735 字符文本，逐字相等                                                                             |
| 固定 Core，纯文字八维回答             | 摄影和表演的全局数组被规范化为空                     | 按明确嵌套合同返回后，电影和短剧两种 profile 的 8 维字段全部保留，`validation.valid=true`；各有 1 条 / 2 阶段情绪弧线 |
| 短剧台实际界面回放，18:27:06–18:27:25 | 回放此前回答，不新增模型费用                         | 日志“导演规划完成：共 4 个片段，计划总时长 60 秒”；11 / 11 镜头编译完成；新提示词 4,253 字符                          |
| 短剧规划数据核验                      | 检查实际规划是否包含情绪，而非仅根据平台判断         | 规划包含可投影的八维和 1 条情绪弧线，4 阶段为 0–14 / 14–26 / 26–40 / 40–60 秒；最终短剧界面隐藏这两个视图             |

回放沿用录制回答中的历史 usage（775 / 5,267 tokens），不代表本轮付费 token 用量。录制回答原有的纯文字八维不会被新指导追溯改变；其中的维度依据仍从已经保存的规划 / 分镜读取，不能将该回放误称为新 DeepSeek 回答已遵守完整格式。完整八维格式的保留由真实 Core 加确定性模型适配器回归单独证明。用户下一次主动在线生成仍需在应用复核。

复制资料中选中的旧电影版本本身没有情绪阶段，而工作区最近另一次导演规划有情绪。现在依据该版本显示缺失，不把最近规划的曲线错误附给旧版本。新短剧回放验证了内部确实生成情绪数据；最终界面按用户选择隐藏。

本机核验材料（未提交，含用户创作内容，不含请求凭据）：

- `.tmp/m14/artifacts/planning-debug/dimensions-final-ui/proof.json` 及 `short-drama-final-only.png`、`movie-dimensions.png` 是最终界面证据：短剧 0 个辅助页签、静态标题、已存正文 6,995 字符；电影 3 个页签 / 8 张卡片，正文仍为 6,735 字符，0 次模型调用。
- `.tmp/m14/artifacts/planning-debug/dimensions-ui/proof.json` 是先前的 Skill 输出核验数据。
- `dimensions-ui` 的维度 / 情绪截图仅用于核实后台曾实际生成这些数据，不代表最终短剧页面的布局。最终布局以 `dimensions-final-ui` 为准。
- `dimensions-ui/call-2.json` 证明实际方案请求含 `HOST EIGHT DIMENSIONS`；共 2 次录制响应回放。

## 修改文件

提交 `82b72b7`；`4254340` 仅补充修改 `OutputPanel.tsx` 与 `PromptPage.test.tsx`，固定短剧台只显示最终提示词：

| 文件                                                                                      | 作用                                                                               |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `apps/desktop/src/renderer/prompt-workspace/OutputPanel.tsx`                              | 最终提示词命名、真实八维展示、短剧只显示最终文本（见补充提交）、使用选中版本的曲线 |
| 同目录 `director-dimensions.ts`                                                           | 公共规划 / 分镜数据投影，兼容旧结果并明确缺失                                      |
| 同目录 `prompt-design.css`                                                                | 八维双栏及长内容滚动、字段排版                                                     |
| 同目录 `PromptPage.test.tsx`、`director-dimensions.test.ts`、`testing/fake-prompt-api.ts` | 平台、历史版本、真实数据投影及旧记忆回归                                           |
| `packages/prompt-engine/src/director-dimensions-guidance.ts`、`director-bridge.ts`        | 将准确嵌套合同接入已有规划调用                                                     |
| 同目录 `director-dimensions-guidance.test.ts`、`director-bridge.test.ts`                  | 合同和阶段归属回归                                                                 |
| `packages/prompt-engine/tests/director-bridge.test.mjs`                                   | 固定真实 Core 下两平台的八维 / 情绪保留验证                                        |

## 测试、构建与环境恢复

| 命令 / 范围                                                                              | 结果                                                              |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Desktop `vitest run src/renderer`                                                        | **147 文件 / 1,739 项通过**，63.58 秒，最终短剧固定隐藏修改后执行 |
| 页面与八维投影定向回归                                                                   | **2 文件 / 51 项通过**                                            |
| Prompt-engine `vitest run --maxWorkers=4`                                                | **19 文件 / 122 项通过**                                          |
| Prompt-engine Node 回归 `node --import tsx --test --test-concurrency=1 tests/*.test.mjs` | **41 项通过**，81.13 秒                                           |
| 随后增加短剧 profile 与情绪断言，重跑 `tests/director-bridge.test.mjs`                   | **8 项通过**，45.57 秒；该文件属于上述 41 项，其他文件未改变      |
| `pnpm --filter @hairuibo/desktop typecheck`                                              | 通过，最终修改后执行                                              |
| `pnpm --filter @hairuibo/prompt-engine typecheck`、`build`                               | 通过；类型检查最终修改后再次执行                                  |
| Desktop 完整 `build`，随后最终 `build:renderer`                                          | 均通过                                                            |
| 修改文件 Prettier、`git diff --check`、提交前全库格式检查                                | 通过                                                              |
| 修改生产 TS / TSX 的 ESLint                                                              | 0 错误；1 个原有的版本选择非空断言警告                            |
| `pnpm native:ensure-electron`                                                            | 完成，最终恢复 Electron 33.4.11 所需 ABI 130                      |

初次全量测试在 Electron ABI 130 下运行，Node 24 要求 ABI 137，导致数据库相关套件失败；执行 `pnpm native:node` 后通过。另一次 Core 校验因 PowerShell 7 继承的 `PSModulePath` 导致 Windows PowerShell 无法找到 `Get-FileHash`；在测试子进程设置系统模块路径后通过。两项均已重跑解决，没有未完成的必需检查。不要把这些环境失败归因于业务校验。

Native Core 测试使用 `$env:PSModulePath = "$env:WINDIR\System32\WindowsPowerShell\v1.0\Modules"`。数据库测试结束后必须恢复 Electron ABI，避免下次启动出现数据库连接错误。构建仍有既有的大 chunk 警告，Vitest 配置仍有既有重复 `testTimeout` 键警告，不属于本次改动。

## 用户应用内复核

1. 保存需要保留的手动编辑，退出旧工作站窗口，再在该工作树运行 `pnpm native:ensure-electron`、`pnpm --dir apps/desktop exec electron .`。已打开的旧窗口不会因磁盘构建完成自动更新。
2. 电影台选择已有版本，查看“最终提示词 / 八维公式 / 情绪弧线”。八维应有具体依据；旧版本实际缺失的维度应明确显示。切回最终提示词确认正文没有改变。
3. 切换不同历史版本，八维与曲线应跟随版本；修改上方当前档位而不生成，不能改变历史结果的内容。
4. 短剧台始终只显示“最终提示词”，不出现八维或情绪页签。已有纯文本、历史八维结果或新生成的完整规划都应如此；保留中间版本号和清除功能。
5. 若主动在线生成，使用原需求和原模型，确认日志依次出现理解返回、方案返回、**导演规划完成**、镜头编译、**全部完成**，框内产生新结果。在电影台检查新八维中的摄影、光线、表演和声音有本次具体内容；无角色等实际缺失情况应明确呈现。
6. 清除仍只清当前台，保留提示词框中的当前版本并重新编号为 1，另一台独立保留；历史版本编号继续在相同横排选择。

正式运行的应用没有被强制关闭或刷新，也没有自动消费模型额度。本次确认短剧分层使用录制响应和确定性适配器；若下一次真实模型仍返回不合规八维格式，应检查实际回答的嵌套字段，而不是再把维度页改为空占位。
