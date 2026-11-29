# M14：短剧台精准控制的网络恢复与规划执行约束

日期：2026-11-03（Asia/Taipei）。分支：`integration/m14`。工作树：`D:\hairuibo-worktrees\hairuibo-m14-merge-batch-20261026`。

主要实现提交：`08c5508`；本轮补充提交 `cdeff63`。仅本地提交；不推送、合并或打标签。

## 用户观察与本次范围

用户在短剧台选择精准控制、智能分段 ON、最终提示词中文。日志时间如下：

| 步骤                      | 观察                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------- |
| 15:20:44 提交             | 开始生成并读取来源                                                                    |
| 第 1 次：规划总时长与分段 | 6 秒，143 tokens；60 秒，5 段，12 / 15 / 15 / 12 / 6 秒                               |
| 第 2 次：理解创作需求     | 9 秒，653 tokens                                                                      |
| 第 3 次：生成提示词方案   | 首次连接被中断；自动重试 1 次后 `UND_ERR_CONNECT_TIMEOUT`；共 17 秒                   |
| 15:21:43 失败             | “导演规划没有完成：生成提示词方案与方案校验；HAIRUIBO_PRM_E_0018”；具体网络错误已显示 |

这次第 3 次调用没有完整模型回答，不能把它归因于八维展示、短剧页签、版本清除或方案校验失败。`HAIRUIBO_PRM_E_0018` 在这里表示服务连接失败，原日志已经给出主机、调用阶段、耗时和重试次数。

前序 11 月 2 日“模型成功返回后仍失败”的时长投影问题，已在 `45f1e8d` 修复，见 [规划失败报告](M14_PROMPT_PLANNING_FAILURE_REPORT.md)。版本清除和独立平台版本行为见该报告及 `80f067d`；输出语言见 [输出语言报告](M14_OUTPUT_LANGUAGE_REPORT.md)。本次不更改这些版本历史行为。

## 根因与证据

### 网络恢复缺口

原 `prompt-planning-gateway.ts` 使用 Node 全局 `fetch`，虽然单次模型调用的总上限为 600 秒，连接层仍可能先抛出 `UND_ERR_CONNECT_TIMEOUT`。程序只对 reset / broken pipe 自动立即重试一次，重连本身超时则结束。因此用户观察到的是“首次断开 + 重连超时”，并不是 600 秒生成上限到期。

真实复测还捕获了已经收到 HTTP 200 和部分 SSE 正文后发生的连接中断。原恢复循环只包住 `fetch()`，没有覆盖完整正文接收；这会把半截回答直接作为失败结束。必须丢弃半截内容后受限重试当前调用，不能交给导演引擎、更新输出框或从第 1 步重新开始。

系统当前启用了 Windows 代理，Electron `session.defaultSession.resolveProxy()` 对目标服务返回 `PROXY`。应用原 Node fetch 与 Chromium 网络栈的代理路径不同。改为 Electron `net.fetch`，并让设置中的连接测试使用同一网络栈。无凭据 HTTP 探测中，两条路径都曾在约 0.6–2.1 秒内收到预期 401；仅切换网络栈的长方案复测也曾失败。因此代理路径不一致是集成缺口，但不能证明外部断开一定由代理引起；代理、链路或服务端具体哪一方断开，现有证据无法确定。

