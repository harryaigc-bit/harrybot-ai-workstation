# M09 completion report

验收状态：**M09_MODULE_COMPLETE=YES，M09_READY_FOR_FINAL_REVIEW=YES**。A01–A14全部完成；正式包、全量回归、真实 Electron、原生数据库检查及 A14 CLEAN checkpoint 已实际确认。STOP，等待 ChatGPT 最终验收。

## Baseline and Git

工作站 `m08-final^{}` = `9b5b0a1f242eae2d24ed529880a96aaf71c48970`。`integration/m09` 在该基线 CLEAN 创建，再接入已验收 PRECHECK `daeaaf347c389c1079129e7d1894ace5ef4c805e`。M08 标签、封版历史及历史 migration 定义未修改。

工作树：`D:/hairuibo-worktrees/hairuibo-m09`。所有临时日志、数据库、运行截图、缓存及包验证位于该工作树 `.tmp/m09/`，Turbo 使用 `.tmp/turbo-cache`。

| 阶段 | 独立 checkpoint commit                     |
| ---- | ------------------------------------------ |
| A01  | `0b8769b9da63135704a632668d09b4bf6c55349c` |
| A02  | `9e2f93611f42e87b844dac3d7388b08c7e2d6f7a` |
| A03  | `41ca411ba4daa6f93c9da7e23b2128057ec2fb92` |
| A04  | `563ef052567678eabbc0f31d79296f3ae3cf66fe` |
| A05  | `4c0d71dcc213853d5dcc1c7a9e1e4ae46814f4ff` |
| A06  | `f8641028dcc8f7631efc1f6480fae86d449fff12` |
| A07  | `33f0c3c0534babaa84a171b418d2451c4669826d` |
| A08  | `5181a21e86f4114716dd74193961134081c3c783` |
| A09  | `543726dedef9fd94c683efb892d9b77dbb032380` |
| A10  | `c3f4e58b3fe0610253471f270923629b46d30ca7` |
| A11  | `f82c18237029375e94565ab8448954f28345ff93` |
| A12  | `feb8c224c969a41d8ca3eb9ddd808a174291fe61` |
| A13  | `733e1fdba1b5d2e1565110c0237d0f456a2fcd2b` |
| A14  | `16c037d53aa6f904c14a860f28de9706fb4c4b66` |

A14 checkpoint 后另行提交本完成报告，避免将尚未生成的自身 SHA 冒充已知提交。最终 CLEAN 由提交后 `git status --porcelain` 确认。未创建 `m09-final` 或 `M09-FINAL-SEALED`，未进入 M10/M14。

## Core installation and public boundary

产品名称 Hairuibo Director Core，正式稳定版本 `2.1.1`；兼容技术 ID `@prompt-skills/h3-prompt-director`。Skill 安装使用完整 ZIP 内容包装为本地 npm 容器，三个消费者与 `pnpm-lock.yaml` 固定同一文件依赖和完整性，不将 Core 源码复制为工作站生产代码。`createDefaultRegistry` / `PromptSkillEngine` 从 package root 加载 `hairuibo-director-core`；产品版本与 Skill 内部 `1.16.0` 实现来源分开记录。

原始 Core worktree `D:/hairuibo-worktrees/hairuibo-director-core-h04` / HEAD `16361fb78faae4bfc268e6d0315b44544ecc9f1b` 保持 CLEAN；原始 ZIP SHA256 `588566a53eb934fe01fe518cb671e36ec5f4a56a2cb0e9c542257c29191d01d1`，原始 npm SHA256 `cf0ed77e9c3c598a274369dba0ed14d5e90ab2e1df688e1c2eecd6c64e403139` 保留。

实际安装的独立兼容工作树 `D:/hairuibo-worktrees/hairuibo-director-core-m09-pacing` / branch `codex/m09-public-pacing` / HEAD `2df804412b0e81545490d063aab87f96df449896`：

- `8f12eba376e804df0955908b9070a21878850bb2` 只公开已有 generation-planning handoff 函数和类型。
- `ad0afbe879529e95c6108cb2f4dd9b79759c9a0e` 更新公共导出快照。
- `2df804412b0e81545490d063aab87f96df449896` 修复实际 Seedance i2v 模型引用语法在 execution validation 中被误认为凭据，并关闭字符串路径碰撞造成的扫描绕过；保留普通凭据拒绝。

