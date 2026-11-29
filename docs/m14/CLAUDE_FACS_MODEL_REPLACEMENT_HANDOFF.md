# 给 Claude：FACS 系统模型更换任务交接

交接日期：2026-11-04（Asia/Taipei）。本文可独立阅读，不要求先看聊天记录。

## 1. 你要完成什么

请接手 Hairuibo AI Workstation 桌面程序的 FACS 3D 系统，**完成真人头部模型的更换与接入**。现有模型经过多轮几何、材质和短发修改，功能测试通过，但用户仍不满意真人感和外观。不要把继续小幅修改当前扫描头当作已经完成模型更换，也不要把通过自动测试当作外观已经验收。

交付必须同时满足两件事：新模型在程序里看起来更自然、更接近既定参考；现有 AU、左右侧、强度、闭眼、视线、嘴部和表情编辑功能实际有效。不能只换静态展示模型。

用户明确的偏好和边界：

- 亚洲、中性外观、像真人，采用参考照那样的自然短黑发。
- 用户曾要求按参考照片 1:1 复刻，尤其在意嘴型。现阶段没有达到；不能宣称相似度百分比或照片 1:1 完成。
- 用户反复指出牙齿与嘴唇距离不自然、眼球外突、嘴巴形状错误，以及调 AU 后幅度小、很难编辑出目标表情。
- 当前任务允许更换模型。之前“沿用原扫描贴图”是对失败修改的回退要求；**不是要求新的替换模型必须继续使用旧贴图或旧拓扑**。应保存旧资源供回退，新模型可以使用与其匹配的皮肤、眼睛、牙齿、舌头和头发资源。
- 用户最终需要两个方向：图片表情 → FACS 编辑，以及 FACS 表情 → 生图。本轮先完成模型与控制基础；自动图片拟合此前已明确留待单独设计，不应顺手宣称已实现。
- 用户要求恢复并保持原程序窗口比例。不要为展示效果自动最大化、改变默认窗口尺寸、页面缩放或用户窗口视角。
- 不推送、不合并、不打标签。工作成果、本地提交和报告交给用户在程序内复核。

## 2. 工作环境与当前检查点

| 项目             | 当前值                                                                       |
| ---------------- | ---------------------------------------------------------------------------- |
| 实际代码工作树   | `D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026`                    |
| 分支             | `integration/m14`                                                            |
| 交接时 HEAD      | `dd790e1`，文档提交                                                          |
| 最新模型实现提交 | `ff0ed7c0b69314d41747bc8628124676a3c737c8`                                   |
| v4 实现提交      | `f1f7ba04a9cc5a39da4397e81fa7f080e150dc38`                                   |
| 桌面架构         | Electron + React + Three.js，pnpm workspace                                  |
| 本机 Blender     | `D:/blender/blender.exe`，本轮实测 5.2.1 LTS                                 |
| 聊天入口工作目录 | `C:/Users/MECHREVO/Documents/ChatGPT/workstaion-debug`；它不是上述代码工作树 |

交接文件创建前 `git status --short` 为空。接手时重新查看状态，保留之后出现的用户修改。不要依据本文记录的旧 PID 终止任何进程；当前运行窗口和进程应重新识别。

Blender MCP 前一轮无法连接，所以使用本机 Blender 后台脚本完成工作。Claude 不需要 Codex 专属工具，可以通过 PowerShell、Node、Python 和 Blender 后台执行同样的流程。模型更换的源资产尚未选定，也没有已经做好的替换模型等着安装。

## 3. 先看这些图和记录

所有相对路径都相对于第 2 节的代码工作树。

