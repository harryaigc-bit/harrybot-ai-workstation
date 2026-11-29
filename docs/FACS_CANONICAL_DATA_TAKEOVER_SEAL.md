# FACS Canonical Data Takeover and Seal

日期：2026-10-07（Asia/Shanghai）

分支：`codex/facs-canonical-data-seal`。起点：`c1b9302baa4ed22570cc48cc97260033104a1a2c`。
最终提交以包含本报告的 Git commit 为准；该提交是 CF02 的新基线。本任务不包含 CF02 Runtime、M14 UI 或主线合并。

## 接管审计与归属

接管前 14 个未提交文件全部属于原 Canonical 任务：生产清单、官方数据校验器及测试、控制契约及校验辅助、infra 测试、包导出、两份历史审计报告，以及 preflight 的 BOTH→BILATERAL 契约与测试。没有丢弃、reset 或重建原清单；无无关未提交文件纳入。

原清单已登记 31 AU，但 `productionPackage=null`，默认初始化无法生成正式数据。现从原 `FACS_2002_ACTION_UNITS` 派生现有 seed 格式，使用原 `initializeGlobalDatabase → seedCanonicalFacsPackage → FACSStandardService` 路径。不新增第二套 AU 定义，不增加 migration，不修改用户实际数据库。

## 数据与兼容规则

- 唯一正式定义：`packages/database-entry-core/src/canonical-facs/production-dataset.ts`。
- `production-package.ts` 仅转换既有记录，31 AU、名称、摘要、来源页、侧别及形变命名均来自原清单。
- 数据库 `id` 保持 UUID，AU 稳定代码保存在 `auNumber` 和 `sourceMetadata.unitSource.canonicalId`；原 Resolver 的 UUID `canonicalId` 语义不改。
- 定义级 `laterality=null`；`unitSource.sideSupport` 保留逐 AU 能力。AU46 仅左右单侧；AU43/45 支持双侧。不会将能力误存为单个实例侧别。
- 既有数据库区域维持 upper/lower/midface/neck；精细区域完整保存在 `unitSource.facialRegion`。
- 84 个 AU 形变命名加 2 个共享闭眼物理形变与封板 GLB 一致。AU43/45/46 行保留共享目标及行为语义，未实现任何运行时驱动。
- 官方 A–E 观察评分与项目 0–1 连续 morph 权重分开。AD、组合、AUX、CUSTOM、知识浏览条目不进入 31 AU seed。
- 同版本 seed 对语义字段和来源/绑定元数据进行完整性检查；发现漂移返回可诊断失败。JSON 对象属性顺序不影响验证。
- 首次安装、重复安装、旧 schema 升级、旧无版本 Canonical 行补全、版本升级均测试；保留 UUID 和 Expression 引用。自定义代码冲突时事务不写入、不覆盖。

独立审查修复：原控制目录校验器误要求 AU46_B；现从同一官方清单读取 UNILATERAL_ONLY，接受 LEFT/RIGHT 并拒绝 BILATERAL/CENTER。新增先失败后通过的回归测试。

## 验证证据

- 两份归档 PDF SHA256 与原清单一致，保留原逐页来源审计，不重新设计 AU 定义。
- Canonical focused：64/64 通过，包含生产 native SQLite 关闭重开、正式 GLB 与 FINAL_VALIDATION 的 31 AU 名称/ID/目标比对；资产测试未跳过。
- database-entry-core 全套：18 文件、1110/1110 通过；此后新增两项旧行升级/JSON 顺序测试以及 Expression 绑定断言，最终 focused 64/64 通过。
- database 全套：512 通过、12 原有 native integration 项跳过。新增生产 native smoke 与桌面 IPC 均实际执行通过，不以跳过替代 Canonical 验证。
- facs-preflight：60/60；桌面真实 Canonical IPC：2/2。
- database、database-entry-core、facs-preflight、desktop 四包 typecheck；改动 TypeScript 文件定向 ESLint；仓库格式检查均作为提交前门槛。
- 首次并行整包测试发生 Vitest `onTaskUpdate` 超时及斜杠形式的临时路径断言失败。改用 Windows 标准 TEMP/TMP 路径及单 worker 后整包通过；未修改无关测试或 runner。

