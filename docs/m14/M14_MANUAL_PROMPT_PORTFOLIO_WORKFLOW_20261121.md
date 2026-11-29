# 专注模式：剧本、提示词与作品集手动工作流

> 保存交互已由 [0.1.51 场级逐条分配](M14_SCENE_PROMPT_DISTRIBUTION_20261121.md) 替代。本文保留先前实现及验证记录，不作为当前操作说明。
> 日期：2026-11-21（Asia/Taipei）。源码目录：`C:\Users\MECHREVO\Desktop\hairuibo-ai-workstation`；分支：`integration/m14`；基线 commit：`fc816c2`。本次修改尚未提交，未推送、合并或打标签。工作区原有大量未提交修改，未回滚其他任务内容。本文为 Codex 自测交付记录，最终交互和创作效果待用户目视验收。

## 用户需求

专注模式已经确定作品，保存不应再选择作品。剧本按场选取、复用现有 H3 Skill，经 API 或 CLI 规划后，应填入作品集已经建立的空白制作段，并有直接查看入口；不应不断添加新段。电影场景与短剧分集分别关联。

## 原因与修改

1. 原保存弹窗独立维护作品选择，没有继承专注作品。现在优先使用专注作品；绑定过目标的生成结果直接显示目标段，取消重复作品选择。普通版本保存同样继承专注作品，只能选已有空段，移除追加段入口。
2. 剧本原生标题区块与作品集制作段没有明确对应；没有显式时长时，导演目标回落到 10 秒。检查到实际长场次的旧调用：理解 33 秒、4,118 字符；方案 219 秒、17,731 字符；实际只规划 10 秒、4 片段、9 镜头，而非整场 7–8 分钟。17,731 是完整方案的字符数，不是最终提示词字节数。旧最终框约 6,136 字符、15,936 UTF-8 字节。
3. 现在在剧本弹窗确定作品集场次／分集，并记住人工对应关系；已有可靠场次 ID 时自动匹配。只从该单元中筛出空段，生成总时长取所选现有段时长之和。默认选择不超过约 60 秒的完整空段前缀，用户可扩大范围；不截断、不延长制作段。界面不增加解释性段落。
4. 宿主在原有 Director 模型适配器上附加既有段边界、来源时间和 H3 15 秒片段约束。30 秒制作段可容纳多个 H3 片段；内核规划仍按叙事处理。模型跨越制作段边界、漏片段或超时长时明确拒绝，绝不静默重排或绕过内核校验。已占用时间段跳过，指导模型仅处理空白区间。
5. 原组合结果保存逻辑仅挑第一镜头版本。现在绑定本次全部编译镜头，记录每个生成片段所属现有制作段；一个事务写入提示词、镜头及采用关系。不新建／删除制作段或节点，不改原时长。
6. 实测发现旧版本的 `history.needsRegeneration` 会让新生成且有效的结果也无法填充。现在按当前结果、当前版本与来源指纹校验，不用历史汇总标记拒绝新结果。实际来源变化仍由主进程重新读取验证。
7. 实测还发现 IPC 复数 `versionIds` 被当成 UUID 数组，而内核版本是 `pver_...`。复数版本 ID 现在采用与单个版本 ID 一致的有界格式验证；路径、重复值、空数组与异形值仍拒绝。
8. 保存后显示“在作品集查看”，持久化作品、场／集、第一条目标段与提示词／镜头面板，再切到作品集。原作品集只显示提示词前 240 字，现在可展开完整提示词，各镜头当前采用状态独立显示。
9. 短剧分集是 `EPISODE`（底层幕表 ID），剧本标题关联的是 `SCENE`（场表 ID）。新增 SCRIPT 输入的 `portfolioUnit: {id, kind}`，与 `selection.sceneId` 分开；生成时验证目标种类，项目复制时分别重映射。旧电影结果保留 sceneId 兼容读取；项目复制不会携带旧的填充目标。

没有改动封存 Director Core 2.1.1、模型密钥、付费接口或 Antigravity 登录。没有新增生产数据库表；目标元数据存入现有提示词工作区状态。