最终 ZIP `.tmp/m09/artifacts/hairuibo-director-core-v2.1.1-m09-execution-final.zip`，SHA256 `2b1ad8d87511d75182c6bd43c6c63a39ef2449ede4d83688e9960c6f9b6dba2d`，38,335,251 bytes。完整 npm 容器 `vendor/hairuibo-director-core-v2.1.1-m09-execution-final.tgz`，SHA256 `42ce6533ca372edf6cef488544208e29edab76146388604a9e52dad6a15bbf78`。339 runtime exports、1686 inventory assets、6 sealed knowledge dependencies。固定证据：`metadata/M09_CORE_DEPENDENCY.json`、`packages/prompt-engine/src/core-release-pin.ts`、三个 package.json 与 lockfile。

所有生产 Core 消费从 package root 进入；private/src/internal/test helper imports = 0。Renderer 无 Core/Node/SQLite runtime。Core 原有策略、Planning、知识内容、Prompt Variant 合同及 Provider API未重写。历史 A01/A13 报告记录的是各阶段当时的安装版本，本报告和最终 metadata 记录当前版本。

## Facts, context and planning

唯一 `prompt-engine` 事实桥使用现有 M02–M08 owners：Project/Story/Scene、Script Document/Block、Character/State、原始 relationship prose、Location/geometry/units、Database Action/Expression/Dialogue，以及九类资产引用。保留稳定 ID、项目归属、nullable 值、单位、source provenance 和 fingerprint。缺失字段返回显式 GAP；required GAP 阻止生成。没有第二套 Character/Location/Action/Expression/Asset 数据库。

`PromptGenerationContext` 是事实投影，包含 source IDs/fingerprint、配置、required/forbidden、asset refs 和 provenance。Natural Language 通过 public Core PRIMARY structured understanding，再进入 qualified neutral planning；Script 使用 public Script Parser/Intelligence、绑定真实 Scene/Character 后进入同一规划路径。Main 使用既有 M02 executeTask Gateway 与 OS 加密凭据引用，有限 repair 及 cancel/dispose 边界。

Creative Profile 显式 MOVIE / SHORT_DRAMA / omitted；不从 Project.type 推断，不在 migration 回填 MOVIE。professionalLevel quick/director/professional/precision、tokenMode quality/balanced/economy 与 generationMode/targetModel/modelVersion/outputMode 正交。

边界：Script/Scene facts → Creative Profile → Director Planning → Neutral Planning Result → model selection → Model Adapter/Compiler → target prompt → Prompt Variant → GenerationExecutionPackage。H3 grammar/renderer/reference tags/task mapping 只进入 H3 adapter；模型时长来自 capability/segment 层。61 秒原始 Shot 保留，测试声明 15 秒目标能力产生 Core adaptive split（约五个 12.2 秒片段）。工作站没有第二套 Director Planner、PK runtime、Prompt-to-Prompt translation 或时间拆分算法。

## Variant, Version, assets and execution

public key/2 明确区分 targetModel、modelVersion、outputMode 和 generationMode。生成/人工编辑 append 新 Version；最新、当前 UI 选中与 adopted active 分开。事实/profile 改变标记 stale/needs-regeneration，旧文本及 userEdited 保留。编译前重验完整 sourceDocument、选中 authored Scene 和 creative strategy，拒绝 coherent 但来源不匹配的 Director sidecar。

九类 Asset Reference 从实际 owner 获取；Project/version 检查、32 MiB 上限、文件 SHA256、physical containment、显式 placement/subject binding 与来源快照防止跨项目引用。实际 PNG 通过 Main transport 和 Core i2v，而非仅空 DTO。

五个既有 public adapters：H3、Seedance 2.0、Seedance 2.5、Kling、Veo；分别保留真实版本与 output/mode 合同，四种 H3 output 与六种 generation modes；unknown/reserved/unverified capabilities 明确拒绝/显示原因。模型切换复用同一 neutral Director，不重新生成 Script Facts，不追加 AI planning 调用。

adopted Version → public Core cinematic/execution/handoff → capability-bounded GenerationExecutionPackage → ProviderRegistry/CapabilityRegistry/ProviderResolver/CapabilityValidator/DefaultExecutionAdapter。注册、兼容性与实际外部提交分开；无虚假 READY/厂商支持声明。

## Persistence, lifecycle and UI

新增且仅新增 Project migration `m09_a10_prompt_workspace`，旧 migration 定义不改；creative_profile nullable、旧项目不回填。一个 Project JSON snapshot/CAS revision 原子保存 configuration/context/IR/history/packages；clone-before-await、事务内 revision/ownership 重验、不可变 Version origins 保留。既有 lifecycle contributor 完成 populated clone/import/backup/restore/relocate/delete 及失败回滚；live IDs remap，原始历史来源保持并标 stale。Global 无工作区写入。

