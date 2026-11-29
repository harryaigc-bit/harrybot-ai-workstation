# WorldMap V2 Phase 2A — Completion Report

日期：2026-10-21（Asia/Taipei）；执行：Codex；验收负责人：ChatGPT。

**Phase 2A 实现及限定验证完成，等待验收。未开始 Phase 2B。**

## 1. Git 与交付基线

- 工作树：`D:/hairuibo-worktrees/hairuibo-worldmap-v2-phase2a`
- 分支：`codex/worldmap-v2-phase2a`
- 实现提交：`b3ddc378e764195937158ce354be2473a9e94916`
- 基线：sealed `main @ 7c661e5955fe4b13396ba2565bc9ba6f601c453b`。
- `CR08-FINAL-SEALED` 解引用仍为上述 main 提交；M14 仍为 `e5e3e4dccd6521bf3a9e690c44864fea17d8410d`。
- Phase 1 分支仍为 `7c661e5`，其未提交报告保留原位，SHA-256 仍为 `AE442D1FF6D724D4CB5AE5890F82E72FB30BD3C9295EC1B58DF9105A7379A375`。
- 本报告在实现提交之后生成，另作文档提交；上述 hash 精确标识已验证的生产源码和测试，不用报告自身提交 hash 构造自引用。

本次只新建 Phase 2A 分支/工作树。未 merge、push、release、rebase、重写封板历史；未修改 main、M14、其他既有工作树、FACS 或 Director Core。main/M14 工作树状态复查为空，Phase 1 仍只有原来的未跟踪报告。对比开始时保存的全部 heads/tags，除本 Phase 2A 分支提交前进外无其他引用变化。未打开或迁移真实项目数据库。

## 2. 状态标记

| 标记                          | 状态 | 证据范围                                                                     |
| ----------------------------- | ---- | ---------------------------------------------------------------------------- |
| WMV2_PHASE2A_CONTRACTS        | PASS | 2.0.0 契约、入口验证、UUID 身份、错误结果；类型检查及非法输入测试            |
| WMV2_PHASE2A_TERRAIN_DOCUMENT | PASS | 有界 blank constructor、私有 Float32 高程和有效性 mask；28 项文档/采样测试   |
| WMV2_PHASE2A_SAMPLE_OWNERSHIP | PASS | floor ownership、负索引、正外边界、四块角点和相邻块测试                      |
| WMV2_PHASE2A_HEIGHT_SAMPLING  | PASS | 固定 SW–NE 三角插值、边界/NoData/有效零/大原点小间距测试                     |
| WMV2_PHASE2A_NUMERIC_EDITING  | PASS | set/offset 实际修改样本，22 项命令/patch 测试覆盖原子失败和精确逆操作        |
| WMV2_PHASE2A_UNDO_REDO        | PASS | 11 项内存会话测试，精确恢复、redo 分支失效、revision/epoch/项目隔离          |
| WMV2_PHASE2A_V1_COMPATIBILITY | PASS | 7 项只读 metadata 诊断测试及 V1 回归；不代表实际资产字节已重建或迁移已完成   |
| WMV2_PHASE2A_TESTS            | PASS | 324 项测试通过；其中新增 Phase 2A 68 项；所有最终命令 exit 0                 |
| WMV2_PHASE2A_FINAL_STATUS     | PASS | 限本阶段代码/测试/typecheck/lint/build 与提交；最终产品验收仍由 ChatGPT 决定 |

## 3. 修改文件与接口

路径相对本工作树。

