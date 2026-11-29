# CF02 Production Head Runtime Integration

日期：2026-10-08（Asia/Shanghai）。分支：`codex/cf02-facs-production-runtime`。
干净起点：`88c3ad597f65b33548f91e941d1a6d0f4af2f80b`。最终提交为包含本报告的 commit；不合并 `integration/m08`，不进入 M14。

## 接入前审计

```text
EXISTING_FACS_RUNTIME_FOUND=PARTIAL (existing preview lifecycle and FacialPreviewDriver interface)
EXISTING_GLTF_LOADER_FOUND=YES
EXISTING_MORPH_CONTROLLER_FOUND=NO (authoring default driver was Noop)
EXISTING_FACS_CANONICAL_SOURCE=packages/database-entry-core/src/canonical-facs/production-dataset.ts
INTEGRATION_TARGETS=HeadPreview; HeadPreviewController; model-loader; existing Asset IPC/preload; FacialPreviewDriver; AuthoringPreview; package-desktop
```

现有 `HeadPreviewController` 负责唯一 Scene、Camera、Renderer、OrbitControls、按需渲染及资源释放；`model-loader.ts` 已使用 Three.js GLTFLoader，具备资源边界和去重 dispose。原预览没有 morph 写入器。现有 `FacialPreviewDriver` 和 React authoring state 是表情调用入口，不新增 Expression domain 或第二套 FACS 定义。

原 `readModelAsset` preload/API、主进程 AssetService 路径用于项目 UUID 资产。本次增加内置 ID `cf01-production-head`，沿用该 IPC 与 contained reader；内置资源无需打开项目。Renderer 不接收开发机路径。`FACSStandardService → t_facs_unit`、seed、migration 和 Canonical 正式数据均保持基线内容。

## 资产和映射

- 原始 production Blend/GLB 均只读。只将 Production GLB 原字节副本和正式 corrective mapping 放入 `apps/desktop/resources/facs-head`，不复制 Blend。
- GLB SHA256：`0d5f6e667df482b7fef6697a91a452c354d5e972dbd27ba81debb6551b26cf03`，大小 56,374,144 字节。
- Blend SHA256：`88525a053539c4ad26868f0f8d076f9f4dab9d947f61f5c33d39aa5a20550623`。
- corrective mapping SHA256：`1caa64192912a989192701d61983b5bd7789755c20da8de8ba7f19b317966816`。复制自 `eye_combination_corrective_mapping.json`；其历史 `candidateOnly` 标签保留原样，最终 `FINAL_VALIDATION.json.runtimeContract.correctiveMapping` 明确引用该文件。本次不重新解释或编辑 46 条生产规则。
- 打包脚本复制到 `resources/app/resources/facs-head`，复制前后校验哈希。主进程相对 `app.getAppPath()` 读取，运行时再次校验 GLB 和 mapping；不依赖源 production 目录。
- `.gitattributes` 禁止对正式资源做文本换行转换；`.prettierignore` 排除字节封板的 corrective JSON。Git 暂存 blob 的 SHA256 也与原件一致，避免检出到其他机器后哈希失效。
- 31 AU 名称、ID、侧别能力、84 个 AU 目标及共享闭眼契约从现有 Canonical 数据派生为 IPC DTO，未硬编码另一份 AU 清单。
- GLTFLoader 实际发现 Head 的 132 个目标：84 AU + 2 EyeClose + 46 corrective。LowerTeeth/Tongue 另有 12 个同名跟随绑定，因此是 **132 个唯一名称、144 条 mesh binding**；跨 mesh 的合法跟随不记为重复 Shape Key。
- 实际运行时清单见 [runtime-manifest.json](validation/CF02/runtime-manifest.json)，含 mesh/index/category/side/canonicalAU/isCorrective/driverType/runtimeVisible。加载时检查缺失、重复名称、重复索引、mesh 名称冲突、未知和未绑定目标；失败抛出 `FACS_MAPPING_INVALID`，不会启动部分有效的面部控制器。

## 单一控制器及调用语义

