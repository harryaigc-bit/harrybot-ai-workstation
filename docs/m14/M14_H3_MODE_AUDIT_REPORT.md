# M14：H3 提示词全部档位、两台与 Token 策略检查

日期：2026-11-03，Asia/Taipei。分支：`integration/m14`。工作树：`D:\hairuibo-worktrees\hairuibo-m14-merge-batch-20261026`。

最终实现提交：`4fbcaeb2bac5d72b630320b2d579cb977ce65350`。此前主要实现提交：`08c5508`（传输恢复、同语言情绪与主体归属）；补充提交 `cdeff63`（完整流大小、连续性误判、跨字段合同、历史语言说明）。只做本地提交，不推送、合并或打标签。

最终结果：24/24 个组合均有真实 API 完整成功记录，24/24 确定性真实内核组合通过；Core 1,592、desktop 2,774、engine 128＋68 项测试通过。所有真实调用均在副本中进行。历史失败尝试与重试仍保留，组合通过不表示每次随机模型回答都会有效。

## 范围与完成标准

用户报告短剧台精准控制开启智能分段时，第 3 次方案调用先断开，重连后 `UND_ERR_CONNECT_TIMEOUT`，17 秒失败。后续要求检查电影台和短剧台的所有档位及省 token 策略；当前只以 H3 Skill 为目标，保留 H3 后续修改与其他模型 Skill 接入能力。

本轮目标为 `minimax_h3 / h3 / hairuibo_native_h3`，四档位 `quick / director / professional / precision`，三策略 `quality / balanced / economy`，两台 `MOVIE / SHORT_DRAMA`，共 24 组合。规划 API 仍为用户已存的京东云 `DeepSeek-V4-Pro-0813`。其他目标的已有注册项不等于本次验收范围，也没有新增其他模型模板或调用其他视频模型服务。

通过必须同时满足：调用日志 `done` 且存在“导演规划完成”、没有工作区错误、Core `validation.valid=true`、全部镜头编译完成（`missingShots=0`）、框内有本次完整 H3 输出。只收到 HTTP 200、模型回答或开始接收，均不算通过。

## 最初症状与既有修复

2026-11-02 11:02–11:04，电影台智能分段 OFF：理解 7 秒／466 tokens、方案 62 秒／3,689 tokens 后报“导演规划没有完成”，只显示通用错误并保留旧提示词。15:53–15:54 再次出现：理解 16 秒／1,234 tokens、方案 80 秒／5,995 tokens，失败后仍是旧的 5 段／5 镜方案；第二次的分段开关和第 1 次调用未记录。此前本地提交 `45f1e8d` 修正时长投影及阶段／规则报错，`80f067d` 完成横排版本和当前台清除，`82b72b7` 接通八维嵌套结构，`4254340` 隐藏短剧辅助页，`2a2d68d` 增加输出语言。这些行为继续保留。

最初的方案后拒绝由一分钟时长漏投影触发：smart OFF 时结构化 targetDuration 缺失，Core 以默认 10 秒规范化正确的 60 秒回答，把 0–14／14–26／26–40／40–60 秒情绪阶段裁成 0–10／10–10／10–10／10–10，出现 3 项 INVALID_EMOTION_STAGE_TIME。保持同一回答、仅将目标设为 60 秒，阻断错误 3→0；没有删除阶段。最初两次历史运行未保留完整回答，因此这是同保存输入与配置的可重放复现，不把未记录的历史错误代码当作已知。原桥接丢失结构化异常、转成 HAIRUIBO_PRM_E_0011，现按明确阶段与允许字段输出 HAIRUIBO_PRM_E_0021。

清除后保留版本重排为 1、移除父链接，手改内容作为 imported 记录；这些是历史元数据，新的规划只读取当前简介、来源与配置，不把清除历史交给规划模型。真实矩阵使用含原历史的副本，Node 集成验证清除前后和两台隔离。

## 根因与修复

详细原始时间、调用 token 数、失败的中间方案和证据目录见 [网络与精准根因报告](M14_PRECISION_NETWORK_RECOVERY_REPORT.md)。主要问题如下：

