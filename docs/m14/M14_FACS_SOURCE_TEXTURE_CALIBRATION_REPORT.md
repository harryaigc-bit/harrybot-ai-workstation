# FACS 原版扫描贴图恢复与中性基形校准

日期：2026-11-04，Asia/Taipei。工作树 `D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026`，分支 `integration/m14`。没有 push、merge、tag。

实现提交：`01e218d82bc728aea3f4ffb480d1fb957c2d86c3`。本报告随后单独提交。

## 用户要求与当前验收状态

用户要求数据库 → FACS 系统 → 3D 编辑具有真人质感，先生成参考照，再对照修改；外观指定为亚洲、中性气质。随后明确指出嘴形不对，要求按照片 1:1 复刻，并否定生成贴图/投射候选，要求回到原版贴图进行修改。

**当前交付是恢复原扫描贴图后的可编辑候选，不是通过外观验收的 1:1 人像。** 新默认资源不含生成皮肤贴图或照片投射。10 张原嵌入贴图逐字节一致，原 UV 保留；修改的是中性几何、材质参数和预览。照片中的完整人物几何匹配仍未完成，不能把下述功能测试解释为真人质感或 1:1 已通过。

自动图片拟合按用户要求留待单独设计；未来 FACS → 生图和图片 → FACS 两个方向仍保留，本轮未增加拟合接口或 UI。

## 失败路线与原因

1. 生成的肤色 atlas 实际只有 **1254×1254**，不是提示中要求的 4096×4096；眉毛、唇缝、下唇边界偏移。只匹配嘴部中心不能对齐唇峰、唇缘和口角。肤色变化不能替代人物几何匹配。
2. 将闭唇/压唇形变大量加入中性基形，会压扁部分上唇。照片投射又暴露了内口腔 UV 与脸部 atlas 重叠、局部烘焙拉伸及旧打包图像重载的问题。尝试的局部 UV 重建也出现皮肤接缝，均未获采用。
3. 原预览相机围绕较低的包围球中心旋转。仅提高相机位置仍不够：缩放沿相机到目标的连线移动，目标低于眼睛时，放大会把相机拉低。现将相机和轨道中心同时设在双眼高度。
4. 原皮肤/眼球法线强度均为 1，和偏强的直接照明叠加时，表面细节过重；缺少环境反射也影响眼球质感。现使用室内环境反射、ACES 色调映射和较弱的直接光，并降低法线强度。

用户否定候选后，已撤掉生成 atlas、附加颜色 UV、照片投射以及失败的轮廓拟合代码。失败拟合没有作为应用功能提交。原图、失败 atlas 和截图的处置记录见 [reference_manifest.json](facs-photo-reference/reference_manifest.json)。失败 atlas 仅保留作调查证据，**不在默认 GLB 中**。

## 最终实现

- 在上一轮手动编辑源 `CF01_Authoring_v2.blend` 上生成新工程，原始工程只读且有 SHA 校验。保留 6 个网格、31 个规范 AU、84 个 AU 目标、2 个闭眼目标、46 个纠正目标，共 132 个头部目标。
- 中性眼睑使用原闭眼行程的 **42%**。重算剩余闭眼行程，并按 `e0*C*a + (1-e0)*C*u*a` 重基眼睑/动作组合纠正，避免闭眼终点被重复叠加。
- 不再额外消耗压唇形变来闭嘴；本轮额外压唇中性偏移为 **0**。以 **−0.18×AU26_B** 回收下颌，并带动下牙、舌头。重新补偿张嘴终点；牙齿、舌头的 AU27 补偿也使用 AU26 中性回收量。
- 参考照引导的保守轮廓修改作用于所有头部 shape key：下颌横向平缓增宽、鼻梁/鼻尖回收、颊部和内眼角调整、外眉稍降低。没有声称这些手工参数已经重建参考人物。
- 皮肤法线强度 **0.2**、眼球 **0.15**；眼球增加 **0.9** 光滑表层，表层粗糙度 **0.06**、IOR **1.376**。真实 GLB 加载测试验证该表层没有在导出时丢失。
- 相机垂直视角 **35° → 28°**；双眼枢轴存在时，相机和轨道目标保持同一眼高。其他模型使用原包围球回退。环境资源跨模型切换复用，销毁预览时释放一次。

## 改动文件

