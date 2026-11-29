# M14 提示词生成失败修复与完整版本管理

日期：2026-11-02（Asia/Taipei）。分支：`integration/m14`。工作树：`D:\hairuibo-worktrees\hairuibo-m14-merge-batch-20261026`。调查起点：`cd7445b`。生成故障提交：`45f1e8d`；完整版本管理提交：`80f067d`。仅本地提交，没有 push、merge 或 tag。

## 现象和输入

模型调用成功并不表示导演规划已被 Core 接受。原症状是最后一次模型调用返回后出现“导演规划没有完成”，页面仅显示“操作未完成，请检查项目、来源或模型能力后重试。”，旧提示词继续显示，没有新结果。

用户交接中记录的运行如下；这些是历史观察，未把它们当作本次重新测量的数据：

| 运行时间    | 智能分段                      | 理解创作需求                | 生成提示词方案              | 结果                                                    |
| ----------- | ----------------------------- | --------------------------- | --------------------------- | ------------------------------------------------------- |
| 11:02–11:04 | OFF，无分段规划调用           | 第 1 次：7 秒、466 tokens   | 第 2 次：62 秒、3689 tokens | 导演规划失败、通用错误                                  |
| 15:53–15:54 | 未记录，第 1 次调用内容也未知 | 第 2 次：16 秒、1234 tokens | 第 3 次：80 秒、5995 tokens | 同样失败；版本清除后圆圈为 1，框内仍是旧的 5 段／5 镜头 |

本次从用户配置副本读取的实际输入是：

> 一个小男孩和狗在沙滩上玩耍，有一个小女孩想要过来和男孩一起玩，720p，16：9，1分钟

配置：电影台 `MOVIE`、导演档 `director`、`balanced`、`t2v`，规划模型 `DeepSeek-V4-Pro-0813`，服务 `https://modelservice.jdcloud.com/v1`；视频目标为 `minimax_h3 / h3 / hairuibo_native_h3`。保留原来选择的角色（ID `55ad44e6-6d05-4cf7-b6bb-0665588ab801`），没有素材。未改简介来规避失败。

## 隔离方式

原配置在 `%APPDATA%\@hairuibo\desktop`。测试没有连接到正在运行的原应用，也没有用它的项目进行生成或清除操作。

1. 复制配置到工作树下 `.tmp/m14/electron-runtime/pd`，每个 SQLite 数据库使用只读源连接的 backup API 制作一致副本，排除缓存、锁文件和临时地图草稿页面。
2. 将**副本** `registry/app-registry.db` 中的项目路径改为副本 `workspaces/216e18c2-3cbf-4c50-b755-89985071df24`，运行时核对 `projectRoot` 确实位于此目录。
3. 先运行 `pnpm native:ensure-electron`。通过 Playwright 启动与 `pnpm --dir apps/desktop exec electron .` 相同的 Electron 可执行文件和 built app；隔离 bootstrap 只设置 `userData`、日志目录及 `appPath`。实际 renderer store → preload → IPC → Main service → Core → 模型网关均参与运行。
4. 使用副本中的加密凭据文件，由应用原有 vault 在内存解密。未打印或保存明文密钥；诊断只保存模型请求 body 和响应，不读取或保存 Authorization 请求头。

本机补充证据位于 git-ignored 的 `.tmp/m14/artifacts/planning-debug/`。`before-off`、`before-on`、`after-replay-off`、`after-live-off`、`after-live-on` 各有调用记录或结果；它们不是另一位工程师运行回归测试的前置条件。

## 根因：明确的一分钟只进入了自然语言，没有进入 Core 的结构化时长

失败发生在**方案调用返回后的规划规范化／校验**，而非网络、鉴权或最终提示词编译。

调用链：

```text
PromptWorkspaceService.generate
  → buildWorkspaceDraft → buildPromptContext
  → generateWorkspaceDirector → Core.generateDirectorPlan
  → generateNeutralDirectorPlan
  → PlanNormalizer.normalize → normalizeEmotionArcs
  → PromptValidator.validatePlanning → validateEmotionArcs
  → throw DirectorPlanningValidationError
```

