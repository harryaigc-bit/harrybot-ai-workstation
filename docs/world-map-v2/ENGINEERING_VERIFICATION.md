# 世界观地图 V2 工程与验收汇总

本文汇总连续工程、工程补缺、统一分页世界、升格恢复与资产安全四轮报告。原始结论对应各轮列明的源码提交与隔离测试环境。本次归档只整理文档，表中的数字是历史实测结果。可从归档前的仓库树查阅四份原报告及它们的详细变更清单。[归档前的仓库快照](https://github.com/harryaigc-bit/hairuibot-ai-workstation/tree/b53d169edcf981ef7863fb0d5ee1c317ca46bef5)

## 验收沿革

| 阶段               | 当时验收的源码提交                         | 独立通过测试 | 阶段结论                                                                                                                      |
| ------------------ | ------------------------------------------ | -----------: | ----------------------------------------------------------------------------------------------------------------------------- |
| 连续工程           | `74e373d494603a2f8bc2c6625efe09399e68bd07` |        1,138 | 隔离工作台通过 2D/3D 共用编辑、持久化、版本恢复、导入导出和离线场景规划验证。异步地形分页、直接绘制和大地图性能仍有后续门槛。 |
| 工程补缺           | `07ac4addc28e3d537b6add4a9ebff39b6302cbdb` |        1,211 | 真实鼠标操作覆盖路径、建筑轮廓、地形、河湖、房间、家具和导出区域。磁盘分页通过地形验证，当时仍限于地形。                      |
| 统一分页世界       | `c2d0fa078915f451569652ee32f7b13f3a65bcf4` |        1,313 | 地形、场景、资产、历史进入同一分页会话。视口流式加载、结构撤销和完整显式保存通过，发布分页初始状态前的恢复属于当时的限制。    |
| 升格恢复与资产安全 | `6cdd435ae82be5e6523723d005c34af6758c657b` |        1,369 | 在分页写入前建立完整源检查点，验证了异常退出恢复、幂等接管和分块资产完整性。性能及正式工作台接入仍是独立验收项。              |

各轮覆盖范围相互重叠，测试数量按轮记录。最后一轮共 **111 个测试文件，1,369 项通过，0 失败，0 跳过**。连续工程阶段的详细验收仍可查看原有记录。[持久化](PHASE2C_GATE_REPORT.md) · [地形与扩展](PHASE3_GATE_REPORT.md) · [场景与精度](PHASE4_GATE_REPORT.md) · [移植与导出](PHASE5_GATE_REPORT.md) · [离线场景规划](PHASE6_GATE_REPORT.md)

## 地图编辑与保存

- 2D 和 3D 共用同一地形与场景修订。视口移动按覆盖范围加载，跨地块取样、等高线、NoData 和法线在边界保持一致。数据尚在加载时明确显示等待状态。
- 道路、水体、建筑轮廓、楼层、房间、家具和导出区域支持直接编辑。道路整地、水体挖蚀和结构变更可按事务撤销。分页扩展与缩减的撤销会恢复场景层级和所用资产。
- 显式保存通过 Main 的 RevisionStore 写入整张地图、场景与原始资产版本。临时草稿单独保存。保存回执丢失后按原操作和内容核对。如果另一个已保存版本先行写入，则报告冲突。
- 原生地图 ZIP 支持保留可编辑历史。GLB、glTF、OBJ 用独立解析器验证过静态导出。选区裁切地形、道路和河流，交叉选区的建筑保留完整子树。OBJ 材质和层级、远离原点的 Float32 精度、蒙皮与动画均有导出边界。

详细接口、存储规则和直接操作映射在相应技术文档中。[架构与持久化](UNIFIED_WORLD_ARCHITECTURE_AND_PERSISTENCE.md) · [统一接口表](UNIFIED_WORLD_INTERFACE_ATLAS.md) · [直接编辑控制](GAP_CLOSURE_UI_CONTROL_ATLAS.md) · [磁盘分页](GAP_CLOSURE_STREAMING_REPORT.md)

## 升格、异常退出与资产完整性

升格指把源工作会话转入分页会话。Main 先锁定源会话并持久化 `WorldSessionTransfer`，记录当前与已保存地形、场景、资产原字节、会话标识、脏状态及支持的撤销重做。检查点经 SHA-256 与长度校验后才开始写入分页初始状态。恢复和升格结束后，由用户显式保存新地图版本。

| 中断位置                 | 实测或回归覆盖的恢复行为                                                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------------------------ |
| 完整源检查点建立前       | 普通取消或写入失败保留原会话。进程退出后，从上一份有效检查点或已保存修订恢复。尚未持久化的数据超出恢复范围。 |
| 块数据齐全、就绪回执丢失 | 验证日志描述和所有块，补齐检查点的就绪状态。重新捕获期间保留上一份完整检查点作为回退。                       |
| 检查点就绪、分页尚未开始 | 重启后验证源数据，再开始分页写入。                                                                           |
| 仅写入部分分页           | 丢弃本次未完成的初始状态，按源检查点重建。                                                                   |
| 分页写完、接管回执丢失   | 核对内容、修订和会话，接管同一个已提交结果。发现更新的草稿时拒绝用旧检查点回滚。                             |
| 清理被中断               | 日志保留删除标记，重启后恢复清理。已保存修订、当前草稿和仍被引用的内容保留。                                 |

真实 Electron 测试通过 `process.exit(86)` 在 `checkpointReady`、`firstSeedPage`、`seedCommitted` 三个阶段打断 Main，覆盖 36 个检查点。测试使用的 OBJ 为 870,063 字节，退出、恢复、保存和再次重启后核对了对象层级、资产版本和地形哈希。独立文件检查复核了清理后的资源引用、暂存文件与日志删除标记。

- OBJ 的 SHA-256 `72d4440968e11d16f223e772bbaf28aea9ff5f28445e67d8af8dc1da4789437f`
- 三组试验的逻辑地形 SHA-256 `5c3ba7981caf90b34b7ddc089c76d8e011b4af9652cc49f52807697b1ac4b4f6`

关键边界包括最多 8,388,608 个逻辑地形采样、128 个所有者地块、1–8 个常驻地块和 16 个显示地块。恢复数据块最大 256 KiB，描述符或引用最多 4,096，日志和清单各限 1 MiB。重组缓冲区与传输载荷合计限 64 MiB。每个独立临时作用域同时受 64 MiB 磁盘配额约束，最多 8 个持久化作用域。场景最多使用 64 个资产，每个限 16 MiB，资产总量限 32 MiB。旧版内联恢复仍可读取，限 512 KiB。

回归范围为进程异常退出。物理断电、Windows 目录刷盘保证、正式主进程权限与多进程锁属于独立验证范围。临时资源回收先验证引用，再删除无引用文件。清理要求已验证的完整草稿、已确认的保存引用和已结束的保存事务。[安全集成、配额与备份详情](FINAL_SAFETY_INTEGRATION_HANDOFF.md)

## 性能记录

原报告的计时来自 Windows 测试机，配有 Ryzen 9 8945HX 和 RTX 5070 Ti Laptop GPU。较小的大图夹具为 768×768 单元、769² 个采样，共 9 个显示地块和 19 个对象。从统一分页阶段起，较大夹具扩展至 1536×1024 单元、1,575,425 个采样，共 12 个联合显示地块和 19 个对象。

| 记录               | 768×768 双视图收敛 p95 | 1536×1024 双视图收敛 p95 |
| ------------------ | ---------------------: | -----------------------: |
| 连续工程           |              762.84 ms |                 当轮未测 |
| 工程补缺           |            131.5596 ms |                 当轮未测 |
| 统一分页世界       |            117.9413 ms |              184.8954 ms |
| 安全轮同次对照基线 |            135.5749 ms |              205.6946 ms |
| 安全轮候选版本     |            129.2064 ms |              231.3702 ms |

安全轮同次对照中，较大夹具的 p95 增加约 12.48%。安全轮较大夹具的保存为 1,303.0571 ms，读取为 132.90 ms，CPU 渲染提交 p95 为 38.80 ms。双视图收敛含自动化等待，CPU 提交与屏幕呈现分别度量，历史记录只覆盖了前者。**性能验收为部分通过，实测 p95 尚未达到 100 ms 目标。** [工程补缺性能](GAP_CLOSURE_PERFORMANCE_REPORT.md) · [统一分页性能](UNIFIED_WORLD_PERFORMANCE_REPORT.md)

## 复测入口与证据

在对应源码版本的隔离工作树中运行。历史环境使用 Node 24.19、Electron 33.4.11，并分别提供对应 ABI 的原生 SQLite 模块。工作台和验证脚本在测试资料上运行，历史日志与截图输出到 `.tmp/`。

| 工作目录                  | 命令                                                                                                                                                     | 安全轮通过数 |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -----------: |
| `packages/world-map-core` | `node ../../node_modules/vitest/vitest.mjs run --maxWorkers=2`                                                                                           |          599 |
| `apps/desktop`            | `node ../../node_modules/vitest/vitest.mjs run --maxWorkers=2 src/renderer/world-map-v2 src/main/world-map-v2 src/renderer/world-map-3d`                 |          642 |
| `packages/database`       | `node ../../node_modules/vitest/vitest.mjs run --maxWorkers=2 src/world-map-v2 src/migrations/pre-m14-terrain-version-snapshot-migration.native.test.ts` |          128 |

以下为从仓库根目录运行的构建、类型与实际工作台复测命令。安全轮的核心回归、构建及该轮实机复测命令均记录了退出码 0。直接编辑和旧分页脚本对应工程补缺阶段的历史场景。

```powershell
node scripts/world-map-v2-check-build.mjs
node node_modules/typescript/bin/tsc --noEmit -p .tmp/full/typebuild/apps-desktop.json
node node_modules/eslint/bin/eslint.js packages/world-map-core/src/v2 apps/desktop/src/renderer/world-map-v2 apps/desktop/src/main/world-map-v2 packages/database/src/world-map-v2
node scripts/world-map-v2-workbench.mjs --build-only

node scripts/world-map-v2-gap-direct-runtime.mjs
node scripts/world-map-v2-gap-paging-runtime.mjs
node scripts/world-map-v2-unified-runtime.mjs
node scripts/world-map-v2-safety-runtime.mjs
node scripts/world-map-v2-phase5-runtime.mjs
node scripts/world-map-v2-gap-performance.mjs
node scripts/world-map-v2-unified-performance.mjs
```

生产渲染器的构建复测从 `apps/desktop` 运行。

```powershell
node node_modules/vite/bin/vite.js build --config vite.config.renderer.ts --outDir ../../.tmp/safety/production-renderer
```

统一分页脚本覆盖 32 个实际检查点，原生包与导出脚本覆盖 9 组验证。更早的单窗口保存、离线场景规划和连续工程性能，可分别复用 `scripts/world-map-v2-electron-runtime.mjs`、`scripts/world-map-v2-phase6-runtime.mjs`、`scripts/world-map-v2-final-performance.mjs`。安全轮证据对应 `.tmp/safety/committed-evidence.json`、`.tmp/safety/runtime/results.json`、`.tmp/safety/native-resource-verification.json`。统一分页和工程补缺证据分别记录于 `.tmp/unified/` 与 `.tmp/gap/`。

正式界面视觉验收、实际项目能力授权、工作台路由和线上生成各自需要对应的上线验收。以上实测记录用于追溯当时的隔离工程候选版本。[设计和操作差距](WORLDMAP_V2_OPEN_DESIGN_UI_GAPS.md) · [统一分页验收](UNIFIED_WORLD_TESTING_HANDOFF.md)