京东云请求改为 `stream: true`，沿用该服务已有的 `thinking: { type: 'disabled' }`。流式接收可持续传输生成数据，减少非流式长时间等待的影响，但一次流式请求本身也曾被外部断开，所以流式并非恢复机制的替代。参考 [京东云聊天 API 文档](https://docs.jdcloud.com/cn/jdaip/chat)。其他服务仍按原来的非流式请求发送。

### 网络通过后发现的精准校验阻塞

真实同输入复测中，5 次调用都完整返回，却被 `EMOTION_ARC_NOT_EXECUTED` 拒绝。该次用时 202 秒；分段规划 5 秒 / 170 tokens、理解 17 秒 / 882 tokens、方案 61 秒 / 4,029 tokens、两轮修复分别 55 秒 / 5,023 tokens 和 48 秒 / 4,490 tokens。

固定 Core 的 `src/validation/prompt-validator.ts` 按镜头全局中点选情绪阶段，要求情绪或完整 `externalExpression` 落到 `subjectActions / expressions / gaze / breathing / dialogue` 等实际执行字段。模型返回了“快乐放松”等阶段，但镜头只有近义表情；修复把情绪文字放到了 `semanticInput`。该字段不是这条规则的镜头执行证据。

前次语言 overlay 的 `PlanNormalizer.applyEmotionArcsToShots` 在显式 `outputLanguage` 下提前返回，避免把独立语言的情绪分析原文复制进另一种语言的最终输出。这个判断也关闭了“中文情绪 → 中文最终提示词”及“英文 → 英文”的已有表演投影。只补主机指令仍不能可靠纠正这项回归；本次新增 `emotionOutputLanguage` 并传入实际选择，只在语言不一致时隔离，同语言恢复已有可观察表演的镜头投影。没有丢弃情绪校验。

另一次网络恢复成功的真实运行在 229 秒后仍被精准连续性规则阻断：不同镜头用不同近义短语描述相同日光、表情或目光改变没有写明发生过程，触发 `FIRST_SHOT_CONTINUITY_BREAK`。Core 会按容量在镜头间拆物理段，因此只在模型自认为的段首交代过渡不充分。没有放宽校验；改为要求每个后续镜头携带前一结束状态，真实变化写在镜头执行字段，不变的环境和光线保持一致。

进一步的 208 秒真实复测揭示了主体归属错误：男孩保持蹲姿，同镜头的狗跑动、女孩走近，被合并进同一 `firstText`，然后用于判断每个角色的姿态。边界状态的推导还把全镜头最后一条动作、目光、表情赋给所有主体。于是狗跑动会被视为男孩从蹲姿无过渡跑动，女孩的目光会成为男孩的后续起始状态；其他角色的过渡也可能反过来掩盖真正的跳变。需要按实际主体区分执行证据与边界状态，并保留未标明归属时的保守检查；不能通过要求模型反复改写无关演员动作来解决。

用户随后扩大范围到两台全部档位和 token 策略，并明确当前只验收 H3 Skill。计划见 [H3 检查计划](M14_H3_MODE_AUDIT_PLAN.md)；源码修改与其他模型接入位置见 [Skill 维护和扩展说明](M14_H3_SKILL_EXTENSION_GUIDE.md)。

## 修复行为

- 在同一个逻辑模型调用内恢复连接，最多重试 2 次，分别等待 0.5 / 1 秒；reset / broken pipe 在响应头和正文阶段共享至多一次重放机会。reset 后的临时连接超时可以使用剩余机会，之前成功的分段与理解调用不重做。
- `UND_ERR_CONNECT_TIMEOUT`、临时 DNS 错误和已知 Chromium 对应错误经过白名单映射。HTTP 鉴权、额度、模型拒绝、格式错误不自动重试。取消、600 秒总时限覆盖等待和完整正文。
- 京东云 SSE 仅内部收集；UTF-8 和跨 chunk 的 CRLF 帧可解析，线上数据上限 64 MiB、正文 4 MiB、单帧 1 MiB，必须收到 `[DONE]` 和非空内容。截断、坏帧、远端错误不会变成有效结果；重复网络断开达到上限后明确失败。
- 正文断开日志明确写“接收中断，丢弃未完成内容”；成功日志只在回答完整后发出。所有最终结果仍经过原 Core、原 Canonical 编译和验证，保留原错误规则与具体字段提示。
- 相同最终／情绪语言时，模型必须直接生成可观察的 `externalExpression`，并在对应镜头表演中保留该文字和主体归属；中文镜头还明确描述表情、目光等真实过渡。不同语言时不插入另一语言的情绪原文，不翻译已有结果，不生成中英双份。
- 修正同语言情绪投影的 Core 回归，并按主体归属处理镜头执行和派生状态。主机要求在现有字符串数组中明确演员来源 ID，未绑定的角色用可读角色前缀，不新增虚构 source ID。

文本生成 POST 重放可能造成服务端重复生成或计费，故 reset 重放次数有限。没有承诺外部网络持续不可用时仍能成功，也没有无限循环或关闭 TLS 校验。

## 修改文件

| 文件                                                          | 变化                                                                          |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `apps/desktop/src/main/ipc/prompt-planning-gateway.ts`        | 有限退避、连接／正文恢复、Chromium 错误映射、京东云流式入口、完整回答后才返回 |
| `apps/desktop/src/main/ipc/prompt-chat-stream.ts`             | 有界 SSE 收集器；要求完整结束信号                                             |
| `apps/desktop/src/main/ipc/prompt-model-profiles.ts`          | 正式生成注入 Electron `net.fetch`                                             |
| `apps/desktop/src/main/ipc/settings-handlers.ts`              | 连接测试使用同一 Electron 传输                                                |
| `apps/desktop/src/main/ipc/native-harness.ts`                 | 原生集成测试中的 Electron net mock，仍连接真实本地 HTTP fixture               |
| `apps/desktop/src/main/ipc/prompt-planning-gateway.test.ts`   | 用户失败序列、有限次数、取消、时限、代理传输注入、流式完整性及正文恢复回归    |
| `apps/desktop/src/main/ipc/prompt-chat-stream.test.ts`        | UTF-8 单字节、CRLF、心跳、reasoning 忽略、token usage、截断／坏帧／字节上限   |
| `packages/prompt-engine/src/output-language-guidance.ts`      | 直接生成实际镜头表演和连续性证据的指令                                        |
| `packages/prompt-engine/src/output-language-guidance.test.ts` | 同语言执行字段要求，以及独立语言和阶段归属边界                                |

原 vendor 和六个 sealed 包保持原字节；Core 修正进入可追溯 overlay，并更新 inventory、overlay pin 与锁文件。补充修复还涉及 `semantic-envelope-guidance.ts`、`OutputPanel.tsx` 的旧语言记录说明，以及 overlay／pin／锁文件；未改数据库 schema、UI 页签和清除行为。

## 验证数字与隔离方式

所有真实 API 调用均在 `.tmp/m14/electron-runtime/pd` 的用户配置副本中进行，使用既有凭据读取器。未打印、写入调试证据或报告任何 Key／Authorization header。用户正在使用的 profile 没有参与生成、清除或版本测试。证据目录均位于 `.tmp/m14/artifacts/planning-debug/`，本地忽略，不提交用户来源或完整回答。

相同输入为：`一个小男孩和狗在沙滩上玩耍，有一个小女孩想要过来和男孩一起玩，720p，16：9，1分钟`。实际应用配置为 `SHORT_DRAMA / precision / smartSegmentation=true / final=zh`，调用京东云 `DeepSeek-V4-Pro-0813`。

| 验证                                          | 修复前或失败条件                           | 最终结果                                                                                                            |
| --------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| 第三次逻辑调用 reset → connect timeout → 成功 | 旧策略在第二次发送后退出                   | 本地真实 HTTP／注入传输回归通过；共 5 次发送、3 个逻辑调用，前两步只执行一次，第三步 3 个 body 相同                 |
| 正文中断后恢复                                | 旧代码收到部分流后直接失败；新增回归先 RED | 半截内容丢弃，第二次完整回答单独返回；持续断开最多 2 次发送后失败                                                   |
| 实际完整精准生成                              | 前述 202 秒 / 229 秒均未通过，不计成功     | 192 秒完成，3,120 字，4×15 秒／4 镜头；0 错误／0 警告／0 漏镜；4 次逻辑调用＋2 次本地故障注入，日志含“导演规划完成” |

中途失败保留供接手排查：`precision-network-recovery`（163 秒，Node 非流式）、`precision-network-native`（126 秒，Chromium 非流式）、`precision-network-stream/failed-injected-proof.json`（140 秒，流式中途断开）、`precision-network-stream-natural/proof.json`（202 秒，情绪执行）、`precision-network-final/proof.json`（229 秒，连续性）。`precision-network-final-continuity` 在理解阶段收到不符合 schema 的回答，39 秒失败，没有进入方案调用；未把这次计作网络或最终通过。

最终精准证据：`.tmp/m14/artifacts/planning-debug/precision-network-final-verified/proof.json`。调用用量依次为分段 6 秒／255 tokens、理解 9 秒／695 tokens、方案含重连 73 秒／5,887 tokens、修复 88 秒／8,733 tokens；总耗时含读取和镜头编译。两个注入故障没有发给远端，不能算作两次真实服务端计费调用。最终测试：Core 1,592／desktop 2,774／engine Vitest 128＋Node 68 项全部通过，0 失败；三个相关包的 typecheck、Main 和 renderer 构建通过。Windows 测试使用独立 Node ABI 137 binding，保留运行中 Electron 的 ABI 130；一条没设置 preload 的中间测试曾因 ABI 不匹配失败，设置隔离 binding 后通过，没有重编译用户应用的原生模块。完整两台 24/24 真实 API 成功矩阵、后续连续性与 JSON／修复资格问题及最终实现提交见 [总报告](M14_H3_MODE_AUDIT_REPORT.md)。

## 用户在程序中的复核

1. 保存当前未保存内容，关闭旧窗口后重新打开同一工作树的程序，使 Main 进程加载新代码。启动前运行 `pnpm native:ensure-electron`；常规入口为 `pnpm --dir apps/desktop exec electron .`。若本机 pnpm 的 Electron shim 不可用，使用已安装的 Electron 二进制从 `apps/desktop` 启动 `.`，不要改动用户配置路径。
2. 提示词页切到“短剧台”，选择“精准控制”。在 U3“设置”选择“最终提示词：中文”，开启智能分段，输入上述一分钟简介。
3. 点“生成提示词”。观察分段、理解、方案各步；京东云返回时会先显示开始接收、再显示完整返回。有临时网络问题时，日志应写明当前第几次调用、原因、等待与重试次数；正文中断应说明丢弃未完成内容。前两步成功后不能因第 3 步重连而重新执行。
4. 必须最终看到“导演规划已完成”、后续编译／生成完成，且提示词框出现本次新结果。只有“连接测试成功”“已开始接收”或“方案已返回”都不能当作完整通过。
5. 新文本应为中文、总时长 60 秒；短剧台仍只有最终提示词页。取消时立即停止后续重试。持续网络失败时仍须显示具体原因，原结果保持可见；不能展示半截 JSON。
6. 电影台仍保留三个输出页及各自语言选择；切换设置不翻译当前结果。版本清除仍仅影响当前台，保留框内内容为版本 1，另一台独立保留。本次不改动该行为。

未来再次失败时，先区分：未收到完整回答的网络错误、理解 schema 错误、完整回答之后的具体校验规则。不要仅凭“导演规划没有完成”把三者归为同一原因。
