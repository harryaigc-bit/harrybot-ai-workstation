# M14：生成时选择中文／英文输出

日期：2026-11-02。分支：`integration/m14`。工作树：`D:\hairuibo-worktrees\hairuibo-m14-merge-batch-20261026`。

实现提交：`2a2d68d feat(m14): generate prompt sections in selected output languages`。仅本地提交，未推送、合并或打标签。

## 用户要求与交付行为

用户发现电影台的八维内容为英文，要求在提示词 U3 操作区的“设置”中选择输出语言。经明确确认：语言设置只影响下一次生成；不得翻译已有结果，不要求 API 同时返回双语，不新增翻译调用。用户进一步确认英文最终提示词的内核固定文字也要统一使用英文。

- 电影台分别设置“最终提示词 / 八维公式 / 情绪弧线”的中文或 English；选择“统一语言”后点“一键同步”，将三个选项同步为该语言。
- 短剧台只显示一个“最终提示词”语言选择；仍不显示八维和情绪页签。内部相关语言随该选项保持一致。
- 两台独立记忆。默认中文；旧配置缺省字段仍可读取，不改写旧版本。
- 模型请求直接声明每块内容的目标语言；专业档的故事、情绪、分镜阶段按各自字段归属接收指导。语义理解和智能分段不额外承担翻译任务。
- 新版本保存当次语言快照；之后改设置、选择旧版、保存设置，不翻译或重编译旧结果。Main 拒绝把旧规划用新语言重新编译，提示重新生成规划。
- 英文最终提示词中的标题、分段／镜头分隔行、内核表演说明使用英文；八维字段标题和情绪强弱标记跟随该版本的语言。人名、参考 ID、协议标签、已提供的台词和画内文字保留身份或字面内容。

## 前序故障背景

本功能接续了提示词规划失败、版本历史和八维展示的修复。历史观察如下，供独立接手时识别问题：

| 运行                                         | 理解需求            | 生成方案            | 随后表现                                              |
| -------------------------------------------- | ------------------- | ------------------- | ----------------------------------------------------- |
| 11 月 2 日 11:02–11:04，电影台，智能分段 OFF | 7 秒，466 tokens    | 62 秒，3,689 tokens | “导演规划没有完成”，仅通用失败提示，旧结果留在框内    |
| 15:53–15:54，开关状态未记录                  | 16 秒，1,234 tokens | 80 秒，5,995 tokens | 同样失败；清除后版本号为 1，框内仍是旧的 5 段／5 镜头 |

前序根因是简介“一分钟”没有进入结构化 `targetDuration`，OFF 路径按默认 10 秒规范化模型返回的 60 秒计划，三个情绪阶段被裁成零长度。保持同一模型回答，将目标改为 60 秒后阻断错误从 3 降为 0。`45f1e8d` 修复时长投影及具体规则提示；`80f067d` 修复完整版本横排和仅清除当前台、保留框内内容为版本 1。清除后版本号、删除父链接和 imported 手改记录不参与新导演规划输入，不是该失败的原因。

`82b72b7` 接通实际八维嵌套数据；`4254340` 按用户最终决定，让短剧台只保留最终提示词。详细的 OFF／ON 原始复现、清除后重跑数字见 [规划失败报告](M14_PROMPT_PLANNING_FAILURE_REPORT.md)；Skill 分层核验见 [八维与分层报告](M14_DIRECTOR_DIMENSIONS_AND_SKILL_LAYERS_REPORT.md)。

## 本次根因与实现

原配置没有输出语言字段，八维指导曾跟随请求语言。界面字段、导演阶段返回值、模型原生编译器没有共同的语言选择。H3 的 `controls.languagePolicy` 原来不适用于中文／英文切换；其 renderer、normalizer、semantic compiler 固定插入“处于、采用、构图、详细描述”等中文。因此只修改界面或只告诉 API 使用英文，都不能得到统一英文输出。

新增配置是可选的完整三项对象：

```json
{ "outputLanguages": { "final": "en", "dimensions": "zh", "emotion": "zh" } }
```