1. **视觉目标**：`docs/m14/facs-photo-reference/asian-neutral-reference-v1.png`。这是之前生成的虚构亚洲中性成人照片，1312×1199，短黑发；不是用户真人照片。
2. **当前实际程序正面**：`docs/m14/facs-portrait-v5/runtime-neutral-front-close.png`。
3. **当前实际程序侧面**：`docs/m14/facs-portrait-v5/runtime-neutral-side-close.png`。
4. **口腔剩余问题**：`docs/m14/facs-portrait-v5/runtime-au26-100-front-close.png`。
5. **当前闭眼和微笑**：同目录的 `runtime-au43-100-front-close.png`、`runtime-au12-100-front-close.png`。
6. **最新完整报告**：`docs/m14/M14_FACS_PORTRAIT_V5_REPORT.md`。
7. **前一轮原因和修复**：`docs/m14/M14_FACS_REFERENCE_V4_REPORT.md`。
8. **更早的手动编辑与原贴图恢复**：`docs/m14/M14_FACS_MANUAL_REPAIR_REPORT.md`、`docs/m14/M14_FACS_SOURCE_TEXTURE_CALIBRATION_REPORT.md`。

先实际看目标图和程序图，再决定资产路线。当前还存在明显的原扫描肤色、眼周和鼻唇特征；口腔大张嘴仍生硬，发丝高倍放大有锯齿，独立帧率基准未做。此前生成的 `asian-neutral-albedo-v1.png` 是被拒绝路线的历史材料，**不是已验收的新模型贴图**，不要误装。

## 4. 当前资产、工程与回退点

程序读取的是仓库内：

```text
apps/desktop/resources/facs-head/CF01_FACS_ART_HEAD_Production.glb
apps/desktop/resources/facs-head/correctives.json
```

当前 v5 的实际校验值：

| 内容                       | 值                                                                 |
| -------------------------- | ------------------------------------------------------------------ |
| GLB 大小                   | 62,892,564 bytes                                                   |
| GLB SHA-256                | `7dad26838a005d9f79465adc3a0e87c095f5f8d916cdfa17ecce356969f84798` |
| `correctives.json` SHA-256 | `1b4f102b69645b2b86a53c00fc0c143564db169b607649dc7bc284f284478700` |
| v5 可编辑 `.blend` SHA-256 | `b1a8a0752ccb4577ecb58e3da848086dbbf9957c25b6f6de3464fd143928bd6c` |

本机工程目录：

| 用途                | 路径                                                                                     |
| ------------------- | ---------------------------------------------------------------------------------------- |
| 当前带短发 v5 工程  | `D:/hairuibo-3d-assets/facs-head/short-hair-v5/20261104-r4/CF01_ShortHair_v5.blend`      |
| 与程序相同的 v5 GLB | `D:/hairuibo-3d-assets/facs-head/short-hair-v5/20261104-r4/CF01_ShortHair_v5.glb`        |
| 当前无发 v5 工程    | `D:/hairuibo-3d-assets/facs-head/portrait-v5/20261104/CF01_Portrait_v5.blend`            |
| v4 工程             | `D:/hairuibo-3d-assets/facs-head/reference-v4/20261104-r2/CF01_Reference_v4.blend`       |
| v3 原贴图基线       | `D:/hairuibo-3d-assets/facs-head/source-texture-v3/20261104/CF01_SourceTexture_v3.blend` |
| 最初保留的原工程    | `D:/hairuibo-3d-assets/facs-head/production/CF01_FACS_ART_HEAD.blend`                    |
| 最初保留的原 GLB    | `D:/hairuibo-3d-assets/facs-head/production/CF01_FACS_ART_HEAD_Production.glb`           |

`.blend` 保存在本机，没有提交到 Git；移到另一台机器接手时必须一并复制。`production` 目录和以上版本应作为只读回退点，新模型放到新的目录。不要误用 `short-hair-v5` 下 r1/r2/r3 的中间候选。

原工程 SHA：`88525a053539c4ad26868f0f8d076f9f4dab9d947f61f5c33d39aa5a20550623`；原 GLB SHA：`0d5f6e667df482b7fef6697a91a452c354d5e972dbd27ba81debb6551b26cf03`。更多审计见 `docs/m14/facs-portrait-v5/artifact-verification.json`。

## 5. 接入链路：换 GLB 后为什么可能不显示

当前实现把 CF01 模型和 canonical FACS 数据绑定得比较紧。必须先读以下文件，再决定保留旧物理契约还是新增模型适配层。