`FacsRuntimeController` 是唯一 morph 数组写入器，实现既有 `FacialPreviewDriver`。`HeadPreviewController` 用现有 loader 加载后调用 `loadHead(scene, contract)`；换模型或卸载时 `unloadHead()`。其余接口为 `setAU`、`setAUSide`、`setMorph`、`resetAU`、`resetAll`、`getAUState`、`getMorphState`、`getCapabilities`，以及用于同步调用方界面的 `subscribe`。

```typescript
runtime.setAU('AU12', 0.6); // 明确双侧，使用正式 AU12_B
runtime.setAUSide('AU12', 0.25, 0.8); // 独立侧别，使用 AU12_L / AU12_R
runtime.setAUSide('AU43', 0.7, 0.9); // 左右闭眼，自动触发关联 corrective
runtime.resetAll();
```

所有数值必须是有限的 0–1 连续强度，非法输入原子拒绝。AU46 仅允许明确单侧；不能伪造 AU46_B。AU43/45/46 共享闭眼物理目标，以最大强度合成，避免叠加超过 1。`setMorph` 可用于主目标诊断，不能手动写 corrective。

**双侧模式必须明确选择。** 生产资产部分 B 几何不等于 L+R；因此 `setAUSide` 即使数值相等也始终使用 L/R，不能在相等点突然改用 B。`setAU` 明确选择 B，清空同 AU 的 L/R 权重。两种模式均与生产参考驱动一致。测试实际顶点在右侧 0.499999→0.5→0.500001 时连续，包含关联 corrective。

corrective 严格按生产 mapping 的 `closureWeight × actionWeight` 自动计算，连续插值、每帧每目标只写一次。所有 AU 状态先合成，再计算 corrective，后一个 AU 不覆盖其他 AU。口腔跟随 mesh 同步采用相同权重。Reset 清空主目标、共享闭眼、自动 corrective 和所有 AU 状态；多次调用一致。

最小验证入口为 **Expressions → Open preview**，可选 AU、左右/双侧强度、Neutral Reset 和原有 3D Preview。AuthoringPreview 通过既有 facial state 调用实际 Runtime。外部状态更新订阅会同步滑块，防止旧 UI 值覆盖另一侧。此次未重新设计正式 UI。

## 验证证据

- Desktop 全套：20 文件通过，289 测试通过，1 项原有跳过。新生产资产、真实 GLB morph discovery、31 AU、laterality、46 corrective、EyeClose、多 AU、Reset、非法输入、订阅、生命周期测试全部实际执行。
- IPC contracts：11/11 通过。Desktop typecheck、改动 TypeScript 定向 ESLint（0 errors，原测试风格的 non-null assertion warnings）和格式检查通过。
- Desktop build 与实际 Electron 打包通过；打包后 GLB/mapping 哈希与源副本一致。打包执行 native ABI 切换并恢复 Node ABI。
- 实际打包 `Hairuibo.exe` 经 UI 打开生产头，实际解码纹理、WebGL 渲染。376 组采样中，所有 144 mesh binding 的权重与生产 `CF01_runtime.mjs` 的 `canonicalWeights/correctiveWeights` 逐项一致；所有被驱动 mesh 顶点有限、无未知或漏绑目标。
- 全部 31 AU 左右单侧、允许的双侧；EyeClose 左/右/双侧各 0、0.25、0.50、0.60、0.70、0.75、0.80、0.90、1.00；46 corrective 各五档；眼+眉/面颊/鼻/嘴、非对称多 AU 均执行。
- 真实 UI 对 AU1/AU6/AU9/AU12/AU26 连续五档操作、左右独立、外部表情更新后单侧编辑、Reset 均通过。三次关闭预览后 renderer=false、models=0、loaded=false；重新打开和整个应用重启后均恢复 Neutral 并加载成功。
- 1,000 次快速更新约 117 ms（本机观测，不作为跨设备性能承诺），额外资产读取为 0；Scene/Model/Renderer 身份不变。全采样 GPU 计数稳定为 6 geometries、15 textures，无 renderer pageerror。
- 已查看 [闭眼九档](validation/CF02/eyes-bilateral-sheet.jpg)、左右闭眼图组、31 AU 图组、46 corrective 图组及 [组合/Reset](validation/CF02/combinations-sheet.jpg)。未见明显 Runtime 穿模、异常折叠、左右反向或 Reset 残留。视觉判断由真实权重/几何/生命周期断言共同支持，不以截图替代测试。
- 机器可读摘要、每组动作及非零 morph 权重见 [runtime-validation.json](validation/CF02/runtime-validation.json)。完整本机截图和日志保留在忽略目录 `.tmp/cf02`，开发临时产物未写入 Desktop。