1. **网络恢复不足。** 原代码仅立即重放一次头部 reset，重连超时直接退出，正文中途断开不在重试范围。现以 0.5 / 1 秒退避，最多两次重试，reset 在头部／正文共享最多一次重放；丢弃半截内容，只重试当前调用，取消和总时限全程有效。正式生成与设置连接测试统一用 Electron 的系统代理网络栈；京东云使用有界 SSE 接收，并等完整 `[DONE]` 后才交给 Core。
2. **语言补丁误关同语言情绪投影。** 为避免独立语言混排而加入的提前返回，也关闭了中文到中文、英文到英文的已有表演投影。新增可选 `emotionOutputLanguage`，同语言恢复可观察表演投影，异语言或缺省声明保持隔离；未翻译已有文本，也未关闭 `EMOTION_ARC_NOT_EXECUTED`。
3. **多角色执行证据串用。** 连续性校验把狗跑动、女孩目光合在一起判断男孩姿态；边界推导把全镜头最后一条表演赋给每个角色。现以精确主体前缀区分各自执行证据、过渡、情绪及边界状态，并在分段时保留归属。已绑定角色用 source ID，未绑定角色用 `[狗]: …` 等明确角色标记；普通“动作：”“Pose:”等旧正文保持保守检查。H3 编译将来源前缀换成正式角色引用，保留台词和引用字面内容。
4. **中文过渡表达漏识别。** 专业档实际回答已写“将目光从小女孩身上移开”、光线变化和夕阳西下，却仍报 `FIRST_SHOT_CONTINUITY_BREAK`。扩充实际镜头执行的目光、渐变表情和自然光变化识别；按动作顺序比较末尾姿态，避免从“蹲下后站起奔跑”抽出已结束的蹲姿；不以构图里另一人的站姿判断主角。完整保留原日光条件、仅添加女孩侧面受光细节，不算光源变化；有冷暖或明暗矛盾的新增描述仍拒绝。边界光线保存全部并存受光，而非数组末项；实际镜头明确保持光源不变时，不把换焦点／描述改写当作换光，且保留日光直接变黑的反例。原 469 秒失败回答离线重放从 5 项错误变为 0 错误／0 警告；电影专业 475 秒失败回答的 3 项光线错误、短剧精准 smart OFF 293 秒失败回答的 1 项表情错误，也各自重放为 0／0；电影专业 quality 540 秒失败回答剩余的 1 项附加光线细节误判，补充完整条件保留判断后重放为 0／0。不修改回答、不关闭规则。
5. **SSE 包装量被当成正文量。** 电影导演／economy 在 200 秒方案接收后被旧 4 MiB 传输上限拒绝；完整包装 4,268,515 bytes，正文仅 70,344 bytes，15,877 输出 tokens。现分别限制 64 MiB 线上数据、4 MiB 正文和 1 MiB 单帧；原响应重放成功。真实重跑 239 秒／8,034 字／0 漏镜，收到 5,162,178 bytes 的方案流也能完成。超过上限或不完整的回答仍拒绝，日志提供 `SSE_*` 具体规则。
6. **PRIMARY 跨字段合同易被误填。** 一次短剧专业 quality 的理解回答将 acting 设为 required，却只请求 directing 输出；sealed validator 拒绝于 `PE-CM-08:domainActivationHints.acting`。补充对应 requestedOutputs 合同给模型，不替模型篡改分类或绕过安全规则。
7. **主机重复发送指令。** 同一整段语言／执行合同原来同时放在 system 和 user。现完整合同只发一次，system 保留简短优先级说明。模型同时收到实际执行字段、段首状态与真实镜头过渡要求。