| 文件（相对工作树）                                                   | 用途                                             |
| -------------------------------------------------------------------- | ------------------------------------------------ |
| `apps/desktop/resources/facs-head/CF01_FACS_ART_HEAD_Production.glb` | 原贴图校准候选资源                               |
| 同目录 `correctives.json`                                            | 更新 revision、资源 SHA；保留 46 条乘积绑定      |
| `apps/desktop/src/renderer/facs/head-preview-controller.ts` 及测试   | 眼高相机/轨道中心、照明、环境生命周期            |
| `apps/desktop/src/renderer/facs/head-preview-runtime.ts`             | ACES、sRGB、RoomEnvironment/PMREM                |
| `apps/desktop/src/renderer/facs/facs-runtime-controller.test.ts`     | 原图同 UV 校验、真实 GLB 眼球表层校验            |
| `apps/desktop/src/main/ipc/production-head.ts` 及测试                | 规则 SHA、资源字节数校验                         |
| `apps/desktop/scripts/package-desktop.cjs`                           | 同步发行资源 SHA                                 |
| `packages/ipc-contracts/src/facs-runtime.ts`                         | 同步默认资源 SHA                                 |
| `scripts/facs/calibrate-cf01-source-texture.py`                      | 可重复运行的 Blender 校准配方，原图不改写        |
| `scripts/facs/verify-cf01-source-artifact.mjs`                       | 原贴图、原工程、目标清单及压缩前后 POSITION 校验 |
| `docs/m14/facs-photo-reference/`                                     | 参考照、失败证据、当前实际截图、机器校验结果     |

`compact-cf01-gltf.mjs` 使用原有实现，本轮最终无改动。

## 工程、资源和保护边界

可继续雕刻、修改材质和 shape key 的工程：

`D:/hairuibo-3d-assets/facs-head/source-texture-v3/20261104/CF01_SourceTexture_v3.blend`

同目录保存 `CF01_SourceTexture_v3.glb`、`calibration.json`。工程内包含原贴图，不依赖生成 atlas。

| 对象                           | SHA-256                                                            |
| ------------------------------ | ------------------------------------------------------------------ |
| 当前 GLB，**55,048,076 bytes** | `1939f0b876b1f3d54b3d20c557a4dd6768f7193a4e7344bc00ecbe584f70ef23` |
| 当前规则                       | `fdd6ab015d5aef600d14edf2e5e41e23a7d5d74d40e30ae9be6ac08e42572ee8` |
| 新可编辑工程                   | `42ebd4167d6cc8290e05f05532868eee6292fb164dfd0da17589c09860a2fe26` |
| 只读父工程 v2                  | `37fa99b23a92a4591e1013c17176d804007dfb7e6fdd3c139b24f106ee749b06` |
| 未改写原生产工程               | `88525a053539c4ad26868f0f8d076f9f4dab9d947f61f5c33d39aa5a20550623` |
| 未改写原生产 GLB               | `0d5f6e667df482b7fef6697a91a452c354d5e972dbd27ba81debb6551b26cf03` |

当前 GLB 与原生产 GLB 的 **10/10 嵌入贴图完全一致**。压缩前后 **150/150 POSITION accessor 完全一致**，头部目标清单仍为 132。压缩只丢弃不超过 `1e-4` 的微小 morph-normal 噪声。完整贴图摘要见 [artifact-verification.json](facs-photo-reference/artifact-verification.json)。

## 验证结果

所有 Electron 自动操作在独立复制的测试 profile 中进行，排除凭据/缓存、重映射复制项目路径；没有保存测试表情，没有操作当前运行的用户窗口，也没有增加用户真实版本记录。保持共享 SQLite 为 Electron ABI 130；Node 测试使用隔离 preload。

真实 Electron/WebGL 完成 **23 个状态、92 张截图**：AU 及组合 11 个、表演信息 9 个、嘴部 3 个。四向视线枢轴保持中心，重置后权重清零、眼球旋转恢复。机器记录分别是 `runtime-au-summary.json`、`runtime-metadata-summary.json`、`runtime-mouth-summary.json`。

| 同一 AU12 输入 | 实际权重 | 最大位移/头宽 |
| -------------- | -------- | ------------- |
| 0%             | 0        | 0%            |
| 25%            | .25      | 0.978086%     |
| 50%            | .5       | 1.956173%     |
| 75%            | .75      | 2.934259%     |
| 100%           | 1        | 3.912345%     |

