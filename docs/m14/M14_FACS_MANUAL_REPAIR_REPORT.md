# FACS3D 手动编辑与头部模型修复交接

日期：2026-11-03，Asia/Taipei。工作树：`D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026`；分支：`integration/m14`。

实现提交：`31f16f79f705d4ddafab69d5c6fe7786b2fc33fd`。本报告与证据随后单独提交。没有 push、merge 或 tag。

## 范围与结论

用户反馈数据库 → FACS 系统 → 3D 编辑中牙齿离嘴唇远、眼球突出，调参数时表情变化很弱，难以编辑表情。本轮修复手动控制链路、主要弱形变、眼球与牙列位置及材质导出。最终资源仍为 6 个网格、31 个规范 AU、84 个 AU 目标、2 个物理闭眼目标、46 个组合纠正目标，共 132 个头部目标。

用户已明确未来需要两个方向：**FACS 参数 → GPT 生图**和**GPT 图片 → FACS 表情拟合**；自动拟合本轮不实现，也没有调用生图或模型 API。不能把本轮测试通过解读为任意图片的表情已经可以完全复刻；全量形变艺术质量仍有后续校准项，见后文。

## 复现与根因证据

所有 Electron 自动操作使用独立复制的测试 profile，不连接或保存用户正在使用的项目。复制来自工作树 `.tmp/m14/electron-runtime/pd`，重映射复制库内注册项目路径，排除凭据与缓存；每次测试创建独立目录，不复用用户当前 profile。截图使用真实 WebGL 预览和正常旋转、缩放；模型状态通过预览控制器只读检查。没有向真实表达式库添加测试表情。

1. **滑杆数值本来就正确，部分基形过弱。** 原资源 AU12 在 0/25/50/75/100% 时，实际 `AU12_B` 权重为 0/.25/.5/.75/1；100% 的头部最大位移只有头宽的 **0.597573%**。独立 GLB 解码和真实 Three 网格测量一致，不能靠修滑杆传输解决。
2. **表演信息与模型脱节。** `buildFacialPreviewState` 未传递嘴唇状态；运行时 `applyFacialState` 仅消费 AU，丢弃嘴唇、下颌和视线。用户可以修改、保存描述，但没有对应预览。现以已有规范 AU 提供嘴唇和下颌静态快捷状态，显式手动 AU、显式零值和静音优先。
3. **眼球原点在头部原点。** 直接旋转眼球对象会绕头部公转。新增位于各眼球几何中心的 `FACS_EyePivot_L/R`。实际资源回归测试还发现首轮导出转轴为 X 轴 90°；已修为 glTF 中性恒等轴，测试验证 +Y 朝上、+Z 朝前及四向视线中心不漂移。
4. **闭唇形变作用到了脸颊。** 原 AU24 在唇中线两侧突然改变垂直位移方向，会越过闭合平面，并在口角外生成细长黑缝。修为不越过闭合平面的位移、口角外平滑衰减，并把部分闭合加入中性基形。首次 Blender 渲染不足以检出全部细缝，实际编辑器截图促成第二次局部修正。
5. **AU25 右侧含异常位移。** 原 `AU25_R` 最大位移 2.130324% 头宽，左侧和双侧仅 0.565073%；`max‖L+R−B‖` 达 **2.130354%**。新 AU25 两侧来自干净双侧基形，以平滑解剖中线分配；残差降至 **0.000012681%**，只剩 float32 导出误差。
6. **口腔遮蔽导出到了未使用的颜色通道。** 原材质为贴图乘 `CF01_OralOcclusion` 顶点颜色。Blender glTF 的 MATERIAL 模式未识别这条组合，生成白色 `COLOR_0`、把实际遮蔽放到 `COLOR_1`；Three 标准材质只使用前者。回归测试在修复前测得 Head 可见顶点颜色最暗值仍为 **1**，明确失败。改为 ACTIVE 顶点颜色导出后，可见通道保留真实口腔遮蔽，口内不再整片过亮。另将牙齿/舌头粗糙度设为 .38/.5，法线强度 .3，减轻原来的白色高光斑块；脸部原贴图保留。
7. **位置与打包边界也需同步。** 眼球后移头宽 1.5%，牙列向嘴唇前移头宽 4%；保留原眼球尺寸及牙齿形状。打包脚本原来另有旧资源 SHA，单改开发版会造成打包失败；已同步资源、规则、IPC 和打包校验，并增加真实资源复制回归测试。

## 实际改动

