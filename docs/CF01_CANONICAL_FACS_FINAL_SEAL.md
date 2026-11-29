# CF01 Canonical FACS Historical Audit

> 历史记录：以下为接管前的阻断审计，保留原成果。当前生产数据与封板状态以 [FACS_CANONICAL_DATA_TAKEOVER_SEAL.md](FACS_CANONICAL_DATA_TAKEOVER_SEAL.md) 为准。

日期：2026-10-01  
项目分支：`feature/facs-authoring-a`  
检查范围：只审计并建立数据/命名/验证契约；未修改 `6.fbx`，未创建 Shape Key、Corrective Shape 或 Morph Target，未进入 F02、GLB 或 Three.js 映射。

## 1. 现有 FACS 资产审计

### 控制项数量与分类

| 项目                                | 当前数量 | 解释                                                                                                                   |
| ----------------------------------- | -------: | ---------------------------------------------------------------------------------------------------------------------- |
| 已核实的生产 Canonical FACS AU      |        0 | `PRODUCTION_CANONICAL_FACS_PACKAGE` 仍为空；没有任何正式 AU 行可发布。                                                 |
| 知识浏览器中的 AU 条目              |       32 | `FACS_AUTHORING_A_FINAL_REPORT.md` 记录的知识包数量。知识包将这些内容标记为非官方，不能作为 Canonical AU 数据。        |
| Canonical 测试夹具                  |        3 | `AU901`–`AU903`，明确是 `TEST_ONLY` 占位符，不是 FACS AU。                                                             |
| AUX 控制族                          |        4 | 现有 Expression 结构分开的 gaze/eye look、blink、lips、jaw 字段；目前没有统一 AUX 控制目录。                           |
| 代码内置 CUSTOM 控制定义            |        0 | Extension 的 `CUSTOM` 项由用户数据动态创建，没有版本化的正式自定义控制清单。                                           |
| 内置表情预设                        |       20 | 6 个 evidence-backed、6 个 evidence-plus-inference、8 个 Hairuibo creative preset；这些是组合表情预设，不是 20 个 AU。 |
| Hairuibo creative expression preset |        8 | 项目自定义表情，不属于 FACS AU，也不计作 CUSTOM AU 控制。                                                              |

用户数据中的 Extension `CUSTOM` 项由每个 Extension Set 持有，不能从代码仓库给出全局运行时数量；本报告的 0 仅指代码内置、可版本化的 CUSTOM 控制定义。

### 当前模型与冲突

- Canonical 包当前字段为 `auNumber`、`name`、可选 `description`、`muscleGroup`、`facialRegion` 等；`laterality` 被限定为 `null`。它还没有稳定控制 ID、必填来源、逐侧控制记录或强度默认值。
- `FACSResolverService` 输出的 `canonicalId` 是数据库行 UUID；它不是未来 FACS 控制目录所需的稳定 AU/侧别 ID。为遵守“不提前做 AU→Morph 运行时映射”，本轮未改 Resolver。接入正式目录前必须消除这两个字段的语义混淆。
- 当前数据库服务接受小写 `left/right/bilateral/unilateral`；Expression 实例层还可使用 `unspecified`。旧 Morph Preflight 接受大写 `BOTH`，现已收敛为 `BILATERAL`。新 Canonical 控制目录固定使用 `CENTER/LEFT/RIGHT/BILATERAL`。
- 旧数据库服务的区域词表为 `upper/lower/midface/neck`。新 Canonical 控制契约统一使用 `BROW/EYE/NOSE/CHEEK/MOUTH/JAW/MULTI_REGION`；现存 legacy/custom 存储值未作迁移。
- AU 编号正式写法为 `AU<n>`，不补零。测试/旧 fixture 中同时能找到 `AU1` 与 `AU01` 风格；新的 Canonical 校验器拒绝补零形式。
- 数据库类型预留 `combinationRule` 等字段，但没有已核实 Canonical 行来提供组合规则；本轮不从表情预设或 Blender 形变反推 AU 组合规则。

### 来源核验