复验命令（仓库根目录 PowerShell）：

```powershell
$env:TEMP = 'D:\hairuibo-worktrees\hairuibo-3d\.tmp\canonical-seal'
$env:TMP = $env:TEMP
$env:CF01_PRODUCTION_GLB = 'D:/hairuibo-3d-assets/facs-head/production/CF01_FACS_ART_HEAD_Production.glb'
pnpm --filter @hairuibo/database-entry-core exec vitest run --maxWorkers=1 --minWorkers=1
pnpm --filter @hairuibo/database test
pnpm --filter @hairuibo/facs-preflight test
pnpm --filter @hairuibo/desktop exec vitest run src/main/ipc/database-entry-facs-canonical.test.ts
pnpm --filter @hairuibo/desktop --filter @hairuibo/database-entry-core --filter @hairuibo/facs-preflight --filter @hairuibo/database typecheck
pnpm run format:check
```

`CF01_PRODUCTION_GLB` 仅是外部只读验收测试输入，不是应用运行路径。临时日志留在忽略目录 `.tmp/canonical-seal`，不进入提交；无桌面开发产物。

## 正式资产保护

接管前后 SHA256 一致：

- Production GLB：`0d5f6e667df482b7fef6697a91a452c354d5e972dbd27ba81debb6551b26cf03`
- Blend：`88525a053539c4ad26868f0f8d076f9f4dab9d947f61f5c33d39aa5a20550623`

没有修改、导出、压缩、移动或清理 production 资产。资产历史清理报告与用户描述的差异不在本 Canonical 任务内处理。

## 封板门槛

```text
CANONICAL_AU_COUNT=31
CANONICAL_DATA_SOURCE_READY=YES
CANONICAL_SEED_READY=YES
CANONICAL_SEED_IDEMPOTENT=YES
CANONICAL_DB_READ_PASS=YES
CANONICAL_VALIDATION_PASS=YES
RELATED_TESTS_PASS=YES
CF01_CANONICAL_COMPATIBILITY_PASS=YES
```

Git 提交完成和工作区清洁状态在最终交付时检查。CF02 必须从最终交付的 SHA 建立自己的独立分支，本任务不继续接入。

## 提交文件清单

- `apps/desktop/src/main/ipc/database-entry-facs-canonical.test.ts`
- `docs/CF01_CANONICAL_FACS_DATASET_VERIFICATION.md`
- `docs/CF01_CANONICAL_FACS_FINAL_SEAL.md`
- `docs/FACS_CANONICAL_DATA_TAKEOVER_SEAL.md`
- `packages/database-entry-core/src/__tests__/canonical-facs-infra.test.ts`
- `packages/database-entry-core/src/__tests__/canonical-facs-native-smoke.test.ts`
- `packages/database-entry-core/src/__tests__/canonical-facs-production.test.ts`
- `packages/database-entry-core/src/canonical-facs/canonical-facs-control-contract.test.ts`
- `packages/database-entry-core/src/canonical-facs/canonical-facs-control-contract.ts`
- `packages/database-entry-core/src/canonical-facs/canonical-facs-control-validation-helpers.ts`
- `packages/database-entry-core/src/canonical-facs/canonical-facs-control-validator.ts`
- `packages/database-entry-core/src/canonical-facs/canonical-facs-types.ts`
- `packages/database-entry-core/src/canonical-facs/canonical-facs-validator.ts`
- `packages/database-entry-core/src/canonical-facs/cf01-asset-compatibility.test.ts`
- `packages/database-entry-core/src/canonical-facs/official-dataset-validator.test.ts`
- `packages/database-entry-core/src/canonical-facs/official-dataset-validator.ts`
- `packages/database-entry-core/src/canonical-facs/production-dataset.ts`
- `packages/database-entry-core/src/canonical-facs/production-package.ts`
- `packages/database-entry-core/src/index.ts`
- `packages/facs-preflight/src/run-preflight.test.ts`
- `packages/facs-preflight/src/types.ts`