| 文件                                                                                | 作用                                                                             |
| ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `apps/desktop/resources/facs-head/CF01_FACS_ART_HEAD_Production.glb`                | 修复后的默认头部；稳定资源 ID 保留，以 revision 和 SHA 区分版本                  |
| 同目录 `correctives.json`                                                           | v2，保留全部 46 个目标与乘积绑定，删除不再适用的旧候选哈希、旧峰值描述           |
| `packages/ipc-contracts/src/facs-runtime.ts`                                        | 更新运行时资源 SHA                                                               |
| `apps/desktop/src/main/ipc/production-head.ts` 及测试                               | 更新规则 SHA、资源边界验证                                                       |
| `apps/desktop/scripts/package-desktop.cjs`、`src/packaging/package-desktop.test.ts` | 同步打包 SHA；验证当前资源可复制、未知替换资源被拒绝                             |
| `src/renderer/facs/authoring/facial-preview-driver.ts` 及测试                       | 传递嘴唇、包含当前阶段静音，兼容旧调用者                                         |
| `src/renderer/facs/facs-runtime-controller.ts` 及测试                               | 静态状态预览、真实眼球转轴、显式 AU 优先、原子校验与重置；真实 GLB 几何/颜色回归 |
| `src/renderer/facs/authoring/panels.tsx`                                            | 告知哪些表演设置可预览、哪些只保存描述                                           |
| `src/renderer/facs/ui-contract/workspace.ts` 及测试                                 | `resetAll()` 清除表演状态，保留名称、描述、标签、阶段时序等元数据                |
| `scripts/facs/repair-cf01-authoring.py`                                             | 从固定原始 Blender 工程生成新工程与 GLB；源文件 SHA 与输出路径保护               |
| `scripts/facs/compact-cf01-gltf.mjs`                                                | 保留原压缩贴图、压缩微小法线差量、拒绝覆盖输入与保留源目录                       |

上述 `src/...` 路径均相对 `apps/desktop/`。模型具体增益见生成脚本 `gains`：AU1/2=1.6，AU4=1.5，AU7=2.2，AU12=5 且提升其垂直分量，AU14=2.2，AU17=1.8，AU25=2.5 并补偿中性闭唇。没有全局放大滑杆，也没有改变 AU 的 0–1 输入定义。相关眼部组合纠正随对应 AU 增益调整。

## 同输入验证数字

最大位移均取真实加载后的 Head 网格、相对该版本中性基形测量，并除以头宽；这不是对表情主观强度的评分。

| 操作                    |                             修复前 |                                          最终修复后 |
| ----------------------- | ---------------------------------: | --------------------------------------------------: |
| AU12 25%                |                          0.149393% |                                           0.979685% |
| AU12 50%                |                          0.298786% |                                           1.959370% |
| AU12 75%                |                          0.448180% |                                           2.939054% |
| AU12 100%               |                          0.597573% |                                           3.918739% |
| AU4 100%                |                          1.397212% |                                           2.095817% |
| AU5 100%                |                          1.084772% |                                           1.084772% |
| AU26 100%               |                          7.355282% |                                           7.355282% |
| AU43 100%，两眼闭合     |                          4.110170% |                                           4.110170% |
| AU24 100%               |      1.598548%，有延伸到脸颊的尖缝 |         0.879201%，中性已部分闭合，作用范围收回嘴唇 |
| AU25 100%               |                          0.565073% |                                           2.041405% |
| 表演→含笑/抿唇/下颌下落 |                   只有描述，未驱动 |                     分别到达 AU12_B/AU24_B/AU26_B=1 |
| 表演→四向视线           |                             未驱动 |  水平 ±25°、垂直 ±18°，按强度线性变化，转轴位置不变 |
| 重置                    | 新增快捷状态可能残留，需要一并修正 | UI 重置和工作区 resetAll 均清权重、恢复眼球中性朝向 |

最终版本在隔离 Electron 中完成 44 张常规截图、12 张口部截图、36 张表演参数截图，共 **92 张**。已打开检查主要正面、侧面、闭眼、张嘴、组合笑容、闭唇与视线图；没有把“截图存在”直接当成艺术验收。完整原始采集位于 `.tmp/m14/facs-diagnosis/visual-baseline/release-{full,mouth,metadata}/`。

留档证据：