8. **把肢体表演当成面部状态。** 实际回答的 expressions 含“好奇：身体转向狗的方向，停下观看”，旧边界推导将其当作新的面部表情，与原“平静”比较而拒绝。现仅含肢体动作、没有面部执行证据的条目不覆盖已观察的面部状态；镜头动作仍保留并参与情绪执行校验。gaze 字段本身已表示目光执行，不再要求其中重复出现“目光”两个字；否定过渡、实际跨主体证据和不相容表情仍拒绝。
9. **完整 JSON 字符串内的原始换行。** 短剧精准 economy 的 retry2 收到 14,518 tokens、42,783 字符的完整方案，其中位置 9,874 有一个未转义换行；原 JSON.parse 在校验前失败并显示通用错误。只在首次解析失败后转义引号内 U+0000–001F 控制字符，保留解码后的原始内容、引号和反斜杠，不猜测缺失括号、逗号或来源事实。真正不完整或非法的 JSON 明确报 MODEL_JSON_INVALID，且不回显模型原文。
10. **缺失角色弧线没有进入有界修复。** 短剧精准 economy retry4 的首次方案只有可读角色名弧线，缺少绑定来源的正式角色弧线；MISSING_CHARACTER_EMOTION_ARC 不匹配既有 MISSING_EMOTION_ 修复前缀，因此直接拒绝。将这个精确规则加入原修复白名单，仍最多两次、仍需模型补全并重新校验，禁止本地捏造弧线。相同已保存回答在修复前剩 1 项缺失弧线且没有进入修复；修复后使用其已有修复响应完成，3 次内核调用、0 错误／0 警告。新增测试同时证明 professional／precision 可以修复，maxRepairAttempts=0 时仍失败。

11. **同一面部状态的补充描述与实际变化混淆。** 电影精准 economy retry5 在 299 秒后因“嘴角自然放松”与“表情专注放松”的措辞差异拒绝；短剧专业 economy retry5 在 538 秒后把“咧嘴笑逐渐收起，神情变得平静”误判为没有过渡。修复采用对应演员实际表演字段中的面部对象、变化动作、否定关系和兼容特征；不把另一演员、收起木剑或缓缓移向小狗的目光当作表情变化。静态“放松”本身不是变化证据；相同可观察放松状态可兼容，明确的眉间紧皱、张嘴／闭嘴冲突仍拒绝。含逗号的同一表情起止描述保留关联，普通主体动作按独立短句处理。90 项首镜连续性测试通过；先前 10 份失败回答不改响应重放后均为 0 错误／0 警告。

独立复核发现并修正了否定目光被旧 fallback 再次接受、笑容掩盖相反嘴部状态、物件动作被当成面部动作、渐变目光被当成表情变化等边界。新增反例先失败、修正后通过；复核最终没有阻断意见。中间的完整内核 1,574 项曾通过，后续新增回归与修正后重新运行最终套件；报告最终表只记录最终运行。

没有降低四档位、跳过本地校验、增加无限修复，或把无效结果发布为成功。外部代理／链路／服务端具体哪一方造成自然断开仍无法确定，不能承诺持续断网也成功。

## 24 组合的确定性真实内核验证

新增 `packages/prompt-engine/tests/h3-mode-matrix.test.mjs`，使用真实安装的 Core、normalizer、validator、模型中立 IR、H3 原生编译和版本接口；只有规划 transport 使用确定性回答。24／24 通过，源 Context 不被改写，token／档位／平台透传一致，H3 目标正确，输出非空。

快速档按 Skill 合同允许省略八维等辅助分析，界面会说明该版本没有保存分析；完整八维应在导演增强及以上档位验收。短剧即使内部生成分层分析，界面也依用户决定仅显示最终提示词。

四档位的正式规划阶段保持：quick 一步、director 一步、professional 的故事／情绪／分镜三步、precision 一步。完整应用还包含需求理解，智能分段 ON 时再加一次分段调用；本地编译不新增生成调用。economy 没有把 professional 降成 quick，也没有删掉必须的阶段或校验。

下表为电影台相同固定输入、固定回答的测量。字符数是精确字符数，**不是供应商计费 token**；短剧台得到相同的上下文压缩关系。

| 档位         | quality 上下文字符 | balanced | economy | quality 全请求字符 | economy 全请求字符 | 规划调用 |
| ------------ | -----------------: | -------: | ------: | -----------------: | -----------------: | -------: |
| quick        |                909 |      866 |     763 |             15,835 |             15,689 |        1 |
| director     |                908 |      865 |     762 |             15,928 |             15,782 |        1 |
| professional |               3156 |     3051 |    2648 |             36,006 |             35,498 |        3 |
| precision    |                909 |      866 |     763 |             16,074 |             15,928 |        1 |