| 文件                                                                        | 职责及接手重点                                                                              |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `apps/desktop/src/main/ipc/model-asset-handler.ts`                          | 从应用资源目录发起读取，正式模型不是用户项目里随便选的文件                                  |
| `apps/desktop/src/main/ipc/model-asset-reader.ts`                           | 路径边界、嵌入/相对资源校验；单次模型加资源上限 **64 MiB = 67,108,864 bytes**               |
| `apps/desktop/src/main/ipc/production-head.ts`                              | 检查 GLB 和修正规则 SHA，附加 FACS runtime contract                                         |
| `packages/ipc-contracts/src/facs-runtime.ts`                                | `CF01_PRODUCTION_SHA256` 和 runtime contract 类型                                           |
| `apps/desktop/src/renderer/facs/model-loader.ts`                            | 实际 `GLTFLoader`；网络和文件路径不能直接穿过此边界，管理 GPU 资源和 blob URL 生命周期      |
| `apps/desktop/src/renderer/facs/facs-morph-manifest.ts`                     | 发现、校验、归属形变；目前硬编码 31 AU、84 AU 形变、2 个眼闭合、46 个修正、Head 共 132 目标 |
| `apps/desktop/src/renderer/facs/facs-runtime-controller.ts`                 | 唯一形变写入器；左右侧、双侧、修正乘积、眼球 pivot、表情信息入口、重置                      |
| `apps/desktop/src/renderer/facs/head-preview-controller.ts`                 | 相机、灯光、加载/释放、预览控制，避免为新模型破坏用户窗口和交互                             |
| `apps/desktop/src/renderer/facs/head-preview-runtime.ts`                    | Three renderer、色调映射等                                                                  |
| `apps/desktop/src/renderer/facs/authoring/facial-preview-driver.ts`         | 编辑器到实际模型的表情驱动边界                                                              |
| `apps/desktop/src/renderer/facs/authoring/ExpressionAuthoringWorkspace.tsx` | 编辑器 UI 和会话状态                                                                        |
| `packages/database-entry-core/src/canonical-facs/production-dataset.ts`     | canonical AU 和共享闭眼语义数据                                                             |
| `apps/desktop/scripts/package-desktop.cjs`                                  | 打包时再校验 GLB 和规则 SHA，不同步会打包失败                                               |

替换资源时，至少同步 GLB、规则文件、IPC 合约中的 GLB SHA、main 中规则 SHA、packager 中两种 SHA，以及真实资源大小的测试断言。发现失败原因时报告具体边界，不要让“invalid-model”成为唯一诊断。

### 5.1 当前形变与眼睛契约

- 31 个 canonical AU；84 个普通物理 AU 形变采用 `AU编号_L`、`AU编号_R`、可用时的 `AU编号_B`。
- 独立物理闭眼为 `EyeClose_L`、`EyeClose_R`。AU43、AU45、AU46 共享闭合几何，但行为语义不同；AU46 要求单侧，不能允许非法双侧眨单眼。
- 46 个组合修正由 `correctives.json` 给出，常见名为 `CORR_EyeClose_L_AU…` / `CORR_EyeClose_R_AU…`；权重为指定两个输入权重的乘积，不应暴露为任意手动 AU。
- `_B`、左右同时输入和各单侧输入要有正确合成关系，不能把同一位移叠加两遍。
- 当前眼球通过 `FACS_EyePivot_L`、`FACS_EyePivot_R` 转动；pivot 要位于眼球中心，并使用一致坐标轴。直接转动以头部原点为轴的眼球会产生“眼球绕头飞”的错误。
- 当前 `GEO-Teeth-Lower` 和 `GEO-Tongue` 有下颌跟随形变，运行时也会写入。只给脸皮换 morph、不让牙齿和舌头跟随，会复现嘴部脱节。
- `applyFacialState` 还承接“表情信息”的嘴唇、下颌和视线选项。显式 AU（包括强度 0 和 muted）优先；辅助描述只补缺失的 AU，不应再次缩放强度。
- 当前静态视线全强度为左右各 25°、上下各 18°；reset 应恢复眼球基准和全部权重。

### 5.2 更换模型时的决策

最省改动的路线是让新模型提供真实有效的现有物理契约。但 **132 不是用户对所有未来模型的美术要求，而是当前 CF01 实现约束**。