修复前 `buildPromptContext` 只把 `controls.targetDuration` 投影到 `coreContext.targetDuration`。当用户没有单独设置该字段、智能分段又关闭时，简介中的“1分钟”只在 `creationText` 里，结构化 `targetDuration` 是缺失的。

固定版本的 Core 在 `neutral-planning.js` 使用 `context.targetDuration ?? defaultDuration`，默认 `defaultDuration = 10`。本次失败回答则正确地按简介生成 **60 秒**：原始片段为 **14 / 12 / 14 / 20 秒**，角色的四个情绪阶段为 **0–14 / 14–26 / 26–40 / 40–60 秒**。

`PlanNormalizer` 按 Core 的 10 秒目标产生 layout；`normalizeEmotionArcs` 将情绪阶段的起止值分别限制在总时长范围内。上述阶段因此成为 **0–10 / 10–10 / 10–10 / 10–10**。后面三段不再满足 `timeStart < timeEnd`。

原始异常的证据：

```text
name: DirectorPlanningValidationError
errors: 3 × INVALID_EMOTION_STAGE_TIME
paths:
  emotionArcs.55ad44e6-6d05-4cf7-b6bb-0665588ab801.1
  emotionArcs.55ad44e6-6d05-4cf7-b6bb-0665588ab801.2
  emotionArcs.55ad44e6-6d05-4cf7-b6bb-0665588ab801.3
rule: 0 <= timeStart < timeEnd <= totalDuration
```

还有 5 条 `FIRST_SHOT_CONTINUITY_BREAK`，但在导演档只是 warning。保留完全相同的模型回答，仅将目标时长设为 60 秒，阻断错误从 **3 → 0**，Core 接受规划，原 warnings 仍然保留。这隔离了因果关系，没有删除情绪阶段、放宽校验或添加导演档不允许的 repair。

原始历史两次运行没有保留结构化异常或模型完整响应，无法逐条恢复其错误代码。本次是在相同保存输入与配置上复现了相同外观的失败，并捕获、重放了具体拒绝条件。智能分段 ON 的修复前重跑已经成功，不能将它写成同样稳定失败：该路径原本就先从模型取得 60 秒，再传给 Core。

## 为什么页面和日志没有给出规则

`packages/prompt-engine/src/director-bridge.ts` 原本仅保留已识别的服务故障及 `KnowledgeSafetyError`，把 `DirectorPlanningValidationError` 归为 `PROMPT_TRANSPORT_FAILURE / HAIRUIBO_PRM_E_0011`。随后 Main 的 catch 只记录“导演规划没有完成”，renderer 对这个 code 显示通用提示。因此 HTTP 成功之后，真正的校验代码和字段位置在桥接处丢失。

现在 `DirectorPlanningValidationError.validation.errors` 被转换为已有的 `PROMPT_DIRECTOR_REJECTED / HAIRUIBO_PRM_E_0021`，携带最多 8 条规则代码及允许的 schema 字段路径。原始异常 message、模型自由文本、路径、堆栈不直接进入用户提示。现有 IPC 和 renderer 已支持此安全错误类型，因此没有新增 IPC channel 或错误码。

Main 同时记录实际失败阶段（上下文整理、模型准备、时长分段、方案与校验、来源核对和发布），并在已知目标时长时记录“导演目标总时长：60 秒”。取消仍按取消记录。

## 版本清除是否参与了根因

**没有发现它阻断新规划。** 起始副本就包含清除后的版本状态；原计划是 5 段、5 镜头，提示词 2076 字符。

除了读取代码，还在真实 Electron 的副本中重复了“手改 → 清除其他版本 → 保存 → 生成”：