economy 比 quality 少约 16.1% 的阶段上下文字符；固定知识与结构合同仍占较大部分，全请求减少约 0.9%–1.4%。对重复指令去重前的同一固定输入，电影台 quick/quality 为 16,345 字符；补充完整演员 ID 与可读角色指导后的当前值为 15,835，减少 510（约 3.1%）。professional/quality 从 37,088 减为 36,006。新增的执行约束会占用输入，不能用较早候选版本的更小数字充当最终成绩。

当前测试用规划模型没有在 M02 声明 maxOutputTokens；Core 依既定合同保留 `auto/null`，不猜测一个供应商硬上限。因此 economy 能保证上下文投影策略生效，不能保证每次随机模型回答比 quality 更短或实际收费更低；输出长度、修复和网络重放也影响用量。真实返回 token 以每次完整回答日志为准，不把字符估算冒充供应商 usage。

## 隔离应用的真实 API 验证

所有生成都使用 profile／项目数据库副本。24 组合分别在 `.tmp/m14/electron-runtime/h3-matrix-MOVIE-final` 和 `h3-matrix-SHORT_DRAMA-final` 运行；最终专业／精准使用相应 `*-frozen` 新副本，注册项目路径也重定向到各自副本，两个进程不共享原项目数据库。未操作用户实时配置的版本或清除按钮。凭据只经原读取器在进程内使用；调试记录不保存 Authorization，并对可能回显的凭据脱敏。

两台均使用同一简介：`一个小男孩和狗在沙滩上玩耍，有一个小女孩想要过来和男孩一起玩，720p，16：9，1分钟`，最终语言中文。quality／economy 开智能分段，balanced 关智能分段；另有短剧精准 balanced＋智能分段 ON 的故障注入专项。

证据在 `.tmp/m14/artifacts/h3-matrix/<平台>-<档位>-<策略>/`：`proof.json`、网络次数／body hash、脱敏的请求正文与响应、可取得时的失败或精准截图；这些含用户创作内容的证据不提交。摘要为各轮 `*-summary.json`，最终按 proof 的完整状态合并记录。响应正文截断不会作为成功，旧结果即使仍可见也不计新结果。

<!-- LIVE_MATRIX_START -->

已记录真实 API 通过 24/24 项。下表以实际完整成功为准；离线重放没有计入真实 API 通过。