如果候选使用不同的形变/骨骼组合，可以建立明确的模型适配与能力声明，保留 canonical AU 含义、左右侧、强度和表情保存语义，重写相关验证及测试。不能简单删除校验，或用 132 个空形变冒充支持。也不能把一套口型或 ARKit blendshape 名字直接等同于完整 FACS；缺失动作必须补做真实形变或明确处理能力差异，并以用户需要的表情编辑功能为最终验收。

canonical 知识数据不是为了配合新头模而随意改写的地方。数据库中的既有表情和用户项目需要继续可读；如果数据结构确实需要变化，先做副本迁移验证和兼容说明，禁止直接清空用户表情库。

## 6. 已经查明的坑，避免重来

1. **材质必须在真正的 Three 加载后验证。** v4 舌头灰白不是原贴图没有红色，而是遮蔽压暗漫反射、白色高光仍过强。已通过同机位 A/B 确认，证据在 `docs/m14/facs-reference-v4/oral-*.png`。
2. Blender 导出顶点色时，原口腔遮蔽曾落到 `COLOR_1`，Three 实际用的是 `COLOR_0`；当前旧模型导出使用 `export_vertex_color='ACTIVE'`。
3. Blender 5.2 对“仅识别到顶点 alpha”的材质图不导出顶点色。当前发际线最终采用同一个直接 RGBA 顶点色连接颜色与 alpha，真实 GLB 测试才通过。不要只看 Blender 中正常就认为程序也正常。
4. 第一个高密度短发资源超出 64 MiB，读取直接拒绝。不要在没有预算和性能验证的情况下只提高读取上限。
5. 在 Blender 把 driver 全部 mute 后保存，会交付一个失去组合修正的可编辑工程。离线姿势渲染可以临时 mute；交付 `.blend` 要保留正确 driver 状态。
6. 非线性改脸后，直接平移旧的 corrective delta 不一定正确；要保留组合端点关系。现有脚本演示了组合差分和 AU25 左右重分配，但它们只针对旧模型，不是任意新头模的通用转换器。
7. 原贴图恢复和两个二维比例接近，都不能证明亚洲身份、真人观感或全角度 1:1。必须看程序里的正面、侧面、张嘴、闭眼与表情组合。

## 7. 旧模型工具能复用什么

版本控制中的工具：

- `scripts/facs/compact-cf01-gltf.mjs`：旧模型紧凑导出；保留位置 accessor，压缩极小法线数据，并从指定原 GLB 复用旧贴图。
- `scripts/facs/verify-cf01-source-artifact.mjs`：旧资源、贴图与形变的审计。
- `scripts/facs/measure-cf01-reference.py`：针对旧头部固定顶点/人工图像标记的只读比例核验。
- `scripts/facs/refine-cf01-portrait.py`、`add-cf01-short-hair.py` 及其他 `scripts/facs/` Python：前几轮旧模型修改配方。

**这些工具有旧源 SHA、旧图像名称、旧顶点和旧 morph 约束，不能直接用来处理任意替换模型。** 尤其 `compact-cf01-gltf.mjs` 会取回旧贴图，新模型不能误走这一步造成贴图错配。请为新模型建立匹配的导出与审计入口，旧工具保留供回退和对照。

现有视觉验证辅助脚本目前在 `.tmp`，不在 Git 中，交接时同机可用，换机器时不能假定存在：

```text
.tmp/m14/facs-diagnosis/visual-baseline/capture.mjs
.tmp/m14/facs-diagnosis/visual-baseline/open-source-review.mjs
.tmp/m14/node-sqlite-binding.cjs
.tmp/m14/node-native/build/Release/better_sqlite3.node
```

前两个脚本从 `.tmp/m14/electron-runtime/pd` 复制测试 profile，排除 credentials、缓存和日志，修改副本注册表中的项目路径，启动独立 Electron。`capture.mjs` 读取真实 runtime 权重与顶点位移并截图，结束时只退出自己启动的副本。脚本中的复制源、路径断言和原有临时文件都应先检查；不要取消隔离断言以“让它跑起来”。

同机可复用的调用：