## 真实复现与验证

全部生成、创建测试作品和写入试验使用独立 profile 与项目数据库副本。执行前断言实际 DB 路径位于隔离目录。副本清空规划 API 配置，使用本机已登录 Codex；没有调用 Antigravity 服务。

测试作品：`手动流程隔离验证 b32c82`，电影场景“车站交接”。剧本 169 字符，45 秒；现有段为 30、10、5 秒，最后 5 秒已有人工镜头。

| 检查           | 实际结果                                                             |
| -------------- | -------------------------------------------------------------------- |
| 选取范围       | 两个空段，30 + 10 = 40 秒；已有 5 秒段跳过                           |
| Codex 理解     | 29 秒、3,274 字符                                                    |
| Codex 方案     | 214 秒、20,554 字符                                                  |
| 全流程等待     | 270 秒（包含内核初始化）                                             |
| 导演完成日志   | `导演规划完成：共 4 个片段，计划总时长 40 秒`                        |
| 生成片段       | 10 / 10 / 10 / 10 秒，均不超过 H3 15 秒限制                          |
| 最终提示词     | 4,901 字符                                                           |
| 第一空段       | 3 镜头、3 提示词绑定                                                 |
| 第二空段       | 1 镜头、1 提示词绑定                                                 |
| 制作段数量     | 隔离库全部段 71 → 71                                                 |
| 拓扑／时长     | 原节点、段 ID、顺序、时长不变                                        |
| 已有内容       | 第三段人工镜头不变，剧本区块不变                                     |
| 页面跳转       | 目标作品／场次／第一空段正确；提示词可完整展开                       |
| 重复保存／重载 | 不增镜头或版本绑定，重载仍存在                                       |
| 0.1.49 复核    | 复用先前已通过的生成结果，0 次额外模型调用，填充、跳转、全文显示通过 |

新增短剧隔离测试建立真实短剧作品、分集、序列、场、15 秒制作段和绑定场标题的原生剧本。`BUILD_CONTEXT` 接受独立 sceneId 与 EPISODE 目标；弹窗恢复分集目标、生成按钮可用、既有 15 秒范围正确。没有为此额外调用模型。生产服务原生测试也验证短剧目标不被误当成源剧本场次。

证据均在源码目录 `.tmp/m14/`：

- `manual-workflow-real-result.json`：生成日志、片段时长、写入数量、跳转状态。
- `manual-workflow-real-run.log`、`manual-workflow-resume-run49.log`：首次生成与最终构建保存验证。
- `manual-workflow-before-generate.png`、`manual-workflow-save.png`、`manual-workflow-portfolio.png`：实际窗口截图。
- `manual-workflow-episode-ui-result.json`、`manual-workflow-episode.png`：短剧场／集分离验证。
- `manual-workflow-red.log`、`manual-workflow-batch-guard-red.log`、`manual-workflow-episode-red.log`：修订前失败证据。

## 修改文件

以下列的是本次工作流改动范围；其中多个文件原本已有其他任务改动。