域层校验只允许完整的 `final / dimensions / emotion` 和 `zh / en`。缺省解析为三个中文。引擎将语言指导写入现有模型请求及 system prompt，覆盖旧的通用中文或请求语言默认。`segments / shots / storyBeats` 使用最终提示词语言，`eightDimensions / directorAnalysis` 使用八维语言，`emotionArcs` 使用情绪语言。

新结果的八维仅读取该次八维字段，避免把不同语言的分镜描述补进去；旧版仍保留原有分镜补充展示。内核增加 `outputLanguage` 和独立 `dimensionsOutputLanguage`，H3 原生编译使用现有 `controls.languagePolicy`。所有改动在 Core 内完成，未在外部拼接译文绕过原生输出一致性、Canonical 校验或来源校验。

独立审查额外发现并修复了两个缺字段分支：空表演仍会复制另一个语言的情绪原文；空环境／节奏会补入中文默认值。现在显式语言模式使用相应语言的可观察表演提示，八维默认文字使用独立八维语言。新增三条回归先失败、后通过。

## 固定 Core 的可追溯修改

原始 vendor 归档及六份 sealed 知识依赖保持不变。语言实现通过 pnpm patch overlay 安装，记录于 `pnpm-workspace.yaml`、`pnpm-lock.yaml`、`metadata/M09_CORE_DEPENDENCY.json` 和引擎 release pin。

| 项目                 | 值                                                                 |
| -------------------- | ------------------------------------------------------------------ |
| 原包                 | `@prompt-skills/h3-prompt-director@2.1.1`                          |
| 原归档               | `vendor/hairuibo-director-core-v2.1.1-m09-execution-final.tgz`     |
| 原归档 SHA256        | `42ce6533ca372edf6cef488544208e29edab76146388604a9e52dad6a15bbf78` |
| overlay              | `patches/@prompt-skills__h3-prompt-director@2.1.1.patch`           |
| overlay SHA256       | `22281e48d29ad99c496ed84b918e70d55777a3af40c99ce048e584617e778409` |
| inventory            | 原包 1,686 项；overlay 后 1,692 项，逐项字节数和 SHA256 校验       |
| runtime root exports | 339，保持不变；没有开放私有子路径                                  |

overlay 含 20 个 Core 源文件、65 个相应 dist 文件、一个回归测试文件及 inventory。源文件涉及 options、neutral planning、rule engine、normalizer、splitter、semantic compiler、FACS 固定模板、H3 lowering／compiler／renderer 和 output adapters；新增 `src/rendering/h3-language.ts` 集中渲染内核文字。更新 inventory 没有关闭验证。

pnpm 12.3.4 的 `patch-commit` 曾生成缺少正文的三条删除记录，以及导致 inventory 不匹配的换行规范化。最终 overlay 使用原 vendor 解包内容与审查后的 LF 文件生成，移除了错误删除，重新校验安装产物。归档本身没有重新封装或冒充上游新版本。

## 修改文件