Main 复用单一 ProjectSession owner，十三个 typed operations。Project/session/request/source/revision/cancel/dispose 在异步前后与提交点重验；typed preload 无裸 ipcRenderer，Renderer 无原生访问。最小页面接入既有导航/布局，支持显式 profile、独立控制、来源和资产选择、生成、重新编译、历史、编辑、采用、stale、save/restore、execution/能力原因。没有 M14 UI 重构。

## Verification and repairs

| 检查                            | 结果                                                                        | 实际证据                                                                                                         |
| ------------------------------- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Core正式全量                    | 1483/1483，失败0，exit0，1063163.2157ms                                     | Core `.tmp/m09/logs/core-execution-full-final.log`                                                               |
| Core typecheck/lint/build       | 全部exit0；AST321文件errors0                                                | Core `core-execution-typecheck-final.log` / `core-execution-lint-final.log` / `core-execution-scanner-build.log` |
| ZIP/package                     | 11/11 baseline +11/11 poison，外部读0；6missing/6tamper/1runtime-tamper拒绝 | `.tmp/m09/artifacts/a14-core-zip-verification.json`                                                              |
| H04公共包根合同                 | 2/2，失败0，exit0；六mode中立路径/private拒绝                               | `.tmp/m09/logs/a14-h04-root-contract-final.log`                                                                  |
| 工作站test/typecheck/lint/build | 80/80 tasks，cached0，4962/4962 tests，失败0，6m26.417s，exit0              | `.tmp/m09/logs/a14-workspace-formal-final.log` / `a14-workspace-gates.json`                                      |
| workspace lint / Prettier       | errors0、warnings0 / PASS，exit0                                            | 全量日志 / `.tmp/m09/logs/a14-prettier-formal-final.log`                                                         |
| Electron生产运行                | 10项连续步骤全部通过，exit0                                                 | `.tmp/m09/logs/a14-electron-runtime-formal-final.log` / `a14-electron-runtime-proof.json`                        |
| 原生postcheck                   | 4DB FK0/integrityok/global0/crossProject0，事实digest不变                   | `.tmp/m09/logs/a14-native-formal-final.log` / `a14-native-proof.json`                                            |
| seal/private/迁移/代码范围      | M08不变，private0，历史迁移定义不变，143新源码均<300行，无M10/M14/final tag | `.tmp/m09/artifacts/a14-final-audit.json`                                                                        |

工作站4962项 = Vitest4918 + Node native44。20个包全部通过；Database1322、DatabaseEntry1095、Project243、Desktop396、Engine69+35、Workspace9+9。M02–M08既有回归随全量测试通过，新增失败0。所有缓存结果被强制绕过；安装阶段的deprecated依赖提示不是workspace lint warning。

真实运行保存revision7、4 Variants、8 Versions、5 execution packages；8次本地planning HTTP请求，模型重复编译/重启不追加请求。完整持久化JSON状态、采用/编辑/stale历史、执行包在重启后保持。真实read-only/closed/crossProject/invalid-ID/unknown capability路径均拒绝。Electron33.4.11 ABI130，仅本工作树切换；退出后恢复Node24.19 ABI137并实际检查四DB。截图 `.tmp/m09/artifacts/a14-electron-before-restart.png`、`a14-electron-restored.png` 已查看。

A14 真实失败与最小 RED→GREEN：

- Core 产生 `pver_<32hex>` ID，被 Main UUID-only archive guard 拒绝。公共 producer RED 和 Electron RED 均复现；仅 Version/package archive ID 使用 bounded identifier，Project/request/source/model 保持 UUID。21 项 boundary 测试通过。
- 采用较旧 Version 后 UI 自动跳最新。真实 Electron 与 focused RED 复现；选择器保持已有选择，只有新 Version append 时选新最新，store focused7/7通过。
- 实际 Seedance `token: @Image1` 在 execution/persistence 被 generic credential scanner 误拒绝。Core public execution RED、真实 Electron 和 native repository RED 复现。只对真实 Prompt Version 子树使用既有 public prompt scanner，其余字段严格扫描；普通 credentials 和 dotted/bracket literal-key collision 均拒绝。独立审查发现并关闭两个路径碰撞绕过；没有全局凭据豁免。
- 首次全量任务有 worker RPC 超时，测试断言已通过；降低任务并行至3后强制无缓存全量验证。截图超时和可选 undefined 在 JSON 持久化比较中的差异属于验收脚本问题；最终比较完整持久化 JSON 合同。

RED/GREEN 日志均在 `.tmp/m09/logs/`；Core 在自身 `.tmp/m09/logs/`。阶段详细证据见 A01–A13 报告与 `A14_FINAL_REGRESSION_REPORT.md`。最终独立 read-only review：无剩余 Critical / Important / Minor；独立 Core root2/2、Workspace pure2/2、Desktop boundary/selection28/28，exit0。