| 文件                                                                                          | 实现内容                                                                                                                                                    |
| --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/shared-types/src/world-map-v2.ts`                                                   | `WORLD_MAP_V2_SCHEMA`、limits、identity、coordinates/bounds、blank input、descriptor、reader、command/patch/dirty、receipt/session token、显式结果/错误类型 |
| `packages/shared-types/src/index.ts`                                                          | 仅新增 V2 契约导出                                                                                                                                          |
| `packages/world-map-core/src/v2/terrain-validation.ts`                                        | `validateBlankTerrain(unknown)`，身份/坐标/尺寸/容量/NoData 验证和复制                                                                                      |
| `packages/world-map-core/src/v2/terrain-ownership.ts`                                         | `sampleOwner`、dirty bounds 和 owner/render tile 集合、合并函数                                                                                             |
| `packages/world-map-core/src/v2/terrain-document.ts`                                          | `TerrainDocument`、`createBlankTerrain`、私有样本存储、原子 `applyPatch`                                                                                    |
| `packages/world-map-core/src/v2/terrain-sampling.ts`                                          | `sampleHeight(reader, east, north)`，唯一公共三角采样规则                                                                                                   |
| `packages/world-map-core/src/v2/terrain-commands.ts`                                          | `planTerrainCommand`、`applyTerrainCommand`，set/offset、精确 patch                                                                                         |
| `packages/world-map-core/src/v2/v1-compatibility.ts`                                          | `assessV1Terrain`，消费 sealed V1 类型、只读兼容诊断                                                                                                        |
| `packages/world-map-core/src/index.ts`                                                        | 仅新增 V2 公共接口导出                                                                                                                                      |
| `apps/desktop/src/renderer/world-map-v2/document-session.ts`                                  | `WorldMapDocumentSession.create/apply/undo/redo/state/dispose`，只读 terrain view、无数据库/IPC/UI                                                          |
| `packages/world-map-core/src/v2/{terrain-document,terrain-commands,v1-compatibility}.test.ts` | 57 项核心/兼容测试                                                                                                                                          |
| `packages/world-map-core/src/v2/fixtures.test-support.ts`                                     | 类型化纯内存测试数据与 result unwrap                                                                                                                        |
| `apps/desktop/src/renderer/world-map-v2/document-session.test.ts`                             | 11 项会话测试                                                                                                                                               |
| `apps/desktop/package.json`、`apps/desktop/tsconfig.json`、`pnpm-lock.yaml`                   | desktop 新增已有 workspace 包 world-map-core 依赖及 TS reference；无第三方版本变化                                                                          |
| `docs/world-map-v2/PHASE2A_DECISIONS.md`                                                      | 实施前接口决定、批次计划、执行记录                                                                                                                          |

核心公共入口：

```typescript
createBlankTerrain(input: unknown): TerrainV2Result<TerrainDocument>
validateBlankTerrain(input: unknown): TerrainV2Result<BlankTerrainInput>
sampleHeight(document: TerrainReader, east: number, north: number): TerrainHeightResult
planTerrainCommand(document: TerrainReader, input: unknown): TerrainV2Result<TerrainPatch>
applyTerrainCommand(document: TerrainDocument, input: unknown, expectedRevision: number): TerrainV2Result<TerrainEditReceipt>
```

`TerrainDocument.describe()` 返回独立 metadata；`readSample(x,y)` 返回值；`applyPatch(input,expectedRevision,direction)` 是唯一正式 mutation boundary。样本数组为 ECMAScript 私有字段，未公开 editable array。Session 自行创建并持有 document，向消费者只暴露冻结的 `TerrainReader` 方法包装。未来 2D、3D、对象或导出消费者调用同一 reader，不各持一份可写高程。

契约 `2.0.0` 是本阶段内存数据/命令版本，不是已经实现的包格式或数据库版本。只有一个初始矩形 regionId、一个有限格网；未预建楼层、道路、生成任务等未来 schema。

## 4. 地形布局、边界和容量

- cells 使用半开整数范围 `[minX,maxX) × [minY,maxY)`；实际可读样本包含两条正向外边界，即 `[minX,maxX] × [minY,maxY]`。
- 每 owner block 为 256×256 Float32 样本和同尺寸 Uint8 validity mask；owner 为 `(floor(x/256),floor(y/256))`。负索引不用截断。
- tile key 为 `tx,ty`，局部 offset 为 `(y-ty*256)*256 + (x-tx*256)`。
- 例如 `(256,256)` 只由 `1,1` block 的 offset 0 持有；有限 256×256 cells 地图明确包含 `0,0 / 1,0 / 0,1 / 1,1` owner blocks。额外边界 blocks 不代表可见 cell 扩展。
- block 末端 padding 不可通过 `readSample` 或命令越过文档 sample bounds 访问。未来 257×257 渲染网格只能由 reader 派生，本阶段未构建 renderer grid。
- 有效 0 与 NoData 分离。NoData patch 的无效值规范为正零；有效值允许负零，undo/redo 用 Object.is 保留精确值。

预分配验证上限：覆盖样本 ≤1,048,576、owner blocks ≤64（高程+mask 最多 20 MiB，不含对象开销）、单命令 ≤16,384 个唯一样本、NoData 初始化列表 ≤16,384；session 保留 patch entries 及 baseline tracking 各限 65,536。历史超预算拒绝新编辑，不静默丢 undo。索引绝对值 ≤1,000,000；origin/世界边界绝对值 ≤1e9 米；spacing 在 `[0.0001,1e6]` 米。所有这些是安全预算，未做性能承诺。

## 5. 坐标与插值

地图 East/North/Up、米制。水平坐标由 Float64 JS number 计算：`east = originEast + x*spacingEast`，north 同理；高程写入时一次 `Math.fround`。检查跨度、原点、相邻点可分辨性后才分配。

cell 内 `(u,v)` 使用 **SW–NE 对角线**：

- `v <= u`：SW/SE/NE，权重 `1-u, u-v, v`。
- `v > u`：SW/NE/NW，权重 `1-v, u, v-u`。

在 display `(east,up,-north)` 中，它与 V1 southward rows 的 b–c 网格对角线一致。测试用非平面四角验证结果不同于 bilinear。只有世界坐标精确等于某个重建 lattice 坐标时才吸附整数，不用宽松 epsilon 把外部点吸入地图。正边界使用最后一行/列 cell 的权重，NoData 只在非零权重顶点传播，精确有效边/角点不被无关洞污染。

结果为 `VALID(elevation)`、`OUTSIDE`、`NO_DATA` 或 `INVALID_COORDINATE`，没有自动填零。未实施世界图层/对象、2D 独立采样或 Three.js 消费者。

## 6. 数值命令、patch 和 dirty

`SET_ELEVATION` 设置明确 lattice vertices，可显式填补 NoData；`OFFSET_ELEVATION` 加正或负高程，遇 NoData 拒绝整条命令。目标列表必须非空、唯一且在 sample bounds 内；版本、scope、类型、finite Float32 范围均验证。非法数组/对象 kind 不允许字符串强制转换。

先计划所有 before/after，再验证当前值和 expectedRevision，最后写入；任何失败不留下有效前缀的修改。patch 保存精确 Float32 值和 validity，不使用 JSON 序列化或逆算法恢复。issued patch/identity/changes/before/after 深冻结；外部 patch 输入会复制并重新验证。

receipt 区分：实际改变样本的 ownerTileIds、样本包围盒，以及相邻 cells 加一层导数 halo 后的 renderTileIds/cellBounds。Halo 被夹在有效 cell bounds 内；相机和 dirty 处理都不分配地形。跨块角点一次写入但可使四个渲染 tile 失效。

## 7. Session、revision 与 undo/redo

- 每 session 构造自己的 authoritative draft；无共享 registry、DB、立即 autosave 或 V1 undo 服务调用。
- token 包含 schemaVersion、project/map/document ID、sessionId、自动生成的 UUID sessionEpoch、expectedRevision。即使调用者重用 sessionId，重新打开的 epoch 不同，旧 token 不能写入。
- 真正改变内容的 apply/undo/redo 单调增加 draftRevision。no-op 不创建历史或增长 revision；空 undo/redo 返回 null。
- undo/redo 用同一 patch backward/forward，恢复真实 before/after；新内容编辑清除 redo，失败命令不改变栈。
- dirty 比较本 session 初始内容而非比较 revision；undo 或数值编辑回初始状态会清除 dirty。该初始状态不是持久化保存点，本阶段没有 save/markSaved。
- invalidation 累积记录已经影响过的 bounds/tile 集合，与 content dirty 独立；返回状态是副本。未来 renderer 消费/清空协议留待 2B。
- dispose 关闭操作并清空 history/baseline bookkeeping；无自动持久化。已持有 reader 的调用者仍可读取原内存快照，地形内存随 reader/session 引用释放后由 GC 回收。本阶段不宣称强制回收外部引用。

## 8. V1 兼容结果与限制

纯 `assessV1Terrain` 使用既有 `TerrainVersionHistoricalView`、`SamplingRecipe`、`MapScale`、`TerrainEditOperation` 的窄类型，复用 map scale/elevation mapping/placement validators。返回历史对象为独立副本；不选用当前 AssetVersion，不写源记录，不重放 B08。

明确诊断：项目不符、未校准比例、模糊高程单位、缺历史配方、缺/无效历史 placement、不能可靠重建的来源、B08 样本应用未证明，以及需要真正源字节验证。交叉核对 recipe → historical source → TerrainVersion pin 的 asset/version/hash/size，检查支持的 PNG 配方、grid/高程契约与 readiness。

`METADATA_COMPATIBLE` 只说明已授权类型化 metadata 的诊断无阻断项，**不代表字节 SHA-256、recipeId/placement hash 或 PNG 解码已验证**，始终返回 `reconstructionVerified:false` 与 `SOURCE_VERIFICATION_REQUIRED`。调用方仍须走现有已授权精确版本 reader 与后续 decoder。本接口不接受原始数据库连接/文件路径，也不是不可信 JSON 的通用 V1 解析器；sourceProjectId 由已有授权项目读取边界提供。

测试验证原始 input 不变、返回副本修改不污染来源、缺 recipe/错误版本不猜测、B08 不重放；选取既有 V1 地形契约/归一化/会话/placement/preview binding 测试回归。未触碰实际 V1 数据库，未声称已完成数据迁移。

## 9. 实际验证命令、计数与退出码

环境：Windows PowerShell、Node `v24.19.0`、pnpm `12.3.4`、Vitest `3.2.7`。依赖只安装到此工作树，使用 `--ignore-scripts`；未运行 native SQLite 测试，也未切换 Node/Electron ABI。pnpm 的 supply-chain 校验重试耗时后，直接使用安装好的同版本 CLI 运行门禁，未禁用任何代码检查。

下表 `ROOT` 为本工作树，CLI 路径相对执行目录；完整输出在 `ROOT/.tmp/phase2a/`。三个测试集互不重复，总计 **16 个文件、324 项测试**，其中 V2 四个测试文件 **68 项**。

| cwd / 实际命令                                                                                                                                                                                                                                                                                                               | 最终结果                                                                 | exit | 日志                                  |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ---- | ------------------------------------- |
| `packages/world-map-core`: `node ../../node_modules/vitest/vitest.mjs run src/v2 src/b07-terrain-schema.test.ts src/b07-terrain-normalizer.test.ts src/b13-map-edit-session.test.ts src/pre-m14-integration.test.ts`                                                                                                         | 7 files / 181 tests PASS                                                 | 0    | `core-tests-verified.log`             |
| `apps/desktop`: `node ../../node_modules/vitest/vitest.mjs run src/renderer/world-map-v2 src/renderer/world-map-3d/terrain-geometry.test.ts src/renderer/world-map-3d/production-recipe.test.ts src/renderer/world-map-3d/terrain-placement-display-adapter.test.ts src/renderer/world-map-3d/terrain-binding.test.ts`       | 5 files / 85 tests PASS                                                  | 0    | `session-tests-verified.log`          |
| `packages/shared-types`: `pnpm test`                                                                                                                                                                                                                                                                                         | 4 files / 58 tests PASS                                                  | 0    | `shared-tests.log`                    |
| `ROOT`: `node node_modules/typescript/bin/tsc --noEmit -p packages/shared-types`                                                                                                                                                                                                                                             | PASS                                                                     | 0    | `shared-typecheck.log`                |
| `packages/world-map-core`: `node ../../node_modules/typescript/bin/tsc --noEmit`                                                                                                                                                                                                                                             | PASS                                                                     | 0    | `core-typecheck.log`                  |
| `apps/desktop`: `node ../../node_modules/typescript/bin/tsc --noEmit`                                                                                                                                                                                                                                                        | PASS                                                                     | 0    | `desktop-typecheck-verified.log`      |
| `ROOT`: `node node_modules/eslint/bin/eslint.js packages/shared-types/src/ packages/world-map-core/src/ apps/desktop/src/`                                                                                                                                                                                                   | PASS，0 errors/warnings                                                  | 0    | `lint-reviewed.log`                   |
| `ROOT`: `node node_modules/typescript/bin/tsc -b packages/shared-types packages/error-codes packages/logger packages/world-map-core`                                                                                                                                                                                         | 核心及类型依赖 build PASS                                                | 0    | `core-build-final.log`                |
| `ROOT`: `node node_modules/typescript/bin/tsc -b apps/desktop`                                                                                                                                                                                                                                                               | 最新源码 TS project build PASS（包含所需 project references）            | 0    | `ts-build-verified.log`               |
| `apps/desktop`: `node node_modules/vite/bin/vite.js build --config vite.config.main.ts`                                                                                                                                                                                                                                      | PASS                                                                     | 0    | `desktop-main-build-verified.log`     |
| `apps/desktop`: `node node_modules/vite/bin/vite.js build --config vite.config.preload.ts`                                                                                                                                                                                                                                   | PASS                                                                     | 0    | `desktop-preload-build-verified.log`  |
| `apps/desktop`: `node node_modules/vite/bin/vite.js build --config vite.config.overlay-preload.ts`                                                                                                                                                                                                                           | PASS                                                                     | 0    | `desktop-overlay-build-verified.log`  |
| `apps/desktop`: `node node_modules/vite/bin/vite.js build --config vite.config.renderer.ts`                                                                                                                                                                                                                                  | PASS，现有 >500kB chunk 提示                                             | 0    | `desktop-renderer-build-verified.log` |
| `ROOT`: `node node_modules/prettier/bin/prettier.cjs --check packages/shared-types/src/world-map-v2.ts packages/shared-types/src/index.ts packages/world-map-core/src/v2 packages/world-map-core/src/index.ts apps/desktop/src/renderer/world-map-v2 apps/desktop/package.json apps/desktop/tsconfig.json docs/world-map-v2` | PASS                                                                     | 0    | `format-check.log`                    |
| `ROOT`: `git diff --cached --check`；`git commit -m 'feat(worldmap): add V2 authoritative terrain core'`                                                                                                                                                                                                                     | 提交成功；未绕过 pre-commit 的 `pnpm run format:check`，全仓格式检查通过 | 0    | `commit.log`                          |

早期失败已披露且解决：

1. offline install 缺 tarball/metadata，exit 1；随后 frozen online install 完成。新增 workspace link 的锁定安装也完成，无第三方依赖升级。
2. 首轮 desktop session suite 因缺 world-map-core 直接依赖无法加载，exit 1；修复 package/lock/reference 后通过。既有 74 项 preview 测试在该轮已通过，但当时未把新 session 算为通过。
3. TypeScript 字面量推断 widening，exit 2；加显式 `TerrainCoordinates` 后通过。
4. lint 对 typed literal runtime guards/structuredClone 全局报错，exit 1；保留 runtime 验证、调整 unknown comparison/globalThis，无关规则未禁用。
5. 首次直接执行 Vite 使用错误的 root CLI 路径，四条 exit 1；改用 desktop 自身 node_modules/vite 后四项通过。
6. 独立代码审查发现 coercible kind 和无效样本负零 patch 两项 P2；新增回归、修复并复查确认解决。最后核心测试从 179 增至 181。

未运行整个 monorepo 测试套件、Electron 自动化或同步性能基准。TS build 的依赖项目构建是完成 desktop 静态门禁所需，不涉及 native ABI。

## 10. 风险与刻意延后

本阶段没有已知未修复的测试/类型/lint/build 失败。仍有明确产品/工程边界：

- 原始输入坐标与高程需满足限额；这是固定分辨率单矩形有限世界，不是无限地图。
- Float32 写入会按规范舍入；精确 undo 指恢复存储值及 validity，不承诺保留任意 Float64 输入原文。
- Dirty halo 是面向未来导数/mesh 更新的保守失效范围，尚未接 renderer；未验证 100ms 同步指标。
- compatibility 只诊断已授权 metadata，字节与内容 hash 必须由后续受控读取流程验证；模型转高度场、旧 B08 回放等未实现。
- history 仅本 session 内存撤销，容量满时拒绝新编辑；没有自动保存、崩溃恢复、持久化 MapRevision 或 save point API。
- 没有强制单例禁止同一地图开两个内存 session；不同 session 的 epoch 拒绝混用，持久化并发/CAS 属于后续保存阶段。
- 原始场景/UI 仍走 V1，本阶段模块未挂到正式页面；desktop build 成功不等于 V2 视觉验收完成。

以下全部 **NOT_IMPLEMENTED**：TopoExport 最终 UI、等高线/hillshade、3D tiled renderer/GPU 更新、相机手势、brush/smoothing/slope UI、数据库迁移、IPC 保存、完整历史恢复、扩展、道路水系建筑、模型导出、自然语言生成、全局地图库。

## 11. 停止与验收

代码已在独立分支提交，报告供 ChatGPT 进行 Phase 2A 验收。临时文件和构建产物位于本 D 盘工作树，未在 Windows Desktop 写入开发临时文件；未改变 protected worktrees 或既有报告。

**到此停止。等待 ChatGPT Phase 2A 验收及后续 Phase 2B 指令，不自动开始下一阶段。**