| 台          | 档位         | Token    | 状态 |  秒 | 新提示词字符 | HTTP 发送 | 智能分段 | 证据目录                                   |
| ----------- | ------------ | -------- | ---- | --: | -----------: | --------: | -------- | ------------------------------------------ |
| MOVIE       | quick        | quality  | 通过 | 152 |         3898 |         3 | ON       | `MOVIE-quick-quality`                      |
| MOVIE       | quick        | balanced | 通过 | 317 |         5056 |         3 | OFF      | `MOVIE-quick-balanced`                     |
| MOVIE       | quick        | economy  | 通过 | 200 |         8289 |         3 | ON       | `MOVIE-quick-economy`                      |
| MOVIE       | director     | quality  | 通过 | 221 |         9250 |         3 | ON       | `MOVIE-director-quality`                   |
| MOVIE       | director     | balanced | 通过 |  93 |         3571 |         2 | OFF      | `MOVIE-director-balanced`                  |
| MOVIE       | director     | economy  | 通过 | 239 |         8034 |         4 | ON       | `MOVIE-director-economy-retry1`            |
| MOVIE       | professional | quality  | 通过 | 425 |         8215 |         6 | ON       | `MOVIE-professional-quality-retry5`        |
| MOVIE       | professional | balanced | 通过 | 378 |         7434 |         5 | OFF      | `MOVIE-professional-balanced-retry5`       |
| MOVIE       | professional | economy  | 通过 | 441 |         5001 |         7 | ON       | `MOVIE-professional-economy-retry7`        |
| MOVIE       | precision    | quality  | 通过 | 274 |         6221 |         4 | ON       | `MOVIE-precision-quality-retry5`           |
| MOVIE       | precision    | balanced | 通过 | 259 |         5347 |         3 | OFF      | `MOVIE-precision-balanced-retry5`          |
| MOVIE       | precision    | economy  | 通过 | 152 |         4294 |         3 | ON       | `MOVIE-precision-economy-retry7`           |
| SHORT_DRAMA | quick        | quality  | 通过 | 190 |         6832 |         3 | ON       | `SHORT_DRAMA-quick-quality`                |
| SHORT_DRAMA | quick        | balanced | 通过 | 293 |         6314 |         3 | OFF      | `SHORT_DRAMA-quick-balanced`               |
| SHORT_DRAMA | quick        | economy  | 通过 | 199 |         7140 |         3 | ON       | `SHORT_DRAMA-quick-economy`                |
| SHORT_DRAMA | director     | quality  | 通过 | 114 |         2772 |         3 | ON       | `SHORT_DRAMA-director-quality`             |
| SHORT_DRAMA | director     | balanced | 通过 | 177 |         5092 |         2 | OFF      | `SHORT_DRAMA-director-balanced`            |
| SHORT_DRAMA | director     | economy  | 通过 | 195 |         7720 |         3 | ON       | `SHORT_DRAMA-director-economy`             |
| SHORT_DRAMA | professional | quality  | 通过 | 498 |         6039 |         7 | ON       | `SHORT_DRAMA-professional-quality-retry2`  |
| SHORT_DRAMA | professional | balanced | 通过 | 342 |         7288 |         5 | OFF      | `SHORT_DRAMA-professional-balanced-retry2` |
| SHORT_DRAMA | professional | economy  | 通过 | 413 |         6553 |         6 | ON       | `SHORT_DRAMA-professional-economy-retry7`  |
| SHORT_DRAMA | precision    | quality  | 通过 | 208 |         2719 |         5 | ON       | `SHORT_DRAMA-precision-quality-retry2`     |
| SHORT_DRAMA | precision    | balanced | 通过 | 317 |         4713 |         4 | OFF      | `SHORT_DRAMA-precision-balanced-retry2`    |
| SHORT_DRAMA | precision    | economy  | 通过 | 254 |         4233 |         4 | ON       | `SHORT_DRAMA-precision-economy-retry5`     |

<!-- LIVE_MATRIX_END -->

最终三项使用最终安装版本重跑：电影专业 economy 441 秒／5,001 字／7 次发送，短剧专业 economy 413 秒／6,553 字／6 次发送，电影精准 economy 152 秒／4,294 字／3 次发送；均为 0 错误／0 警告／0 漏镜、60 秒总时长。其他 21 项在前面的候选版本完成，之后受影响的原始响应在最终内核回归。真实矩阵全部为中文；英文和独立混合语言设置由真实 Core＋确定性 transport 的集成测试验证，未追加整套英文真实 API 矩阵。

电影专业 economy 的 retry5 在 474 秒后仍有三项光线过渡拒绝：镜头之间没有完整保持原光线基线，且角色脸部散射光与全局日光描述交替。该失败不算成功，没有关闭光线检查或替模型补写事实；最终 retry7 经原有有界模型修复后通过。

## 原失败响应在最终应用的前后对照

下表使用完全相同的已有 API 响应，不改内容，走正式 Main、导演规划、H3 编译与输出框。回归 transport 从本地读取原始 SSE，明确禁止外部请求，故这些结果不计入上方真实 API 组合数。

| 原始组合                         | 修复前实际应用           | 最终应用重放        | 错误／警告／漏镜 |
| -------------------------------- | ------------------------ | ------------------- | ---------------- |
| SHORT_DRAMA-professional-economy | 538 秒后拒绝，保留旧结果 | 30 秒完成，8,218 字 | 0／0／0          |
| MOVIE-precision-economy          | 299 秒后拒绝，保留旧结果 | 29 秒完成，3,565 字 | 0／0／0          |

对应证据目录为各组合的 `-retry5` 与 `-retry8`，后者 `proof.replayed=true`、`replay-source.json.externalRequests=0`；两份日志均有“导演规划完成”。此前八份失败回答还在应用中完成过回归，最终内核再对其中八份及本表两份共 10 份逐项重放，全部 0 错误／0 警告。

## 测试与构建