| 范围                                          | 文件及职责                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/prompt-domain/src/`                 | `prompt-configuration.ts`、`configuration-validation.ts`、`index.ts`：语言类型、缺省值、严格校验；`prompt-configuration.test.ts`：兼容及非法配置回归                                                                                                                                                                                                                           |
| `packages/prompt-engine/src/`                 | `output-language-guidance.ts` 及测试：按阶段发送直接生成语言指导；`director-bridge.ts`：传递语言选项；`director-dimensions-guidance.ts`：消除语言冲突并明确数组格式；`model-selection.ts` 及测试、`model-compilation.ts`：传给原生 adapter；`core-release-pin.ts`：overlay provenance                                                                                          |
| `packages/prompt-engine/tests/`               | `director-bridge.test.mjs`：真实 Core 三种独立语言组合；`core-install.test.mjs`：overlay、inventory、sealed 依赖和 exports 验证                                                                                                                                                                                                                                                |
| `apps/desktop/src/main/ipc/`                  | `prompt-workspace-service.ts` 及测试：语言日志、拒绝旧规划换语言编译、真实 SQLite 保存／重开及历史保持                                                                                                                                                                                                                                                                         |
| `apps/desktop/src/renderer/prompt-workspace/` | `PromptSettingsDialog.tsx`、`PromptProvider.tsx`、`platform-memory.ts`：设置与台间隔离；`promptUiState.ts`、`promptWorkspaceStore.ts` 及测试：语言变化不触发旧结果编译；`OutputPanel.tsx`、`director-dimensions.ts` 及测试、`prompt-combined.ts` 及测试：版本快照、字段标题和英文分隔行往返；`PromptPage.test.tsx`、`testing/fake-prompt-api.ts`：保存不可变版本配置和 UI 回归 |
| 固定依赖／记录                                | 上述 overlay、`metadata/M09_CORE_DEPENDENCY.json`、`pnpm-workspace.yaml`、`pnpm-lock.yaml`                                                                                                                                                                                                                                                                                     |

## 验证数字

真实调用均运行于 `.tmp/m14/electron-runtime/pd` 的用户资料副本。没有操作正在运行的正式用户资料，没有清除正式历史，没有打印或保存密钥；调用记录只含请求正文和返回正文。两次使用已配置的 DeepSeek-V4-Pro-0813、京东云 endpoint，原简介保持如下：

> 一个小男孩和狗在沙滩上玩耍，有一个小女孩想要过来和男孩一起玩，720p，16：9，1分钟

| 实际调用，电影台，智能分段 OFF | 理解需求         | 方案                | 总耗时／最终结果                            | 完成证据                                                          |
| ------------------------------ | ---------------- | ------------------- | ------------------------------------------- | ----------------------------------------------------------------- |
| 三项中文                       | 8 秒，499 tokens | 81 秒，5,739 tokens | 107 秒；60 秒规划，4 段／8 镜头，2,896 字符 | `validation.valid=true`，0 errors，日志“导演规划完成”和“全部完成” |
| 三项英文                       | 7 秒，495 tokens | 73 秒，5,599 tokens | 104 秒；60 秒规划，3 段／8 镜头，8,100 字符 | 同上；最终分隔行和 `Detailed description` 使用英文                |

每次都是 2 次模型调用，没有第三次翻译调用。中文八维生成描述含 601 个汉字，情绪描述含 123 个；英文两者分别为 0、0。两次都有 1 条情绪弧线、4 个阶段。正式 profile 的版本列表未因此增加。

自动化隔离验证另外覆盖电影台 `en/zh/zh`、电影台 `zh/en/en`、短剧台 `en/en/en`：三组均通过真实 Core 规划／原生编译校验，每组只有 1 次确定性方案调用，编译不再调用模型。原生英文无中文固定文字，另有原样保留中文人名、台词、画内文字的用例。

Core 最初三条新用例为 **3 失败 → 3 通过**：英文控制仍输出中文标题；英语表演被拆句并追加中文情绪原文；非法语言未拒绝。独立审查新增的三条缺字段用例也为 **3 失败 → 3 通过**。没有把只改错误消息当成修复。

本机临时证据：`.tmp/m14/artifacts/planning-debug/output-language-live-zh/`、`output-language-live-en/` 中的 `proof.json`、调用正文和截图；`output-language-ui/` 中的界面截图和 `proof.json`。设置界面检查结果为电影台三项独立、同步成功、短剧台一个选择、无同步按钮、台间记忆独立、旧提示词逐字保持，API 调用为 0。临时证据不进入 git，也不是重跑自动化的前置条件。

## 测试结果与环境

| 检查                        | 结果                                                                                            |
| --------------------------- | ----------------------------------------------------------------------------------------------- |
| Desktop renderer            | 147 文件，1,745 项通过                                                                          |
| Desktop Main prompt service | 20 项通过，包含真实 SQLite 保存／重开、语言设置不改历史、旧计划换语言编译拒绝、智能分段 ON／OFF |
| prompt-domain               | 20 项通过                                                                                       |
| prompt-engine Vitest        | 20 文件，126 项通过                                                                             |
| prompt-engine Node 集成     | 44 项通过，包含三种语言组合、版本清除后重新生成、原生编译、执行合同                             |
| 修改后的 Core 全量          | 1,491 项通过，0 失败／跳过，396.99 秒；独立复查的 8 项语言用例再次通过                          |
| Core 默认兼容性             | 未指定语言时，四种 H3 output mode 与原始归档输出逐项相同                                        |
| Typecheck                   | prompt-domain、prompt-engine、desktop，以及修改后 Core 的源代码和测试全部通过                   |
| Build                       | prompt-domain、prompt-engine、desktop Main／renderer 通过；preload 未修改                       |
| 依赖完整性                  | 1,692 inventory 项、六份 sealed ZIP、原归档 hash、339 exports 全部通过                          |

初次直接以 Node 24 运行时，renderer 的 SQLite 用例和引擎数据库用例因 ABI 130／137 不匹配失败。正式 Electron 正在运行，二进制被 Windows 锁定，`native:node` 不能覆盖。未关闭用户程序；在 `.tmp/m14/node-native` 单独取得同版本 better-sqlite3 的 Node ABI 137 prebuild，通过只作用于测试子进程的 `.node` 加载路径重定向运行 Node 24 测试。正式 Electron 的 ABI 130 保持可用。曾尝试 Electron 的 Node 20 runner，数据库可运行，但部分世界地图用例与该较旧运行时不兼容；最终全 renderer 使用 Node 24 通过。没有为通过测试修改世界地图代码或断言。

Main 新增保存用例初次还把共享 fixture 的不同创作输入当成了语言变化，导致正常 staleness 变化；已先统一该 fixture 的输入／事实基线，再测语言单项变更，最终通过。原有 React `act`、纹理 stub、重复 `testTimeout`、构建循环依赖／大 chunk 提示仍存在，均非本次新增失败。

常规复跑：先安全退出应用，再 `pnpm native:node`；运行 `pnpm --filter @hairuibo/desktop exec vitest run src/renderer src/main/ipc/prompt-workspace-service.test.ts`、domain 测试、engine 测试和各包 typecheck；最后 `pnpm native:ensure-electron`。有 Core 原生 Windows PowerShell 依赖时，测试进程的 `PSModulePath` 使用 `%WINDIR%\System32\WindowsPowerShell\v1.0\Modules`，保证 `Get-FileHash` 可用。

## 限制与人工复核

输出语言不重新翻译不可变来源事实。任意只有中文的资料库 FACS 原文仍按来源原文保留；内核生成的 FACS 阶段说明已本地化。若要翻译资料库原文，应由资料拥有者提供可信语言投影，并保留来源及 AU 校验；本次没有放宽这些约束。实际双语调用的自然语言输入路径没有选用这类 FACS 来源。

1. 保存当前工作并退出旧窗口，再从本工作树运行 `pnpm native:ensure-electron`、`pnpm --dir apps/desktop exec electron .`。旧窗口已加载旧 renderer，不会被强制刷新。
2. 电影台 → U3“设置”：应看到三项语言和“统一语言／一键同步”。分别改三项，再同步中文，确认三项同步；完成后旧框内文字和旧版本数保持不变。
3. 点击“生成提示词”：日志应记录三个语言、目标总时长和“导演规划完成／全部完成”。中文八维生成描述应为中文。选择旧版本，应显示该版的原始语言和内容。
4. 统一英文再生成：最终提示词中的 `Segment / Shot / Detailed description / Composition` 等文字应为英文；八维及情绪描述为英文。引用标签、人名、提供的原话仍保留。
5. 分别设置最终英文、八维中文、情绪中文再生成，确认三块独立；没有额外翻译调用。切换设置本身不得新增版本或发起生成。
6. 短剧台：仍只有最终提示词页；设置中只有一个语言选择，没有三块列表或同步按钮。回电影台，原来的三项选择应独立保留。
7. 在可丢弃历史的副本中检查前序约定：中间横排显示当前台全部版本号；清除只保留框内当前内容为 1，另一台独立保留；下次生成增加 2，旧 1 仍保持原文。