## HIGH closure

| HIGH | Owner           | Closure evidence                                                                                                                                     |
| ---- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| H05  | A02/A03/A06/A11 | 原始 fact projection/GAP/portable source 和 scope tests；相同 authored records/fingerprint/assets 的 E2E，真实 Electron后原生事实 digest 不变        |
| H06  | A01/A08/A09/A11 | 五 adapter exact identity、unknown/unverified rejection、真实 UI unsupported reason；Core package/provider capability validation；编译不冒充真实执行 |
| H07  | A05/A10/A11/A12 | append/edit/adopt/stale/CAS、异步 session/cancel/dispose、populated lifecycle rollback；真实 restart restore 与 closed/read-only 拒绝                |
| H08  | A01/A11/A14     | 正式 ZIP-only isolated verification/native ESM CJS；真实 Electron33.4.11 ABI130、退出后恢复仅本工作树 Node24.19 ABI137，四 DB integrity/FK 检查      |

PREDEV HIGH0，Stage-owned HIGH 0。具体证据全部成立后才闭合，不把历史 PRECHECK pass 替代当前实际运行。

## Known limits and handoff

`LIVE_PROVIDER_EXECUTION=NOT_EXECUTED_CREDENTIALS_UNAVAILABLE`。真实 Electron 通过本地 deterministic HTTP planning transport 与显式 test-only target capabilities 跑生产 Main/Preload/Renderer/Core；没有外部厂商真实生成、云 GPU、ComfyUI 或 SDK 执行证据。真实凭据验收须由后续授权环境完成。

Location 完整 geometry 暂无 Core 对应槽位，原始 geometry/单位保存在来源快照并明确 GAP；关系 prose 不伪造 structured graph。unknown/unverified capability 保持关闭。

M10 handoff 仅为现有 public package/Variant/Version/provenance/capability DTO 和 snapshot contract；业务 Shot/Segment/Portfolio 绑定没有提前实现。M14 visual/UI 重构延后；本阶段仅提供必需功能页面。未发现需要修改封版历史、重写 Core 或危险迁移的 Hard Blocker。

## Final flags

```text
PREDEV_HIGH_RISKS_REMAINING=0
STAGE_OWNED_HIGH_REMAINING=0
CORE_211_PACKAGE_VERIFIED=YES
CORE_211_INSTALLED=YES
CORE_VERSION_PINNED=YES
PRIVATE_CORE_IMPORTS=0
WORKSTATION_CORE_DATA_BRIDGE_PASS=YES
PROMPT_CONTEXT_PASS=YES
CREATIVE_PROFILE_INTEGRATION_PASS=YES
LEGACY_NO_PROFILE_PASS=YES
PROMPT_VARIANT_PASS=YES
PROMPT_VERSION_PASS=YES
MODEL_VERSION_IDENTITY_PASS=YES
ASSET_REFERENCE_BRIDGE_PASS=YES
DIRECTOR_CORE_BRIDGE_PASS=YES
DUPLICATE_DIRECTOR_LOGIC=NO
MODEL_ADAPTER_INTEGRATION_PASS=YES
PROMPT_TO_PROMPT_TRANSLATION=NO
GENERATION_EXECUTION_PACKAGE_PASS=YES
PROVIDER_PUBLIC_API_PASS=YES
PROMPT_PERSISTENCE_PASS=YES
PROJECT_LIFECYCLE_PASS=YES
IPC_SECURITY_PASS=YES
PRELOAD_CONTRACT_PASS=YES
MINIMAL_PROMPT_UI_PASS=YES
MOVIE_SHORT_DRAMA_E2E_PASS=YES
SCRIPT_FACT_INVARIANCE_PASS=YES
ASSET_BINDING_INVARIANCE_PASS=YES
LEGACY_E2E_PASS=YES
FULL_TEST_PASS=YES
TYPECHECK_PASS=YES
BUILD_PASS=YES
WORKSPACE_LINT_ERRORS=0
WORKSPACE_LINT_WARNINGS=0
PRETTIER_PASS=YES
ELECTRON_RUNTIME_PASS=YES
HISTORICAL_MIGRATIONS_CHANGED=NO
M10_SCOPE_LEAK=NO
M14_SCOPE_LEAK=NO
NEW_M02_M08_REGRESSION=0
GIT_CLEAN=YES
M09_MODULE_COMPLETE=YES
M09_READY_FOR_FINAL_REVIEW=YES
LIVE_PROVIDER_EXECUTION=NOT_EXECUTED_CREDENTIALS_UNAVAILABLE
```

A01–A14 完成后 STOP，等待 ChatGPT 最终验收。