AU24/25/26 满量程最大位移分别为 **1.278631% / 3.172443% / 8.677979%** 头宽。位移是加载后实际网格测量，不是外观评分。原 v2 中性仍露齿；当前中性截图嘴唇闭合。AU25 左右合成残差为 **0.00000633946%** 头宽，保留上一轮修复精度。

- Desktop：**267 suites / 2803 tests 通过**，包含全部 renderer 和资源打包边界测试。
- IPC contracts：**8 suites / 74 tests 通过**。
- Desktop、IPC contracts typecheck：通过。
- 修改的 TS 文件、新增资源验证脚本 ESLint：通过；仓库格式检查及提交钩子：通过。
- Main、renderer 开发构建：通过。没有制作或签名完整 Windows 安装包；本轮验证的是开发程序和已有资源打包复制测试。

## 实际对照与未解决问题

上一轮基线：[before-neutral.png](facs-photo-reference/before-neutral.png)。被用户否定的生成贴图候选：[rejected-generated-texture.png](facs-photo-reference/rejected-generated-texture.png)。当前原贴图候选：[正面](facs-photo-reference/after-neutral.png)、[侧面](facs-photo-reference/after-profile.png)、[50% 微笑](facs-photo-reference/after-smile-50.png)、[闭眼](facs-photo-reference/after-eyes-closed.png)、[满量程张嘴](facs-photo-reference/after-jaw-100.png)。

当前没有照片 1:1 通过结论。人物身份/嘴唇轮廓尚未完成可复验的整体拟合，眼周、皮肤光学和极端张嘴时的舌头/口腔造型仍需人工校准。单张正面照也不能定义侧面深度。继续工作应从保留原纹理的新工程雕刻和轮廓校验开始，不能再次用替换肤色或贴一张照片掩盖几何差异。

参考照为内置 image_gen 生成的虚构成人：[asian-neutral-reference-v1.png](facs-photo-reference/asian-neutral-reference-v1.png)；准确生成提示见 `asian-imagegen-prompt.txt`。不是现实人物照片，也没有用其替换当前皮肤纹理。

## 用户在程序中的复核步骤

已打开标题为“FACS 原扫描贴图 · 复核副本”的独立窗口，PID `21808`，加载的资源 SHA 与本报告一致，可以直接复核。该窗口使用工作树 `.tmp/m14/electron-runtime/` 下的独立复制 profile；副本内保存不会写入原项目。要在正式项目中使用当前资源，按下面第 1 步重启正式程序。

1. 先保存当前工作，再正常关闭并重开程序。旧进程缓存旧资源校验常量，仅刷新 renderer 不足以保证加载新资源。本轮没有强关旧窗口。
2. 数据库 → FACS 系统 → 3D 编辑 → 新建表情 → 重置视角。先不加 AU，检查静止嘴唇、眼睑及皮肤细节；放大时检查相机是否保持眼高。
3. AU12 分别输入 0/25/50/75/100%，检查变化连续；分别单独测试 AU24、AU25、AU26。侧别切换左/右，确认不会出现单侧撕裂。
4. AU43 100% 检查闭眼；回零后在表情信息 → 表演设置中测试嘴唇状态、下颌和四向视线。
5. 重置，确认无残留权重、视线恢复。外观重点对照上面的参考照与实际截图；若嘴形仍不符，应继续修模型，不能以测试通过作为验收。

## 重建入口

在工作树根目录运行（输出必须使用新目录）：

```powershell
& D:/blender/blender.exe --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/facs/calibrate-cf01-source-texture.py -- --source D:/hairuibo-3d-assets/facs-head/manual-authoring-v2/20261103/CF01_Authoring_v2.blend --out .tmp/m14/facs-source-rebuild
node scripts/facs/compact-cf01-gltf.mjs .tmp/m14/facs-source-rebuild/CF01_SourceTexture_v3_raw.glb .tmp/m14/facs-source-rebuild/CF01_SourceTexture_v3.glb D:/hairuibo-3d-assets/facs-head/production/CF01_FACS_ART_HEAD_Production.glb
```

验证脚本参数依次为原 GLB、raw GLB、最终 GLB、原工程、父工程、新工程、输出 JSON。替换应用资源后必须同步 IPC 资源 SHA、规则资源 SHA 和打包脚本 SHA，并重建 Main/renderer；不要只复制 GLB 后沿用旧校验值。工程允许后续手工修改；配方的源 SHA 保护应在明确采用新父工程时有意更新。