| 检查                                    | 最终结果                                                                                               |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 修改后 Core 全量测试                    | 1,592 通过，0 失败；551.42 秒                                                                          |
| Core source／tests typecheck            | 通过；独立构建显式 `--types node`                                                                      |
| prompt-engine Vitest                    | 20 文件，128 通过                                                                                      |
| prompt-engine Node 集成                 | 68 通过，包含 24 组合、安装 inventory、语言、版本清除和真实编译                                        |
| desktop 完整 renderer＋相关 Main/native | 267 文件，2,774 通过；158.56 秒                                                                        |
| prompt-engine、desktop typecheck        | 通过                                                                                                   |
| Electron Main build                     | 通过，929 模块；原有 world-map 循环 chunk 警告仍在                                                     |
| Electron 原生驱动                       | ABI 130 保留，测试用隔离 Node ABI 137 binding；不切换用户应用使用的二进制                              |
| 格式与 diff 检查                        | 全仓 Prettier 通过；普通源码 diff 检查通过，标准 patch 的空上下文行用 git 的 blank-at-eol 例外检查通过 |

初次引擎回归受 Codex 继承的 PowerShell 模块路径影响，旧 Windows PowerShell 找不到 `Get-FileHash`；显式恢复系统模块路径后通过。一次 Core 全量检查在编辑 staging、尚未更新 inventory 时失败并停止，错误为 `Package integrity mismatch`；完成修改后冻结 source、构建、更新逐项 inventory、安装，最终 1,592 项全通过。诊断阶段为吸收新的实际失败与复核反例，主动停止过中间全量运行；停止的运行不计最终通过。新测试曾因 tuple 推断为 string | undefined 而未过 typecheck，补充 as const 后最终 source／tests typecheck 通过。不把这些中途环境／完整性失败或模型失败隐去，也不计作最终通过。

复跑环境与命令（PowerShell）：当前有用户 Electron 窗口时，测试使用已留存的独立 binding，不切换共享原生二进制。

```powershell
# 在工作树根目录；这两项只影响当前测试 shell
$env:NODE_OPTIONS='--require=D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026/.tmp/m14/node-sqlite-binding.cjs'
$env:PSModulePath="$env:WINDIR\System32\WindowsPowerShell\v1.0\Modules"
node node_modules/typescript/bin/tsc -p packages/prompt-engine/tsconfig.json
node node_modules/typescript/bin/tsc --noEmit -p apps/desktop/tsconfig.json
node node_modules/typescript/bin/tsc -p .tmp/m14/core-output-language-patch/tsconfig.check.json --types node
# apps/desktop 目录
node ../../node_modules/vitest/vitest.mjs run
# packages/prompt-engine 目录
node ../../node_modules/vitest/vitest.mjs run
node --import tsx --test tests/*.test.mjs
# .tmp/m14/core-output-language-patch 目录
node --import tsx --test --test-concurrency=8 tests/*.test.ts tests/*.test.mjs
```

独立 binding 和解包的 Core 源码位于本机忽略的 `.tmp/m14`。在新检出环境，应先关闭 Electron，再按仓库的 `pnpm native:node`／`pnpm native:ensure-electron` 在 Node 测试与应用之间切换；运行时不要用重编译替换被占用的二进制。Core 更新／解包步骤见扩展指南。真实 API 矩阵脚本 `.tmp/m14/h3-live-matrix.mjs` 与 `h3-matrix-bootstrap.cjs` 使用隔离 profile、重映射项目路径并隐藏测试窗口；`H3_PLATFORM` 选台，`H3_CASES` 传 Skill／token 列表，`H3_RUN` 区分副本，`H3_SUFFIX` 保留前次失败证据。

## 修改与版本追踪

应用／引擎文件：`prompt-planning-gateway{,.test}.ts`、新 `prompt-chat-stream{,.test}.ts`、`prompt-model-profiles.ts`、`settings-handlers.ts`、`native-harness.ts`；引擎 `director-bridge{,.test}.ts`、`director-dimensions-guidance.ts`、`output-language-guidance{,.test}.ts`、新 `tests/h3-mode-matrix.test.mjs`；补充 `semantic-envelope-guidance.ts` 的跨字段指导、`OutputPanel.tsx` 的旧版本语言说明。