复验（仓库根目录，替换只读验收源路径）：

```powershell
$env:TEMP = Join-Path $PWD '.tmp/cf02'
$env:TMP = $env:TEMP
pnpm --filter @hairuibo/desktop test
pnpm --filter @hairuibo/ipc-contracts test
pnpm --filter @hairuibo/desktop typecheck
pnpm --filter @hairuibo/desktop build
node apps/desktop/scripts/package-desktop.cjs --sealed-pack <sealed-knowledge-pack> --out .tmp/cf02/package-final --skip-build
node apps/desktop/scripts/cf02-runtime-smoke.cjs .tmp/cf02/package-final/Hairuibo.exe .tmp/cf02/smoke-final <production>/CF01_runtime.mjs
```

最后一个参数仅用于独立验收 oracle；应用运行本身无需 production 路径。冒烟脚本中的 React 实例探针只存在于测试脚本，不进入产品代码。

## 封板门槛

```text
PRODUCTION_GLTF_IMPORTED=YES
SOURCE_HASH_VERIFIED=YES
SOURCE_ASSET_UNCHANGED=YES
PACKAGED_ASSET_PATH_VALID=YES
RUNTIME_SHAPE_KEY_COUNT=132
RUNTIME_SHAPE_KEY_COUNT_132_PASS=YES
MISSING_SHAPE_KEYS=0
DUPLICATE_SHAPE_KEYS=0
UNKNOWN_REQUIRED_SHAPE_KEYS=0
CANONICAL_AU_COUNT=31
CANONICAL_AU_COUNT_31_PASS=YES
CANONICAL_AU_MAPPING_COMPLETE=YES
UNMAPPED_CANONICAL_AU=0
ORPHAN_RUNTIME_MORPHS=0
LATERALITY_RUNTIME_PASS=YES
RIGHT_EYE_RUNTIME_PASS=YES
LEFT_EYE_RUNTIME_PASS=YES
BILATERAL_EYE_RUNTIME_PASS=YES
CORRECTIVE_COUNT=46
CORRECTIVE_MAPPING_COMPLETE=YES
CORRECTIVE_AUTO_DRIVER_PASS=YES
CORRECTIVE_INTERPOLATION_PASS=YES
MULTI_AU_COMPOSITION_PASS=YES
ASYMMETRIC_AU_PASS=YES
BILATERAL_AU_PASS=YES
NEUTRAL_RESET_PASS=YES
RUNTIME_LIFECYCLE_PASS=YES
AUTOMATED_TESTS_PASS=YES
DESKTOP_SMOKE_PASS=YES
PRODUCTION_ASSET_UNCHANGED=YES
CF02_FACS_RUNTIME_INTEGRATION_READY=YES
```

独立代码复核提出的控制面板状态滞后问题已修复并复核，无剩余阻断项。Canonical 数据无改动，原 production 资产无改动。该提交等待人工验收与后续合并指令。

临时文件清理限制：自动审批以 `blocked by policy` 拒绝删除 `.tmp/cf02` 中早期打包副本、旧冒烟结果和 probe 文件。未绕过该限制；这些旧验证文件保留在 Git 忽略目录，不进入提交。最终可复验包为 `.tmp/cf02/package-final`，最终详细结果为 `.tmp/cf02/smoke-final`。