| 位置                                          | 文件与作用                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/prompt-domain/src/`                 | `prompt-input.ts`：显式场／集目标；`workspace-contract.ts`：宿主填充计划                                                                                                                                                                                                                                                                                                        |
| `packages/prompt-engine/src/`                 | `context-adapter.ts`：原生未绑定标题可显式对应；`context-validation.ts`：新输入校验；`portfolio-source.test.ts`：目标合同                                                                                                                                                                                                                                                       |
| `packages/prompt-workspace/src/`              | `lifecycle-state.ts`：复制重映射并清除旧目标；`workspace-lifecycle.test.ts`：场／集复制验证                                                                                                                                                                                                                                                                                     |
| `packages/portfolio-production/src/`          | 新增 `prompt-fill-layout.ts`、`prompt-fill-service.ts`；`index.ts` 导出：空段筛选、边界匹配与原子填充                                                                                                                                                                                                                                                                           |
| `packages/portfolio-production/tests/`        | 新增 `prompt-fill.test.mjs`：所有镜头、不改拓扑、重复保存、过期／占用拒绝与分集目标                                                                                                                                                                                                                                                                                             |
| `packages/ipc-contracts/src/`                 | `portfolio-command.ts`：`fill-prompts` 命令                                                                                                                                                                                                                                                                                                                                     |
| `apps/desktop/src/main/ipc/`                  | `portfolio-command-shapes.ts`、`portfolio-request-values.ts`、`portfolio-request-guard.test.ts`：命令结构和版本 ID 校验；`portfolio-commands.ts`：原子填充及实时来源见证；`portfolio-fill-layout.test.ts`：空段和时间边界；`prompt-service-factory.ts`、`prompt-workspace-dependencies.ts`：提供现有制作状态；`prompt-workspace-service.ts`：时长、模型约束、来源见证与填充计划 |
| `apps/desktop/src/renderer/prompt-workspace/` | `ScriptPromptEntry.tsx`：场／集与空段范围选择；`OutputPanel.tsx`：全部镜头保存                                                                                                                                                                                                                                                                                                  |
| `apps/desktop/src/renderer/portfolio/`        | 新增 `portfolio-prompt-fill.tsx`；`portfolio-prompt-save.tsx`：专注作品与已有段；`portfolio-prompt-panel.tsx`：全文及镜头采用；`portfolio-store.ts`：业务拒绝信息；新增 `portfolio-prompt-save.test.tsx`                                                                                                                                                                        |
| 版本／交付                                    | 根目录与 desktop `package.json`：0.1.49；本文                                                                                                                                                                                                                                                                                                                                   |

## 自动化验证

原生数据库测试使用现有 Electron ABI 130，未重建或替换依赖。系统 Node ABI 不同，不能直接运行该 SQLite 扩展；使用 `ELECTRON_RUN_AS_NODE=1` 运行测试。

| 范围                                         | 结果                                                                                                                                                         |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 全量 renderer                                | 共 168 文件、1,952 用例均取得通过证据：164 文件在 Electron 原生兼容运行器通过；另 4 个纯地图文件使用普通 Node 重跑 118 用例全部通过（45 个与首轮通过项重复） |
| 提示词／作品集 renderer 与新增布局、IPC 校验 | 18 文件、217 通过（其中纯 renderer 201）                                                                                                                     |
| Main IPC 回归                                | 4 文件、64 通过                                                                                                                                              |
| 最后 Main／CLI 适配器复核                    | 4 文件、43 通过；含 Codex 5、Antigravity 3 个模拟适配器测试，无真实 Antigravity 请求                                                                         |
| `prompt-domain`                              | 21 通过                                                                                                                                                      |
| `prompt-engine`                              | 139 Vitest + 68 原生通过；新增目标合同另 1 通过                                                                                                              |
| `ipc-contracts`                              | 75 通过                                                                                                                                                      |
| `prompt-workspace`                           | 10 Vitest + 12 原生通过；新增复制映射另 2 通过                                                                                                               |
| `portfolio-production`                       | 114 原生通过；新增分集目标另 1 通过；最终填充 4 用例重跑通过                                                                                                 |
| 类型检查                                     | desktop 及 prompt-domain、prompt-engine、portfolio-production、ipc-contracts、prompt-workspace 全部通过                                                      |
| ESLint                                       | 本次改动文件 0 错误；3 个既存非空断言 warning                                                                                                                |
| 构建与封存内核                               | Main／Renderer、staging、打包产物检查通过；Core 1,697 文件校验通过                                                                                           |

全量 renderer 首轮使用 Electron 原生兼容运行器，记录为 164 文件／1,879 通过、4 文件／73 失败；不能把该轮声称为全绿。失败集中在未改动的 `world-map-3d/png-height-decoder.test.ts`（1）与 `world-map-3d-host/previewHost.test.ts`（61）、`previewHost.cameraInput.test.ts`（8）、`previewHost.spatial.test.ts`（3）。这些文件使用 Web Streams、压缩解码与 jsdom 模拟，按 desktop Vitest 配置指定的普通 Node 运行后，4 文件 118／118 通过，用时 10.75 秒；没有为测试改动业务代码或依赖。原生 SQLite 用例仍必须用匹配 ABI 的 Electron。这是本次补跑确认的运行环境差异，不据此宣称修改了地图功能。证据：`manual-workflow-all-renderer.log/.err` 与 `manual-workflow-map-node.log`。

测试轮次存在重复用例，表中数字不能直接相加。renderer SSR 测试输出既有 `useLayoutEffect` 提示；Vite 配置存在重复 testTimeout 警告，均未导致用例失败。安装包未配置签名证书，构建按现有配置跳过签名。

## 安装与正式数据

安装目标为 `E:\dsh\Hairuibo\Hairuibo.exe`，桌面快捷方式指向同一安装。0.1.49 安装包同步到 `C:\Users\MECHREVO\Desktop\hairuibo-release\Hairuibo-AI-Workstation-Setup-0.1.49.exe`。用户已经要求修改后直接打开新程序，本次无需重复确认。实际安装版本 0.1.49，401 个 dist 文件与 staging 的 SHA-256 逐项一致；已打开有可见主窗口的安装程序。安装版只读检查通过：本机 Codex 可用、专注入口存在、24 个场次可选、预览只读，0 次模型调用，正式作品中没有隔离测试数据。

更新前检查正式窗口未在生成，正常关闭后通过 SQLite backup API 创建备份：
`C:\Users\MECHREVO\AppData\Local\Hairuibo-Recovery\20261121-manual-workflow\before-25c4686f-0d04-4e9d-a3bb-a219fdbf9057.db`。

正式 DB 在 `%APPDATA%\@hairuibo\desktop\workspaces\20a3955f-94e8-4c9e-9098-6e1832b9dfaf\project.db`，不在源代码或安装目录。测试数据库位于 `.tmp/m14/scene-prompt-profile-...`。没有把测试作品或模型配置同步进正式库，也没有批量生成或填入正式作品的空段。更新后逐行比对备份：173 个剧本区块、1 份剧本文档和 1 份制作状态与更新前完全一致；`PRAGMA integrity_check = ok`。证据：`manual-workflow-installed-result.json`、`manual-workflow-live-integrity.json`、`manual-workflow-install49.log`。

## 用户检查步骤

1. 提示词页保持专注当前作品，打开“剧本转提示词”。选剧本场次；已有可靠绑定自动选作品集场次，否则首次选择对应场／集。
2. 在“填充范围”选需要处理的现有空段。总时长来自这些段，已有内容不列入。长场次可以分批操作。
3. 选择原有“生成来源”中的 API 或 CLI（Codex），点击“生成提示词”。本次没有真实验证 Antigravity，会员过期时不要使用它。
4. 完成后点“保存”，不应再选择作品，也不应看到追加制作段选项。确认目标段后点“填充现有段”。
5. 点“在作品集查看”：应直接落在目标场／集的第一条目标段；提示词可展开全文，各镜头均有版本。段数、时长不应改变，手工已有内容应保留。
6. 再次保存同一结果，不应增加镜头。离开后重进，绑定结果仍应存在。

0.1.50 补充：旧的无制作目标生成结果可以直接保存，首次选择已有场／集和容量足够的空段即可；不要求重新生成，也不推测其覆盖了整场剧本。详见 [已生成结果兼容保存](M14_EXISTING_PROMPT_SAVE_20261121.md)。新规划同样改为一个“保存并查看”按钮，保存后立即定位作品集。

## 实际边界

真实 Codex 生成验收覆盖电影台 director/economy、40 秒空段范围，不代表已真实跑完一整场 7–8 分钟或全部专业等级。短剧本次验证了真实数据、界面、上下文和生产服务目标分离，没有新增真实模型调用。模型生成内容的文学／镜头质量仍需用户验收；旧测试结果里仍可见封存内核输出的 `script-character:...` 等内部引用，宿主已添加正文使用人物显示名的指导，但本任务不宣称该内容质量问题已完全消失。