- [程序测量与权重](facs-manual-repair/app-verification.json)
- [资源完整性、贴图与坐标核对](facs-manual-repair/artifact-verification.json)
- [旧 AU12 100%](facs-manual-repair/before-au12-100.png) / [新 AU12 100%](facs-manual-repair/after-au12-100.png)
- [旧闭唇](facs-manual-repair/before-au24-100.png) / [新闭唇](facs-manual-repair/after-au24-100.png)
- [旧侧面](facs-manual-repair/before-neutral-side.png) / [新侧面](facs-manual-repair/after-neutral-side.png)
- [新视线](facs-manual-repair/after-gaze-left.png) / [口腔遮蔽修复后](facs-manual-repair/after-mouth-occlusion.png)

## 测试与执行环境

| 检查                                   | 结果                                                                           |
| -------------------------------------- | ------------------------------------------------------------------------------ |
| Desktop 全量 Vitest，包含全部 renderer | 最终 267 文件、2799 测试通过                                                   |
| IPC contracts Vitest                   | 8 文件、74 测试通过                                                            |
| Desktop / IPC contracts typecheck      | 均通过                                                                         |
| Main / Renderer Vite production build  | 均通过                                                                         |
| 改动 TypeScript 文件 ESLint / 格式检查 | 通过                                                                           |
| Python 语法 / Node 脚本语法            | 通过                                                                           |
| 实际打包资源复制、校验拒绝路径         | 回归测试通过                                                                   |
| GLB 原始导出→压缩产物                  | 150 个 POSITION accessor 完全一致；10 张保留贴图逐字节一致；132 目标名顺序一致 |

红绿验证：新增真实 AO 测试在旧白色可见通道上失败，修复后通过；真实转轴测试检出首轮错误的 90° 轴，最终资源通过；阶段静音和 resetAll 先添加回归并确认失败后修正。

首次全量运行 12 项失败，均为 H3 依赖解压脚本子进程找不到 `Get-FileHash`；设置正确 `PSModulePath` 后重跑通过。当前共享 `better-sqlite3` 保持 Electron ABI 130，Node ABI 137 测试使用隔离绑定，没有切换正在使用的共享 native 文件：

```powershell
# 工作树根目录，当前机器已有该隔离绑定
$env:NODE_OPTIONS='--require=D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026/.tmp/m14/node-sqlite-binding.cjs'
$env:PSModulePath="$env:WINDIR\System32\WindowsPowerShell\v1.0\Modules"
Push-Location apps/desktop
node ../../node_modules/vitest/vitest.mjs run
Pop-Location
node node_modules/typescript/bin/tsc --noEmit -p apps/desktop/tsconfig.json
Push-Location packages/ipc-contracts
node ../../node_modules/vitest/vitest.mjs run
node ../../node_modules/typescript/bin/tsc --noEmit
Pop-Location
```

隔离绑定加载器只将 ABI 137 的 `better_sqlite3.node` 定向至 `.tmp/m14/node-native/build/Release/better_sqlite3.node`。新环境可按项目通常流程准备 native 依赖；本轮没有下载或重建共享依赖。

未执行完整分发包构建：该流程会切换、恢复共享 SQLite ABI，本轮使用真实资源复制边界测试与现有打包布局测试验证修改部分。没有声称完整安装包已人工运行。历史 `database-entry-core` 的可选 `CF01_PRODUCTION_GLB` 检查针对保留的 v1 sealed 资源及其 `FINAL_VALIDATION.json`，没有把旧艺术验收改写成新版验收，也没有修改该包。

## 模型版本与继续修改

最终 GLB：54,433,316 字节，SHA256 `4a139962b153bb2584ab2c97c62cf4fdf1532e92a7fff286ef1cc77c39ebd599`。新规则 SHA256 `7a997ae44811856a2b81f809d67a51fc3e5b9df2f2d2e5f36a416b15ec0c967f`。

可继续编辑的 Blender 工程：`D:/hairuibo-3d-assets/facs-head/manual-authoring-v2/20261103/CF01_Authoring_v2.blend`；同目录保留最终 GLB、校准指标。工程 SHA256 `37fa99b23a92a4591e1013c17176d804007dfb7e6fdd3c139b24f106ee749b06`。

原 `production/CF01_FACS_ART_HEAD.blend` SHA `88525a053539c4ad26868f0f8d076f9f4dab9d947f61f5c33d39aa5a20550623`、原 GLB SHA `0d5f6e667df482b7fef6697a91a452c354d5e972dbd27ba81debb6551b26cf03` 在修改前后保持一致。未覆盖保留源模型或 FBX。生成脚本保留原材质和 UV；重新导出不依赖外部付费插件。

重建示例，在工作树根目录运行，输出使用新目录：