```powershell
Set-Location 'D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026'
$env:NODE_OPTIONS='--require=D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026/.tmp/m14/node-sqlite-binding.cjs'
# 每次选唯一小写英文 label，避免覆盖旧证据
node .tmp/m14/facs-diagnosis/visual-baseline/capture.mjs claude-new-head-audit
# 另一次可通过这两个环境变量选择专项检查，避免残留变量影响下一次
$env:FACS_AUDIT_CASES='AU24,AU25,AU26'
node .tmp/m14/facs-diagnosis/visual-baseline/capture.mjs claude-new-head-mouth
Remove-Item Env:FACS_AUDIT_CASES
$env:FACS_AUDIT_METADATA='1'
node .tmp/m14/facs-diagnosis/visual-baseline/capture.mjs claude-new-head-metadata
Remove-Item Env:FACS_AUDIT_METADATA
```

新模型如果修改了节点名称、控制入口或能力清单，必须相应改造捕获脚本，而不是把缺失节点当作成功。重要验证脚本建议转成版本控制内的可复现工具，避免最终交付只依赖 `.tmp`。

## 8. 运行和测试环境，保护用户数据

用户可能同时开着正式程序和多个复核副本。**新模型试验、数据库操作、自动表情检查都在 profile 副本中完成。不要关闭全部 Electron 进程，也不要在用户正在编辑的窗口覆盖未保存状态。** 不读取、打印、存储 API key；此任务不需要调用原 DeepSeek 提示词服务。

应用常规启动命令是在代码根目录运行：

```powershell
pnpm native:ensure-electron
pnpm --dir apps/desktop exec electron .
```

但常规启动会使用默认 profile，因此自动测试应使用上述隔离启动器。Windows 的 Electron shim 曾有问题时，可通过 `createRequire` 从 `apps/desktop/package.json` 解析 `electron` 可执行文件，再用 Playwright `_electron.launch` 或 `Start-Process`；不要为修启动去改用户窗口比例。

Blender 后台执行统一使用：

```powershell
& D:/blender/blender.exe --background --factory-startup --disable-autoexec --python-exit-code 1 --python YOUR_SCRIPT.py -- YOUR_ARGS
```

本机 SQLite ABI 曾造成测试与运行互相影响：共享模块目前供 Electron ABI 130 使用；Node 测试运行环境 ABI 137 用独立模块，通过 `.tmp/m14/node-sqlite-binding.cjs` 预加载。**用户 Electron 运行期间不要执行全局原生模块重建或把共享模块切回 Node ABI。** 接手时先检查 `node -p process.versions.modules` 与预加载文件，版本不同应匹配处理，不要盲用旧 ABI 文件。

上轮实际成功的测试方式：

```powershell
Set-Location 'D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026'
$env:NODE_OPTIONS='--require=D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026/.tmp/m14/node-sqlite-binding.cjs'
$env:PSModulePath='C:\WINDOWS\system32\WindowsPowerShell\v1.0\Modules;C:\Program Files\WindowsPowerShell\Modules;C:\Users\MECHREVO\Documents\WindowsPowerShell\Modules'
pnpm --dir apps/desktop test
pnpm --dir packages/ipc-contracts test
pnpm --dir apps/desktop typecheck
pnpm --dir packages/ipc-contracts typecheck
pnpm --dir apps/desktop build:main
pnpm --dir apps/desktop build:renderer
```

`PSModulePath` 只为当前测试进程设置：避免 Windows PowerShell 5 子进程继承 PowerShell 7 模块路径而报 `Get-FileHash` 不存在。上轮这曾导致与 FACS 无关的 5 个文件、12 项失败，修正进程环境后完整通过，不要误诊为新模型问题。

如果改到 `packages/database-entry-core` 或其他包，也要运行那些包的测试和 typecheck。其中 `canonical-facs/cf01-asset-compatibility.test.ts` 的可选 `CF01_PRODUCTION_GLB` 检查是针对**最初封存 CF01**的旧 SHA 和旁路验证文件；不能把新模型路径塞进去，再简单删掉原检查来求通过。需区分保留的原源审计与新模型验收。

## 9. 已验证的基线，供比较