Core 修改保存在 `patches/@prompt-skills__h3-prompt-director@2.1.1.patch`，相应更新 `metadata/M09_CORE_DEPENDENCY.json`、`core-release-pin.ts`、`pnpm-lock.yaml`。此次 overlay SHA256 为 `f3dc217f3e3f8406945dc0dd80f7383edd5ce6ec96815dd33ba4f6d2f6476fe5`，inventory 为 1,697 资产；原 vendor 归档和六份 sealed 包不变，公开运行时出口仍为 339。

Core 包内涉及 `model-adapter.ts`、`skills/repair-eligibility.ts`、`types.ts`、`core/{director-planning-contract,neutral-planning,subject-execution}.ts`、`planning/{rule-engine,plan-normalizer,segment-content-splitter}.ts`、`validation/prompt-validator.ts`、`target-compilers/h3/director-ir-lowering.ts`、`tests/{first-shot-continuity,end-state-fallback,h3-output-language,professional-level-policy,validator}.test.ts` 及相应 dist／map／声明／回归测试／inventory。新增 helper 没有开放私有子路径。

## 电影台历史中英混排核对

用户 11 月 3 日反馈记录仍混排。只读备份用户项目数据库后确认：已保存的电影台历史包含 11 月 2 日 17:50:18 生成的版本，正文为“采用 WIDE，ENERGETIC_FOLLOW”和英文场景／情绪，旧来源配置没有 outputLanguages；当前配置三项均为 zh。更改设置并不重写旧版本，按用户已确认要求不调用翻译或生成双语副本。为未记录语言的历史结果增加就地说明，防止将下一次生成的语言误认为当前记录的语言。

隔离副本中新生成的电影 quick／director 三策略结果已逐行检查：除 H3 结构标记 `[Shot] At`、`[reference generation]`、`<Subject N>` 等协议引用外，描述性正文为中文。八维和情绪值直接由生成 API 按各自语言返回；没有把旧英文记录当成新的中文结果。本轮保留 H3 固定结构标记和素材引用；它们与描述性正文分开，不能把协议标记冒充英文描述。

## 后续修改 Skill 与人工复核

[Skill 修改与扩展指南](M14_H3_SKILL_EXTENSION_GUIDE.md) 标明实际包加载、四档位 registry、电影／短剧策略、token policy、H3 模板／编译／校验位置，以及未来目标模型定义／capability／adapter／compiler 的接入位置。用户个人 Codex 技能目录与应用打包的运行时是两个位置；修改前者不会自动热更新应用。现有结构允许继续修改 H3 源码和升级版本，没有把 H3 固化为最终模板，也没有额外添加空模型占位或不必要的热加载框架。

用户复核：

1. 保存未保存内容，重新打开该工作树的应用，确保 Main 加载本次修复。
2. 电影台选导演档／balanced，U3 设置三个输出语言均选中文并点“一键同步”，关闭智能分段；用上述一分钟简介生成一次。短剧台选精准控制／economy、最终中文，开启智能分段后再生成一次。OFF 不应有分段调用，ON 应先规划时长；精准档会说明容量边界与叙事提议的区别。其余组合已在表中逐项记录，人工复核不必再重复 24 次调用。
3. 每次必须看到“导演规划完成”，且输出框出现新结果；不能只根据“开始接收”或“已返回”判断成功。网络重试应只发生在当前调用，正文断开要说明丢弃未完成内容；取消后不能继续发送。
4. 电影台保留最终提示词／八维公式／情绪弧线；短剧台仅最终提示词。设置输出语言用于下一次 API 生成，不转换当前版本。已绑定演员使用正式 H3 角色引用，未绑定演员的方括号角色名称应可读。
5. 检查版本横排与清除：只清当前台，保留框内版本为 1，另一台独立保留；这些行为不因本次内核修复改变。先前 imported／手改版本或清除后的父链接删除不参与新的创作规划输入。

持续不可用的外部网络、API 拒绝或不符合 schema 的模型回答仍应明确失败并保留旧结果；这类失败不代表应当发布半截或未经校验的内容。