```powershell
& D:/blender/blender.exe --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/facs/repair-cf01-authoring.py -- --source D:/hairuibo-3d-assets/facs-head/production/CF01_FACS_ART_HEAD.blend --out .tmp/m14/facs-rebuild --skip-renders
node scripts/facs/compact-cf01-gltf.mjs .tmp/m14/facs-rebuild/CF01_Authoring_v2_raw.glb .tmp/m14/facs-rebuild/CF01_Authoring_v2.glb D:/hairuibo-3d-assets/facs-head/production/CF01_FACS_ART_HEAD_Production.glb
```

去掉 `--skip-renders` 可生成相机一致的诊断图。压缩仅清除长度不大于 1e-4 的 morph 法线差量，单个单位权重约低于 0.006°；不改位置。为避免把 Blender 的 8K 原图重复重编码进包，恢复原 GLB 中已压缩的同名贴图字节。

日后修改形变可直接编辑新 `.blend`，或修改生成脚本参数后从保留源重新生成；前者须单独导出，不要再运行只接受原始 SHA 的生成脚本覆盖手修结果。每次新资源均需同步 IPC 的 GLB SHA、主进程规则 SHA、打包脚本两个 SHA 及 sidecar 资源身份，重跑真实资源测试、口腔颜色和转轴验证。不要为了接受不同模型而直接移除完整性校验。

## 下一阶段接口与当前限制

两种方向复用同一表情数据，不另建一套 AU 真值：

- 编辑数据入口：`apps/desktop/src/renderer/facs/authoring/draft-model.ts` 的 `ExpressionDraft`。
- 持久化/IPC：`packages/ipc-contracts/src/expression-authoring.ts` 的 `ExpressionDraftContentDto`、AU、阶段与 performance DTO。
- 预览入口：`buildFacialPreviewState()` → `FacsRuntimeController.applyFacialState()`；单 AU 与独立左右值已有 `setAU` / `setAUSide`。
- FACS → 图片：后续适配器读取选定阶段、0–1 强度、左右值、表演状态、资产 revision，形成生成约束。需同时考虑快捷表演状态，不能只读显式 AU 列表。
- 图片 → FACS：后续拟合器产出同一 draft，附带相机/姿态/置信度及资产 revision，先预览再由用户确认保存。本轮未增加拟合按钮或模拟结果。

当前默认中性嘴形仍轻微分开；舌头与口腔内部继承原源的简化形状，遮蔽修复不等于重新雕刻口腔。眨眼方式/频率、注视目标、回避、自定义方向、颤抖和下颌偏移目前只保存描述；闭眼可用已有 AU43/45/46 操作。

独立审查也发现原资源其他 AU 的左右/双侧雕塑存在历史不一致，例如 AU6、15、16、18、20、22、26、27、39；本轮修复放大时直接受影响的异常 AU25_R，其余不做未经艺术验证的批量镜像或自动重雕。后续完整表情复刻前，应逐 AU、单侧和复合姿态建立艺术验收与拟合标定。本轮不能据结构测试宣称这部分已经完成。

## 用户人工复核步骤

1. 打开更新后的程序，进入 **数据库 → FACS 系统 → 3D 编辑**，新建临时表情。既有窗口缓存模型时需重新进入编辑页或重启。
2. 空 AU 时旋转侧面，检查眼球与眼睑、牙齿和嘴唇距离；使用“重置视角”恢复相机。
3. 加入 **AU12 嘴角上扬**，依次设 0/25/50/75/100%，应看到逐步增强的笑容；可再加 AU6，AU26 从 0 缓慢增加，检查复合笑容。
4. 单独测试 **AU24 双唇压紧**与 **AU25 嘴唇分开**，检查闭合、分开与口角；AU25 再比较左侧、右侧和双侧，右侧不应出现旧异常拉扯。
5. **AU26** 张嘴、**AU43** 闭眼，确认牙齿/舌头跟随和眼睑闭合。口腔应比旧版明显更暗，但仍需主观判断其简化形状是否满足用途。
6. 移除显式 AU，进入 **表情信息 → 表演**：嘴唇选择“含笑/抿唇”，下颌选择“下落”，强度 100%；模型应即时变化。
7. 视线选择左右、上下，强度 0→100%；左右按角色自身左右定义，眼球应绕自身中心转动。点顶部“重置”，确认眼球和嘴部都恢复。
8. 复核满意后再保存有意义的表情；测试截图没有向用户真实表情库写入记录。图片拟合另行设计。