- 保留版本重编号为 `1`。
- `creation.parentVersionId = null`。
- `creation.versionSource = imported`、`editSource = import`、`userEdited = true`。
- 原内容和编辑被保留；其他平台／被引用版本仍按现有规则保留，因此整个项目版本总数不等于 1。
- 重放通过前，清除移除 15 个版本，保存 revision 59；真实 OFF 重跑前移除 14 个，revision 62；真实 ON 重跑前移除 13 个，revision 65。各次清除后项目总计 30 个版本，均无错误。

`buildWorkspaceDraft` 在调用模型前检查／标记版本 staleness；`generateWorkspaceDirector` 仅接收新上下文、adapter 和规划选项，不接收历史版本号、父链接或 `versionSource`。同一份回答在相同清除状态下从失败转为成功，进一步排除了这些字段作为本次时间校验的原因。

## 修复文件

| 文件                                                                      | 变更                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/prompt-engine/src/context-adapter.ts`                           | 将作者请求中独立、无歧义的明确时长字段传入 `targetDuration`；已有 `controls.targetDuration` 优先。支持本例 `1分钟` 及 `一分钟`、`90秒`、`1 minute`、`时长1分30秒` 等。不会把“等待3秒后走过来”当总时长，不估算故事时长，不擅自选择相互冲突的时长。 |
| `packages/prompt-engine/src/director-bridge.ts`                           | 保留方案校验的安全规则／字段诊断。                                                                                                                                                                                                                |
| `apps/desktop/src/main/ipc/prompt-workspace-service.ts`                   | 记录目标时长、实际失败步骤及安全校验原因。                                                                                                                                                                                                        |
| `packages/prompt-engine/src/context-adapter.test.ts`                      | 真实来源投影、ON/OFF、显式覆盖、动作时间／冲突排除；真实 Core 的同回答 3 个阻断错误 → 0 个错误回归。                                                                                                                                              |
| `packages/prompt-engine/src/director-bridge.test.ts`                      | 规则与字段传递、消息和不可信路径过滤。                                                                                                                                                                                                            |
| `packages/prompt-engine/tests/director-bridge.test.mjs`                   | transport 测试先完成 PRIMARY parsing，使该测试确实检查规划调用中的传输异常；断言仍要求原有 transport code 和密钥脱敏。                                                                                                                            |
| `apps/desktop/src/main/ipc/prompt-workspace-service.test.ts`              | 失败步骤、规则写入日志。                                                                                                                                                                                                                          |
| `apps/desktop/src/renderer/prompt-workspace/promptWorkspaceStore.test.ts` | 详细规则到达页面错误及生成日志，失败后不继续编译。                                                                                                                                                                                                |

生成故障提交 `45f1e8d` 没有改动版本清除／持久化逻辑；后续独立的版本管理提交见下节。两个提交均未改动 vendor 包及 Core 的规范化、校验规则。OFF 仍是两次模型调用；ON 仍先规划时长和分段。独立时长字段读取不是通用自然语言时间理解器；无明确总时长时维持原行为，ON 仍由模型决定总时长与分段。

## 完整版本列表与清除后的版本 1（80f067d）

最终交互：在“组装结果／八维公式／情绪弧线”右侧、“清除”左侧的同一横排显示当前台全部版本号，点击可切换整份历史结果，当前版本深色标记；版本较多时横向滚动。电影台和短剧台分别管理、分别从 1 计数。位置已通过应用截图确认，清除范围已明确为仅当前台。

原圆圈取的是各镜头 Core `version` 的最大值。Core 按镜头／模型 variant 管理编号，部分 variant 与另一台共用，所以清除后的一次新生成可能显示 5 或 6。现在改为整份提示词计数：每次接受的新规划有 host `resultId`，所有镜头的 origin 携带同一 ID。相同 Director IR 的两次生成仍是两份结果。无 ID 的旧数据按已有 plan fingerprint 归组；镜头手改组合成对应的完整结果快照。

清除先保存框内未落库的修改，再保留当前显示的所有镜头版本，删除当前台其他可删除版本，列表只剩 **1**。点击旧版使用该版本自身保存的 IR／分段／镜头；清除后不会自动补编译被清除的新规划。新的完整生成按 2、3 继续。

已有作品集／执行包引用的底层不可变快照仍保留，以免破坏已有作品；它们通过持久化 `hiddenVersionIds` 退出当前台可切换历史，另一台不加入该集合。历史校验和 SQLite 持久化边界均检查此字段，后续编译也保留它。新增字段可缺省，无数据库迁移或新 IPC。

还补上了一个相关边界：仅按 plan fingerprint 判断已编译镜头，会令相同规划的下一次生成误用上一批镜头，新结果缺镜头。`missingShotIds` 现在同时核对 resultId。针对该条件先确认测试失败，再修复；真实 Electron 重放两次相同回答，确认两份新增结果都完整编译。

本提交的文件（与前表有重合）：

| 文件                                                                                       | 变更                                                                     |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| `apps/desktop/src/renderer/prompt-workspace/OutputPanel.tsx`                               | 横排版本列表、完整历史切换、保留未保存编辑后清除、避免恢复刚清除的新版。 |
| `apps/desktop/src/renderer/prompt-workspace/prompt-result-versions.ts`、`.test.ts`（新增） | 完整快照和当前台连续编号；内部 5/1 → 整份 1；相同规划独立生成。          |
| `apps/desktop/src/renderer/prompt-workspace/promptWorkspaceStore.ts`、`.test.ts`           | 按整份结果身份编译所有镜头，防止误用上一批结果。                         |
| `apps/desktop/src/renderer/prompt-workspace/PromptPage.test.tsx`                           | 全部按钮、切换旧版、保留未保存修改、清除旧多段结果、另一台独立。         |
| `apps/desktop/src/renderer/prompt-workspace/prompt-design.css`                             | 确认位置的横排、选中态、键盘焦点和横向滚动。                             |
| `apps/desktop/src/renderer/prompt-workspace/testing/fake-prompt-api.ts`                    | 每份生成保留自身完整 IR，支持历史切换回归。                              |
| `apps/desktop/src/main/ipc/prompt-workspace-service.ts`                                    | 新规划的 host resultId，不改变模型请求。                                 |
| `packages/prompt-domain/src/workspace-contract.ts`                                         | 可缺省的 resultId 与绑定归档隐藏字段。                                   |
| `packages/prompt-engine/src/model-compilation.ts`、`variant-lifecycle.ts`                  | 将结果 ID 写入 origin，并保留归档标记。                                  |
| `packages/prompt-engine/src/variant-history.ts`                                            | 清除和校验绑定归档集合。                                                 |
| `packages/prompt-engine/tests/variant-lifecycle.test.mjs`                                  | 真实 Core 编译的结果 ID、清除归档跨新编译保留。                          |
| `packages/prompt-workspace/src/state-validation.ts`                                        | 落库前校验归档引用。                                                     |
| `packages/prompt-workspace/tests/workspace-compaction.test.mjs`                            | 绑定仍有效、归档集合落库读回。                                           |

应用副本验证（16:53–16:54，无新增真实模型请求）：

- 清除后只剩 **[1]**，框内未保存编辑也被保留，**6735 字符逐字相等**。
- 重放保存回答生成一次为 **[1, 2]**；再次重放相同回答为 **[1, 2, 3]**。两份新增结果都没有未编译镜头。
- 选择版本 1，仍与保留文本逐字相等；再次清除只剩 **[1]**。
- 关闭重开仍为 **[1]**、相同文本；另一台全部版本 ID／提示词内容逐项相等。
- 证据：`.tmp/m14/artifacts/planning-debug/versions-ui/generated-3.png`、`reopened.png`、`proof.json`。版本管理追加验证只用保存回答，没有再次调用真实模型。

## 运行验证数字

所有行使用上文相同简介、角色、模型和视频目标。时间为应用日志的模型调用耗时，整体耗时还包括 Core 启动及本地编译；重放行使用保存的回答，不是再次请求服务。

| 条件                                          | 模型调用数字                                               | 结果                                                                                                                                             |
| --------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 修复前 OFF，16:05–16:07                       | 理解 11 秒／775 tokens；方案 83 秒／5267 tokens            | 失败，3 个 `INVALID_EMOTION_STAGE_TIME`；保留旧 5 段／5 镜头／2076 字符；整体 115 秒                                                             |
| 修复前 ON，16:07–16:09                        | 分段 5 秒／173；理解 12 秒／904；方案 91 秒／6071 tokens   | 已成功，60 秒，5 段（12/13/10/12/13），10 镜头，5367 字符；整体 130 秒                                                                           |
| 修复后 OFF，**完全相同的失败回答重放**，16:21 | 保存的 775／5267 tokens，网络耗时不计                      | 成功，60 秒，4 段（14/12/14/20），12 镜头，4253 字符；整体 18 秒；已先验证保留手改的 imported 状态                                               |
| 修复后 OFF，真实服务，16:22–16:24             | 理解 8 秒／539；方案 107 秒／6960 tokens                   | 成功，60 秒，3 段（22/18/20），11 镜头，8706 字符；整体 133 秒；清除保留手改后运行                                                               |
| 修复后 ON，真实服务，16:24–16:27              | 分段 8 秒／249；理解 12 秒／1030；方案 145 秒／9468 tokens | 成功，60 秒，8 段（8/8/8/8/8/8/6/6），12 镜头，6711 字符；整体 184 秒；`validation.valid=true`、0 个阻断错误、0 个未编译镜头、提示词内容确实更新 |

成功行均在日志中出现 `导演规划完成：共 … 个片段，计划总时长 60 秒`，随后实际编译所有镜头并出现 `全部完成：提示词已生成`。OFF 的片段可以大于 15 秒，这是智能分段关闭的既有行为；ON 的每段才受该开关的 15 秒约束。

详细失败提示也经真实 renderer／IPC 验证（16:29，15 秒，无网络请求）：重放回答时故意把第二个情绪阶段起点改为 60 秒，保留非法结束值，Core 正确拒绝。Main 日志包含“生成提示词方案与方案校验”，页面和失败日志都显示 `INVALID_EMOTION_STAGE_TIME`、`NON_MONOTONIC_EMOTION_ARC` 及 `emotionArcs.…` 字段位置；没有退回通用提示，也没有启动编译。旧的有效提示词 6711 字符保持不变。此时记录的 `planningValid=true` 是**保留下来的旧规划**，不能误读成被拒回答有效。

## 测试、类型检查和构建

| 检查                                                              | 最终结果                                              |
| ----------------------------------------------------------------- | ----------------------------------------------------- |
| desktop 全部 renderer 测试                                        | 146 个文件，1731 项通过                               |
| desktop `src/main/ipc/prompt` 相关测试                            | 12 个文件，89 项通过                                  |
| prompt-engine 全部 Vitest                                         | 18 个文件，120 项通过                                 |
| prompt-engine 全部 Node／真实 Core 集成测试                       | 40 项通过，0 失败、0 跳过                             |
| prompt-domain 全部测试                                            | 2 个文件、14 项通过                                   |
| prompt-workspace 全部测试                                         | Vitest 4 个文件、9 项通过；Node／真实数据库 12 项通过 |
| `@hairuibo/prompt-engine` typecheck                               | 通过                                                  |
| `@hairuibo/desktop` typecheck                                     | 通过                                                  |
| `@hairuibo/prompt-domain`、`@hairuibo/prompt-workspace` typecheck | 均通过                                                |
| prompt-engine build、desktop build                                | 通过                                                  |
| 变更文件 Prettier、`git diff --check`                             | 通过                                                  |

首轮回归在实现前确认失败：新增目标时长和校验诊断用例共 8 项失败。修复后全量通过。首轮 native/Core 测试还遇到环境错误：从 PowerShell 7 启动的 Node 将其模块路径传给 Windows PowerShell，导致 sealed dependency 的解包脚本找不到 `Get-FileHash`。仅为测试进程设置 Windows PowerShell 模块路径后重跑通过，没有改 Core 或降低封装包 hash 验证。多个 Core 重度套件同时冷启动时，一次 30 秒用例超时；保持原时限分批重跑，120 项全部通过（18.13 秒）。所有要求的检查最终均能运行；没有把环境失败、超时或跳过当作通过。

可在工作树根目录重跑：

```powershell
pnpm native:node
$env:PSModulePath = "$env:WINDIR\System32\WindowsPowerShell\v1.0\Modules"
pnpm --filter @hairuibo/prompt-engine exec vitest run --maxWorkers=4
pnpm --filter @hairuibo/prompt-engine build
pnpm --filter @hairuibo/prompt-engine exec node --import tsx --test tests/*.test.mjs
pnpm --filter @hairuibo/desktop exec vitest run src/main/ipc/prompt
pnpm --filter @hairuibo/desktop exec vitest run src/renderer
pnpm --filter @hairuibo/prompt-domain test
pnpm --filter @hairuibo/prompt-workspace test
pnpm --filter @hairuibo/prompt-engine typecheck
pnpm --filter @hairuibo/desktop typecheck
pnpm --filter @hairuibo/prompt-domain typecheck
pnpm --filter @hairuibo/prompt-workspace typecheck
pnpm --filter @hairuibo/desktop build
pnpm native:ensure-electron
```

以上覆盖有变更的四个 package；没有声称整仓库所有 package 或 desktop 其他 Main 功能的全部测试都运行了。修改契约后先依次 build `prompt-domain`、`prompt-engine`、`prompt-workspace`，避免 project-reference 读取旧 declaration；最终均已构建并完成类型检查。native ABI 最终恢复 Electron（130），可直接启动应用。

## 用户应用内验收

1. 退出旧应用，从这个工作树运行 `pnpm native:ensure-electron`，再运行 `pnpm --dir apps/desktop exec electron .`，确保加载新 build。
2. 打开提示词 → 电影台，保留原角色选择，规划 API 选择 `DeepSeek-V4-Pro-0813`，导演档、balanced、文生视频，输入上面的完整简介。关闭“智能分段”。点击生成。
3. 日志应显示 `导演目标总时长：60 秒`，只有“理解创作需求”“生成提示词方案”两次模型调用；随后显示 `导演规划完成`、`计划总时长 60 秒` 和 `全部完成`。框内应更新为本次结果，所有镜头均已编译。段数／镜头数会随模型回答变化，不要求与测量完全一致。
4. 开启“智能分段”，同样输入再次生成。第一通模型调用应为“规划总时长与分段”；模型规划总计 60 秒，每段不超过 15 秒，最终出现同样的完成日志和新提示词。
5. 在确认的中间横排应看到当前台的全部版本号，点击旧版，框内所有分段和镜头都跟随切换。在允许丢弃旧版本的测试副本中，保留标记行修改文本（也验证不先点保存），再点“清除”：列表只剩 **1**，框内内容包括未保存修改逐字保留。关闭重开仍相同；再次生成后列表为 **1、2**，再生成一次为 **1、2、3**，无未编译镜头。切到另一台，其版本与提示词应不受影响。回到当前台选择版本 1 再清除，应只保留该旧版为新的 1，不把刚清除的结果自动编译回来。
6. 若再次发生方案拒绝，日志应给出阶段及类似 `INVALID_EMOTION_STAGE_TIME（emotionArcs.…）` 的规则／字段，页面显示详细的导演方案校验提示。不要把“方案已返回”单独当成生成完成。

本次自动化未改动原应用配置和原项目，用户仍需在应用内完成上述验收。