- 本机 `C:\Users\MECHREVO\Desktop\facs\Coan 013 chap13.pdf` 的 AU 表题注引用 1978 年资料，不能独立证明 2002 版完整清单。
- [Frontiers 2020 系统综述](https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2020.00920/full) 汇总为 9 个 upper-face、18 个 lower-face，并另列 miscellaneous AU/其他类别。
- [IntechOpen 数据库综述](https://www.intechopen.com/chapters/58386) 对 2002 修订版使用 33 个 facial-contraction AU 的计数。它与当前 32 条知识浏览项及其他公开计数并不一致。
- [WorldCat 的 FACS 2002 记录](https://search.worldcat.org/title/Facial-action-coding-system/oclc/58460796) 将完整手册与配套材料列为 2002 年版权出版物；用户确认本机没有可用于核验的授权手册或正式完整清单。

因此没有把任何二手 AU 表或 32 条知识浏览项提升为官方 Canonical 数据。未确认逐 AU 的侧别能力、区域、描述与组合规则。

## 2. Canonical 数据源位置

唯一机器可读登记位于：

`packages/database-entry-core/src/canonical-facs/production-dataset.ts`

该文件导出 `CF01_CANONICAL_FACS_CONTROL_DATASET`，并由现有 `PRODUCTION_CANONICAL_FACS_PACKAGE` 读取生产包。当前机器数据状态为 `BLOCKED_SOURCE_VERIFICATION`，`productionPackage=null`、`controls=[]`；生产初始化继续 fail-closed。没有新增第二份 AU 清单或数据库 Migration。

新增自动验证位于：

- `packages/database-entry-core/src/canonical-facs/canonical-facs-control-contract.ts`
- `packages/database-entry-core/src/canonical-facs/canonical-facs-control-validator.ts`
- `packages/database-entry-core/src/canonical-facs/canonical-facs-control-validation-helpers.ts`
- `packages/database-entry-core/src/canonical-facs/canonical-facs-validator.ts`

正式生产 AU 行现在必须有非空描述和逐条 `sourceId`/`reference`；控制目录校验还检查稳定 ID、唯一性、合法类型/侧别/区域、强度、来源、左右配对及明确的双侧项。空目录会被拒绝。

## 3. Canonical AU 与项目控制清单

当前没有通过来源核验的正式控制行，因此人工审核清单暂为空：

| canonicalId | 名称         | AU/基础控制 | side | region | 类型 | 强度范围/默认 | Shape Key 名称 | 状态             |
| ----------- | ------------ | ----------- | ---- | ------ | ---- | ------------- | -------------- | ---------------- |
| —           | 无已核实记录 | —           | —    | —      | —    | —             | —              | 阻断：缺正式来源 |

机器数据同时记录审计数量和 6.fbx 基线。测试夹具、知识浏览条目和表情预设都没有伪装成 Canonical AU 控制项。

## 4. 左右控制契约

- side 只允许 `CENTER`、`LEFT`、`RIGHT`、`BILATERAL`。
- Canonical AU 使用无补零基础编号，例如 `AU12`；侧别控制 ID 为 `AU12_C`、`AU12_L`、`AU12_R`、`AU12_B`。
- 若某 AU 声明支持独立侧别控制，必须存在 `LEFT`、`RIGHT`、`BILATERAL` 三条记录；若存在一侧而缺另一侧，验证失败。Bilateral 是明确记录，不能让后续工作猜测或将左右项静默混合。
- `supportsIndependentSides` 必须由 AU 来源逐项确认。当前正式记录为 0，因此左右规则可验证、逐 AU 能力清单仍未就绪。
- AUX/CUSTOM 使用各自 ID 前缀与同一侧别后缀，例如 `AUX_EYE_LOOK_L`、`AUX_JAW_OPEN_C`、`CUSTOM_SMILE_B`。

## 5. 强度契约

机器数据源与测试锁定以下项目控制值：

| 字段                            |                                 值 |
| ------------------------------- | ---------------------------------: |
| neutralIntensity                |                                0.0 |
| minIntensity                    |                                0.0 |
| maxIntensity                    |                                1.0 |
| defaultIntensity                |                                0.5 |
| supportsContinuousInterpolation | true（Canonical AU morph control） |

0.0 表示 neutral/Basis，不产生目标形变；0.5 是激活一个控制项时的项目默认值；1.0 是最大 morph 权重。UI 百分比仅为 0–1 的显示换算。该项目数值不等价于 FACS 手册的 A–E 观察者评分；本轮没有建立二者换算。

## 6. Shape Key 命名契约

- Neutral/Basis：`Basis`。
- FACS：Shape Key 名称等于稳定 `canonicalId`，例如 `AU12_L`、`AU12_R`、`AU12_B`。
- AUX：稳定项目 ID，例如 `AUX_JAW_OPEN_C`、`AUX_EYE_LOOK_L`、`AUX_BLINK_B`。
- CUSTOM：稳定项目 ID，例如 `CUSTOM_SMILE_B`。ID token 不从可改动的显示名称生成。
- Corrective：`CORR_<排序后的触发 canonicalId 列表>_<C|L|R|B>`；同一组触发项顺序不同仍产生同名。Corrective 仍须由后续明确任务制作，本轮没有创建形变。

`canonical-facs-control-contract.test.ts` 验证这些字符串规则；本轮没有生成任何真实 Shape Key。

## 7. Morph Target 命名契约

- 每个正式控制的 Morph Target 名称与其 `canonicalId` 完全一致；Shape Key 名称也使用同一 ID。名称反向查找时只需精确匹配目录中的唯一 `canonicalId`，不依赖 `displayName`。
- `Basis` 不导出成 Morph Target。
- Corrective 预留相同 `CORR_...` 命名。
- 当前只定义命名，不实现运行时 AU→Morph 映射、Three.js 接入或 GLB 导出。

## 8. 6.fbx 基线登记

机器数据源已登记：`6.fbx` / `SEALED` / `CF01 Production FACS Base Head`。状态依据用户给定的既有验收结果及 `CF01_HEAD_6FBX_FINAL_SEAL.md`；附件原 FBX 本轮不可从原路径直接读取，未再次计算 hash。没有覆盖或修改模型，也没有新增大型资产管理系统。

## 9. 测试、类型检查与 lint

- 新控制契约测试：8/8 通过。
- Canonical 基础/原生数据库回归：35/35 通过（infra 34 + native smoke 1）。
- FACS Preflight：60/60 通过；验证 `BILATERAL` 可用、旧 `BOTH` 被拒绝。
- Desktop Canonical IPC 回归：2/2 通过；Desktop typecheck 通过。
- database-entry-core typecheck 通过；FACS Preflight typecheck 通过。
- 所有本轮改动文件的定向 ESLint 检查通过；FACS Preflight package lint 通过。
- `database-entry-core` 整包 lint 仍报告 127 个错误与 486 个 warning，主要在本轮未修改的其他既有源/测试文件；改动文件的定向 lint 为 0 错误。
- `database-entry-core` 整包测试运行中 15 个文件、1092 个测试通过；默认、单 worker、thread pool 和 fork pool 四种运行方式都另报同一个 `onTaskUpdate` worker timeout，导致命令返回失败。相关 Canonical 测试单独重跑后通过。该 worker 问题不来自断言失败，仍作为本轮验证限制记录。
- Prettier 对本轮改动文件检查通过。
- 本轮未增加依赖。

## 10. 6.fbx 与正式制作准备状态

| 状态项              | 结果      | 说明                                                |
| ------------------- | --------- | --------------------------------------------------- |
| 6.fbx 基础头来源    | READY     | 按既有几何封板报告登记。                            |
| Canonical FACS 数据 | BLOCKED   | 没有可核验的完整授权 2002 AU 来源；正式 AU 行为 0。 |
| 左右逐 AU 能力表    | BLOCKED   | 通用规则和验证器已定，缺逐 AU 来源事实。            |
| 强度契约            | READY     | 0–1、neutral 0、默认 0.5、连续插值规则已固定。      |
| Shape Key 命名      | READY     | 规则确定且测试通过；未制作 Shape Key。              |
| Morph Target 命名   | READY     | 与稳定 canonicalId 一致；没有运行时映射。           |
| 正式 Shape Key 工作 | NOT READY | 依赖核验后的 Canonical AU 数据与左右能力表。        |

剩余阻断项：提供可核验的授权 FACS 2002 完整 AU 清单/手册及逐 AU 侧别、区域、描述和来源；随后还需把数据库 UUID 形式的既有 `canonicalId` 与新的稳定控制 ID 语义明确分开。未完成前，生产 Canonical 包继续为空。验证方面，`database-entry-core` 全套测试仍因 Vitest `onTaskUpdate` worker timeout 以失败状态退出（1092 个断言通过）；整包 lint 仍有 127 个错误和 486 个 warning，集中在本轮未修改的既有文件。改动文件与目标子包的定向检查通过，但完整包级验证仍受这两项限制。

CF01_CANONICAL_FACS_SEAL_COMPLETE=NO
BASE_HEAD_SOURCE_READY=YES
CANONICAL_FACS_READY=NO
CANONICAL_DATASET_VERIFIED=NO
LEFT_RIGHT_CONTRACT_READY=NO
INTENSITY_CONTRACT_READY=YES
SHAPE_KEY_NAMING_READY=YES
MORPH_TARGET_NAMING_READY=YES
FORMAL_SHAPE_KEY_WORK_READY=NO
