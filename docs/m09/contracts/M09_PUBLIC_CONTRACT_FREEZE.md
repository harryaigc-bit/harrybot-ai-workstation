# M09 public contract freeze

这是 PREP 合同冻结，未实现工作站产品功能。Core 独立仓库负责公共 schema、IR、adapter 与 Variant/Version 合同；工作站保留 M08 Facts、检索选择、项目/会话和后续持久化所有权。

Core repo: `D:/hairuibo-worktrees/hairuibo-director-core-m09-closure`。公共包唯一 entrypoint 为 `@prompt-skills/h3-prompt-director`；只允许 root imports，禁止 `src/**`、`dist/**` 深路径和私有 helper。完整 Core 合同见该 repo 的 `references/m09-public-integration-freeze.md:1`，机器清单见 `metadata/PUBLIC_API_MANIFEST.json:1`。

## 单一公共路径

M08 public services → main 中的 selected-facts projection/host provenance/GAP → `DirectorIntegrationInput` → `toPromptGenerationContext` → 既有 `generatePrompt` → `toDirectorIntegrationOutput` → `HairuiboDirectorIR /1` → 既有 `compileForTarget` → rich immutable `buildPromptVersion`（明确 key/2）→ future Workspace。

输入版本 `hairuibo-director-input/1`、输出版本 `hairuibo-director-output/1`、adapter `1.0.0`，代码证据 Core `src/director-ir/public-integration.ts:6`。`createDirectorIntegrationInput` 深拷贝/冻结；decoder 校验版本与 Context 顶层结构；output 校验 IR 版本、顶层结构、plain JSON/凭据/路径/目标泄漏规则和内容指纹后深拷贝/冻结（同文件 `:42`、`:52`、`:62`）。这不是完整 authored-fact preservation 证明，既有 generation 语义 validator 和真实 M08 fixture 验证不能省略。

Canonical public IR 是 rich `HairuiboDirectorIR`、版本 `hairuibo-director-ir/1`（Core `src/director-ir/types.ts:513`）。另一套 `DirectorIRV2 /2` 是保留的 public compatibility planning DTO，供既有 Script/Drama/Cinematic facade 使用；不改称 private，不删除，不作为 M09 事实源。Core 内部 `migrateDirectorIRV1ToV2` 与 `prepareCompilerDirectorIR` 负责 explicit 单次转换（Core `src/director-ir/migrate/index.ts:5`；`src/model-adapters/director-ir-bridge.ts:72`）。它们不 root 导出，M09 不调用，不建立双向 mutable synchronization。

Bare /2 lowering 会默认为 t2v 且 subjects/references/constraints 为空（Core bridge `:125`、`:127`），不能标称 lossless。M09 不直接调用这个 facade 编译入口，也不把最终 prompt 反解析为 IR。Renderer/UI 只保存选择与显示结果，不拥有 IR。

**未闭合 H04：** `generatePrompt` 仍经过 H3 mode/normalization/canonical；/1 shape 中立不等于上游规划已经 target-neutral。完整 six-mode/reference/long-duration 的公开中立路径尚无证明（Core `src/engine.ts:42`、`:69`；`src/planning/plan-normalizer.ts:623`；`src/core/runtime.ts:273`）。本轮不创建第二 Prompt Engine/新编译器。H04 仍是正式 M09 前置门。

## Facts 所有权与有限投影

| M08 canonical owner/source                                        | Core 现有投影                       | 必须保留 / 明确 GAP                                                                                                                  |
| ----------------------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Project public service/session                                    | `project.id/name`, `targetDuration` | project/session 用于范围隔离；root/db path 不进创作事实；aspect/resolution 独立 target controls                                      |
| Story Scene + ScriptService                                       | `creationText`, `chapter`           | 原有块顺序、软引用、contentVersion、canonical script text 留 host envelope；缺完整 typed Script/Scene field，不能用标题替代剧本      |
| Character + selected State + resolved profile                     | `characters`                        | stable characterId；stateId/revision/source/null 留 host；library slot 显式绑定真实角色                                              |
| resolved Expression/FACS                                          | `databaseContext.expressions`       | AU/phase/source/强度/时间单位；复用 M08 resolver，不建立新 FACS 事实库                                                               |
| Action sequence/timeline                                          | `databaseContext.actions`           | participant mapping、track/phase/order、ms→s 转换显式；不能从 label 猜时序/角色                                                      |
| DialogueCase timeline                                             | `databaseContext.dialogueCases`     | reference case 不覆盖 authored Script dialogue；turn order/response graph/nullable performance                                       |
| selected Idiom                                                    | `databaseContext.idioms`            | bounded matches/source/version；缺证据保持缺失                                                                                       |
| Asset public retrieval                                            | `materials` + subjectBindings       | project Asset ID/revision/health、实际可传输媒体与引用目的分开；不能把本地 path 当 attachment                                        |
| Location + SceneEnvironment + SpatialAnchor + full BlockingPreset | 无完整 typed Context 字段           | host envelope 保留 schema/sourceId/version/null/coordinate frame；summary/count 不等于 geometry/choreography；必需事实无法表达则阻断 |
| Relationship / Place / Route / ordered Waypoints                  | 无完整 typed Context 字段           | 保留引用/顺序/单位/坐标系/scale=null；禁止 silently flatten 后宣称完整保真                                                           |