下列结果属于交接前 v5，Claude 修改后必须重新验证，不能直接引用成新模型的结果：

| 检查                        | v5 基线                                                                         |
| --------------------------- | ------------------------------------------------------------------------------- |
| 桌面完整测试（含 renderer） | 267 文件、2805 项通过；2026-11-04 14:57:05 开始，126.99 秒                      |
| IPC contracts 测试          | 8 文件、74 项通过                                                               |
| 两个修改包 typecheck        | 均通过                                                                          |
| 实际 GLB FACS runtime 测试  | 49 项通过                                                                       |
| main / renderer 构建        | 通过；已有大 chunk 提示                                                         |
| Electron 视觉检查           | 11 个状态、44 张截图                                                            |
| v4 额外功能检查             | 23 状态、92 截图，包含 AU24/25/26、辅助表情、四向视线和重置；不是全部在 v5 重跑 |
| 完整安装包、签名            | 未运行                                                                          |
| 独立交互帧率基准            | 未运行                                                                          |

仓库已有重复 `testTimeout` 配置提示，不是本次新引入。用户数据安全、实际视觉质量和动作语义都不由“测试数量通过”替代。

## 10. 建议执行顺序

1. 查看代码状态、本文所列目标与实际截图，读取模型边界和 canonical 契约。保全当前 GLB、规则和可编辑工程，记录回退提交。
2. 为替换模型选择可信、授权明确、适合真人面部变形的来源。检查可编辑工程、皮肤与眼睛材质、牙齿/舌头、左右独立表情、下颌运动和导出可行性。不能假定“静态好看”就能接 FACS。涉及付费资产或新的付费服务时先说明具体候选、用途和成本；本文不授权购买。
3. 尽早制作中性、侧面、闭眼、微笑、张嘴的候选对照，按亚洲中性和短黑发方向评估。先排除不合适的基础头模，避免再花很久绑定一个用户不接受的外观。有可展示进展就更新用户，不要长时间静默。
4. 建立真实可用的 AU/骨骼适配与 corrective，保留数据层语义。验证每个动作、左右独立控制、牙齿舌头跟随和眼球中心，再接入正式读取链路。
5. 在 profile 副本中运行真实 Electron；用同机位对照验证嘴唇、牙齿距离、眼球和真人质感，记录资源 SHA、截图、权重与位移。不能只做 Blender 离线渲染。
6. 同步资源校验和打包入口，运行所有修改包测试与 typecheck，保持可回退；需要时补实际问题的回归测试。
7. 打开保持原窗口比例的独立复核副本，交付用户在程序里检查；写独立报告并报告本地提交。不推送、合并或打标签。

## 11. 新模型验收与最终交付

视觉验收：中性正面与侧面自然，亚洲中性短黑发方向符合偏好；嘴唇轮廓和闭合正确，牙齿/舌头位置合理，眼球不突兀，闭眼不露球；微笑、抿嘴、唇分离、张嘴和组合时没有明显断裂、穿插或脱节。把新旧实际程序画面对照交给用户，外观最终由用户复核。

功能验收：AU 强度 0/25/50/75/100 有连续可见变化，左右和双侧关系正确；保持 AU43/45/46 的语义和侧别；辅助嘴唇/下颌/视线入口有效，显式 AU 优先；重置恢复中性；保存、重新打开既有和新表情、静态/动态编辑不退化。明确记录新模型不能支持的动作，不得空绑冒充。

工程验收：资源在实际 loader 中加载、无缺失贴图或 morph，合理的体积与交互性能，打包可携带所有资源；具有可编辑源工程、来源/授权记录、导出脚本、模型映射、回退路径和新旧截图。新模型应能继续修改，不交付只有一份不可编辑展示文件的结果。

最终在 `docs/m14/` 写独立报告，至少包含：选用模型及来源、替换原因、映射/架构变更、已实现与未实现能力、修改文件和本地提交、前后视觉与数值证据、所有测试结果、不能运行的检查及原因、用户精确复核步骤、可编辑工程与资源路径和 SHA。

**完成标准是可在应用中正常编辑表情、视觉得到用户认可的替换模型，而不是又一个只通过测试的旧模型修饰版本。**