Source evidence: Core `src/types.ts:149`；原审计 `docs/m09/prep/M09_PREP_READINESS_REPORT.md` 的 4.1 节；M08 public services 在该报告 §4 的逐字段真实 file:line 表。检索/聚合在 main，通过 public services；无 IPC 的服务不等于已存在 renderer 通道。Location 查询过滤应先于分页；原 IPC search 忽略 query，不能当作已完成。未映射字段保持 explicit GAP/partial 状态，不复制 M08 canonical DB、不脑补、不用 UI state 代替事实源。

## Variant identity 与兼容性

Formal M09 新 identity 必须使用 `hairuibo-prompt-variant-key/2`、Variant `/2`、Version `/2`：sourceScope + targetModelId + **独立 modelVersion** + generationMode + outputMode。Scope 包括 projectId/scopeType/customScopeType/sourceId；M09 限 project/scene/custom，Core shot/segment enum 不授权 M10 实体绑定。

公共调用：`buildPromptVariantIdentity(scope, targetModelId, generationMode, outputMode, modelVersion)`；`buildPromptVersion({result, sourceScope, versionNumber, variantKeyVersion: PROMPT_VARIANT_KEY_V2_VERSION})`。禁止省略 modelVersion 或省略 opt-in 后误用 legacy key/1。targetModel 字符串中含数字不是版本证据。modelVersion 来自明确选择或 native result 的 model definition provenance。同五维再次生成产生同 Variant 新 Version；任一维改变保留旧 Variant 并新建并列 Variant。

旧四参数 identity/default Version builder 的 `/1` 保持旧 key、不隐式迁移。Unknown legacy model version 不能补猜；以后迁移只能显式给出 verified provenance、保留原 key/source/schema/文本。旧 record 与新 record 各保留 identity namespace，readable 不等于可 rebuild。future unique-key proposal 是 `(project/scope, keyVersion, canonical variantKey)`，版本序号唯一性为 `(variantId, versionNumber)`；本轮只冻结规则，未建表。

`modelVersion`、model-definition schema version、`capabilityProfileVersion`、`compilerVersion`、`rendererVersion`、`validatorVersion` 分开演进。后四项变动不改变 Variant，可产生新 Version 或 stale assessment；immutable user edit 不因 stale 覆盖。Core rich provenance 记录 targetModelVersion 与独立 compiler/renderer/capability/platform+target validators（Core `src/prompt-variant/types.ts:124`、`:155`；`builder.ts:245`、`:265`）。stale 使用 model_version_changed/validator_changed 单独原因（`staleness.ts:49`、`:50`）。

Model registry 当前每 target ID 一个 definition。Caller 解析 exact definition.version，再做所选 modelVersion 的精确匹配；不解析 ID、不自动把默认 model 更新写回项目。Capability profile.modelVersion 与 definition.version 不一致，Core resolver/override 阻断；missing version 明确 unknown（Core `src/target-platform/resolver.ts:42`、`:45`；`compilation-service.ts:123`）。未知 capability 不等于 verified support；成功本地 compile 不等于厂商可执行。Planning Provider/PromptModelAdapter 与视频 target/ProviderRegistry 独立，凭据与 base URL 只留 host transport。

## Session/result/default 所有权

Future job 必须携带 origin projectId/sessionId/requestId 和 source fingerprint；current shared session 是唯一所有者，不另建 session owner。main 做 readOnly、source-ID ownership、schema/enum/payload size guard；IPC 不传 db path/credential。completion 必须核对 origin token；switch/close/reopen/cancel 后迟到结果不能写新项目或更新当前 UI，无法可靠取消的调用按 abandoned session 隔离。

Future storage 由 Project DB owner 持有；append-only Version 与 active/latest/selected 分开。手工 edit 单独 Version、文本保留；active 唯一性在事务中验证；stale assessment 与 saved text 分开。default 仅显式用户动作更新，switch model/profile 不自动生成/覆盖/default 写回。W1 冻结纯合同，W2 job/transport，W3 storage+IPC+functional UI，W4 串行 composition-root/shared schema 注册。H07 implementation 的 race/typed parity/readOnly/history/reopen 测试仍属 M09-04/11/12/13/14 gate。

## Release pin 与剩余门

正式消费必须同时 pin Core package/source commit、artifact SHA-256、schema IDs、adapter version、key version 和六个 sealed ZIP hashes；generated inventory 是完整性清单，不是签名。Core ESM 仅在 main 接入，Electron CJS 包装/实际知识路径及 native ABI 隔离仍是 M09-04 exit gate；不得写 Desktop dependencies/shared caches。

H01/H02/H03/H04/H09 为 unresolved **PRE-DEVELOPMENT GATE**。冻结 ownership 不修复 DELETE cascade、ledger 检测、shared remap、WAL snapshot 或 required validator 执行，也不制造中立规划证据。必须先通过实际 populated native service/公开语义路径验收，才能下发 formal M09 指令。H05/H06/H07/H08 保持 HIGH，按 frozen ownership 分配阶段 owner/acceptance，不降级。

M10 Shot/GenerationSegment/Portfolio business binding、provider submit/video execution、ComfyUI Runtime，以及产品 M14 商业视觉均不在本任务。不会建立 integration/m09 或正式 W1-W4 branches。
