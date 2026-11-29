# FACS Phase 2：下颌投影、颈部过渡和材质 Hotfix

> 后续修订：本文的 AU26 局部刚体皮肤块和 20.755 mm 下移已被用户否决并替换。当前实现与验证见 [AU26 宽域变形 Hotfix](M14_FACS_AU26_WIDE_FIELD_HOTFIX_20261106.md)。本文保留为历史基线。

日期：2026-11-06。工作树：`D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026`，分支 `integration/m14`。
基线提交：`36fbf53d035465ed89cd62fdd2d3c141dc12051e`。本轮修改尚未提交；没有推送、合并或打标签。

## 当前结果与边界

最新要求是保留下巴原有投影长度，以垂直下移为主，净后移不得超过下移的 10%～15%。已用 **12%** 的约束替换此前过强的纯旋转后退。

参考重建候选在 AU26=100% 时，下巴标记点下移 **20.755 mm**、后移 **2.491 mm**。AU27=100% 时分别为 **24.026 / 2.883 mm**。颏部保持刚体位移；不对颏部做 Z 缩放。候选下颌两侧 **1,530** 个三角面、颈部 **1,730** 个三角面的方向反转数均为 **0**。这属于指定区域的方向检查，不代表全模型自交已得到数学证明。

本次是运行时修复。整个“参考照片 1:1 复刻”的长期目标仍未完成；眼睑闭合、头发、侧脸色块和一些表情形体仍需继续处理。运行测试不等于真人相似度验收。

## 补丁与文件入口

- [完整运行时补丁](facs-phase2-hotfix-20261106/facs-runtime-phase2.patch)：69,816 字节，SHA-256 `c4edfba94abe569075ba6ccd4aa931b52d583180ad7b51cb050f47da37f3134f`。
- [补丁应用验证](facs-phase2-hotfix-20261106/patch-validation.json)：已在基线 HEAD 的临时文件副本执行 `git apply --check` 和实际应用，12 个文件逐一与工作区内容比对一致。
- [完整数值证据](facs-phase2-hotfix-20261106/verification.json)。
- [前后截图](facs-phase2-hotfix-20261106/phase2-before-after.png)：同一候选资产、同一相机、AU26=100%，左侧修改前，右侧修改后；包括灯光/材质与运动变化。

Phase 1 尚未提交，因此补丁是相对上述 HEAD 的完整集成补丁，包含 Phase 1 模块与最终 Hotfix。**当前工作区已应用这些修改，不要再次套用补丁。** 它供干净基线重建或代码审查使用，不包含模型二进制、用户资料和凭据。

| 文件（相对工作树）                                          | 责任                                                                  |
| ----------------------------------------------------------- | --------------------------------------------------------------------- |
| `apps/desktop/src/renderer/facs/facial-deformation.ts`      | 枢轴、刚体颏部位移、下颌/上下唇语义权重、颈部衰减、切向平滑、最终法线 |
| `apps/desktop/src/renderer/facs/facial-response.ts`         | AU12→AU6/AU7 联动矩阵、显式值/静音优先、确定性微不对称                |
| `apps/desktop/src/renderer/facs/facs-runtime-controller.ts` | 唯一 Morph 写入者、有效 AU 状态、变形与材质激活调用、卸载复原         |
| `apps/desktop/src/renderer/facs/portrait-materials.ts`      | 皮肤、内唇、泪阜、眼球和口腔材质；动态微法线与腔体遮蔽                |
| `apps/desktop/src/renderer/facs/head-preview-controller.ts` | 主光/补光/轮廓光、阴影、场景与渲染生命周期                            |
| `apps/desktop/src/renderer/facs/head-preview-runtime.ts`    | WebGLRenderer、PCF 阴影、反射环境、材质配置与释放                     |
| `apps/desktop/src/renderer/facs/HeadPreview.tsx`            | 自然联动与锁定对称开关                                                |
| 相邻 `*.test.ts` 与 `ui-contract/workspace.test.ts`         | 真实 GLB、投影、刚性、映射、材质、保存精度与复位验证                  |

离线模型构建入口仍是 `scripts/facs/metahuman/bake-facs-morphs.py`：它由关节变换和蒙皮权重烘焙 Morph。问题并不是该脚本单纯下移顶点，而是运行时原先只线性混合烘焙端点，且后续放大的纯枢轴旋转让颏部后退过多。

## 具体原因与最终公式

### 1. 下巴投影与下唇

此前把 AU26 放大到 20° 的纯旋转，且下唇/两侧下颌权重小于下巴尖。其后果是颏部退得太多、下唇相对前突、软硬组织交界产生凹槽。一个被拒绝的中间版本在颈部检查区记录过 **20** 个方向反转三角面，证据为 `.tmp/m14/facs-diagnosis/visual-baseline/mh-phase2-jaw-block-v2/report.json`。

坐标统一为 glTF 局部空间：米，`+Y` 向上、`+Z` 向前。当前可调角色参数：

```ts
jawPivot: [0, -0.02, -0.06];
chinAnchor: [0, -0.106, 0.01];
jaw26Radians: (20 * Math.PI) / 180;
jaw27Radians: (25 * Math.PI) / 180;
jointDownSlide: 0.002;
jawMaxRetreatRatio: 0.12;
```

令 `a` 为颏部标记点、`p` 为枢轴，先计算铰链参考点：

```text
h = p + Rx(theta) * (a - p)
u = clamp(theta / theta26, 0, 1.25)
down = max(0, a.y - h.y) + 0.002 * u
D = (0, -down, -0.12 * down)
v_final = v_without_old_jaw_morph + w_jaw * D
```

`D.z - (h.z-a.z)` 即抵消过度后退所需的前向滑动补偿。最终采用共享位移向量驱动刚体颏部和下牙弓，以保持原有体积和下巴前表面方向。这是按角色投影要求设计的可调运动约束，不再把完整 20° Pitch 生硬施加到颏部前表面。

下颌体横向权重平台扩大到左右 **55 mm**，至 **85 mm** 宽羽化。中央颏部和下唇核心保持满权重。上下唇接触区在中性状态下几乎重合，因此用原始 `AU25_B` 的正/负 Y 位移识别上下唇，而不是仅按位置切割。

原有 AU26/AU27 位移先扣除，再应用最终刚体位移；不会叠加两次张嘴。未启用 AU18/AU22 时，下唇不额外获得前向位移。嘴角轻微弹性收拢系数从 **0.15 改为 0.06**；颏部不参与该嘴角局部形变。

### 2. 颏下与颈部

```text
w_neck = 0.1 + 0.7 * clamp((y + 0.180) / 0.068, 0, 1)
```

该值在 `Y=-112 mm` 为 0.8、`Y=-180 mm` 为 0.1，并用宽 Smoothstep 与下颌体、下颈部衔接。颈部区域的后向分量随区域权重趋近于零，不再跟随大角度旋转压向颈部。

对位移场应用两次局部切向 Jacobi 平滑；每次修正受 0.4 mm 上限和区域权重限制。平滑中性网格本身会收缩体积，所以这里只平滑“本帧位移”。最终对颈部 Z 位移设置防后压下限，核心区保持原有 Z 位置。每次从中性状态重新解算，重复开合不会累计漂移。

### 3. 皮肤和打光

| 参数                  | Phase 1 后期值 |                最终值 |
| --------------------- | -------------: | --------------------: |
| 皮肤 roughness        |           0.45 |              **0.60** |
| 皮肤 clearcoat        |           0.12 |              **0.10** |
| clearcoatRoughness    |           0.38 |              **0.50** |
| specularIntensity     |           0.30 |              **0.22** |
| 主光强度              |           1.50 | **1.125（下降 25%）** |
| 口腔深处 diffuse 响应 |     无专用系数 |              **0.20** |

仅眼球（roughness 0.025、clearcoat 1）和内唇湿润条带（roughness 0.075）保留低粗糙度；泪阜为 0.22，普通皮肤覆盖面部、颈部和锁骨。原有贴图仍使用原 UV；新增的是分区材质和动态微法线。SSS 使用薄组织包裹/背光近似，没有把皮肤改成透明玻璃。

### 4. 口腔与上门牙

腔体遮蔽权重 `c` 从前门牙位置平滑过渡至口腔深部：

```glsl
diffuseResponse = mix(1.0, 0.20, c);
directDiffuse *= diffuseResponse;
indirectDiffuse *= diffuseResponse;
directSpecular *= 1.0 - c;
indirectSpecular *= 1.0 - c;
```

合并牙齿/舌头/牙龈网格的 clearcoat 设为 0，roughness 0.72；前门牙不被统一涂黑。上门牙底边由实际不随下颌运动的前牙顶点识别，上唇使用独立保护与限幅抬升，使参考候选的纯张嘴显露量约为 **1.75 mm**。

当前安装的旧 CF01 头部已有不同的中性唇齿关系，其同一测量值为 **4.87 mm**；本修复没有强行把旧头上唇向下压到 1.8 mm。参考候选与旧正式头的基础形体统一仍属于后续模型替换工作。

### 5. 法线与 GPU 混合

法线从最终变形位置调用 `computeVertexNormals()` 重算。原始 Morph position 数据保持只读，仅把非线性修正写入渲染副本的基础位置：

```text
GPU = (rest + desired - linearPose) + sum(originalMorph * weight) = desired
```

去除渲染副本中的旧 Morph normal 和旧 tangent，避免重复混合法线；PBR 切线框架从最终位置/UV 导数推导。新资源由预览实例负责释放，卸载后恢复原几何。API 依据安装的 Three.js **0.180.0** 核查；参考 [BufferGeometry 文档](https://threejs.org/docs/pages/BufferGeometry.html) 和 [MeshPhysicalMaterial 文档](https://archive.threejs.org/docs/api/en/materials/MeshPhysicalMaterial.html)。

## 验证结果

| 检查                                                   | 结果                                  |
| ------------------------------------------------------ | ------------------------------------- |
| `pnpm --dir apps/desktop exec vitest run src/renderer` | **150 文件、1,785 测试通过；62.47 s** |
| `pnpm --dir apps/desktop typecheck`                    | **通过**                              |
| 候选真实 GLB 运行时套件                                | **53 测试通过；9.72 s**               |
| `pnpm --dir apps/desktop build:renderer`               | **通过**                              |
| 补丁应用与源码回比                                     | **12 文件一致**                       |
| `git diff --check`                                     | **通过**                              |

只有桌面包代码变更；脚本与文档不是额外 TypeScript 包。日志保存在本报告同名附件目录。已有的重复 `testTimeout`、React 测试 `act` 提示和打包体积提示仍会出现，没有造成失败。

真实 GLB 测试包含：原始 31 AU/46 corrective 映射、独立侧输入连续性、刚性下牙弓、4 个颏部采样点间距离保持（变化小于 0.01 mm）、25/50/75/100% 的后退比例限制、颈区方向检查、反复复位、显式零值和静音优先。经典映射/数据库测试关闭自动联动来隔离持久化精度；自然联动另有真实网格测试，没有靠关闭功能绕过其验证。

隔离 Electron 结果：

| 输入（百分比）                 |   下巴下移 / 后移 | 后移÷下移 |             上门牙显露 | 颈区反向面 |
| ------------------------------ | ----------------: | --------: | ---------------------: | ---------: |
| 候选 AU26=100                  | 20.755 / 2.491 mm |     0.120 |               1.749 mm |  0 / 1,730 |
| 候选 AU27=100                  | 24.026 / 2.883 mm |     0.120 |               1.746 mm |  0 / 1,730 |
| 候选 AU12=75、AU26=60、AU25=20 | 12.279 / 0.811 mm |     0.066 | 4.456 mm（含显式分唇） |  0 / 1,730 |
| 当前正式头 AU26=100            | 20.755 / 2.491 mm |     0.120 | 4.869 mm（旧唇齿关系） |          0 |

最终 AU26 候选两侧下颌 1,530 面和旧正式头两侧下颌 1,845 面均为 0 个方向反转。上述全部最终捕获均无浏览器错误。纯 AU26 候选嘴裂宽/高约 **43.98 / 21.17 mm**，比值 **2.08**；唇部采样没有额外前突。

参考候选 AU26 的 CPU 解算单次记录 14.6 ms，12 次同步 GPU 渲染的中位数 6.75 ms。它们是分开测量的局部耗时，不是端到端帧率承诺。

测试均使用 `.tmp/m14/electron-runtime/pd` 的隔离副本，没有修改正在使用的用户资料或窗口尺寸。截图工具曾因旧正式头使用不同头发节点名而失败；修正捕获脚本后，`mh-phase2-installed-final` 已成功。首次失败不能作为渲染成功证据。

## 模型和重现位置

参考候选：
`D:/hairuibo-3d-assets/facs-head/metahuman-multiview/20261105-r66/MH_Photo_Skin.glb`
（SHA-256 `84a38b9ed6351a32e4c4c4e76706b4a80f4c6972cd7cdf92275cea6ce3c245a6`）。
同目录的可编辑 `MH_Photo_Skin.blend` SHA-256 为
`6ce7f609a3b5d7f723ddbce7b844a3e99a4f73cdd0cebb0000b3bb8ce81b2b60`。

正式资源未替换：`apps/desktop/resources/facs-head/CF01_FACS_ART_HEAD_Production.glb`，SHA-256 仍为
`23d13ca8b0a7320f2072918c4b2a81398b4ada265d521a9ef3593f97097663ca`。

最终截图目录：`.tmp/m14/facs-diagnosis/visual-baseline/` 下的 `mh-phase2-final-audit`、`mh-phase2-final-jaw27`、`mh-phase2-final-smile-open`、`mh-phase2-installed-final`。`final-audit` 含 ±90/±65/±35/0°、俯仰、灰模与贴图检查。顶部截图略裁到头顶，不能据此验收完整头发轮廓。

可重复运行示例（PowerShell，工作树根目录）：

```powershell
$env:NODE_OPTIONS='--require=D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026/.tmp/m14/node-sqlite-binding.cjs'
$env:FACS_REVIEW_GLB='D:/hairuibo-3d-assets/facs-head/metahuman-multiview/20261105-r66/MH_Photo_Skin.glb'
$env:FACS_AUDIT_PORTRAIT='1'
$env:FACS_AUDIT_TEMPLE='1'
$env:FACS_AUDIT_ORAL='1'
$env:FACS_AUDIT_PORTRAIT_WEIGHTS='{"AU26":100}'
node scripts/facs/metahuman/capture-candidate-review.mjs UNIQUE-NEW-LABEL
```

捕获脚本通过测试入口替换返回的候选字节，不测试候选的正式可信安装流程。

## 用户在程序中的复核步骤

1. 打开数据库 → 表情库 → FACS 3D，重置所有 AU。
2. 单独将 AU26 依次设为 25、50、75、100%，旋转到两侧斜侧面和正侧面。下巴应以下移为主，保持原有长度；下唇应随整个下颌移动。
3. 回到正面确认嘴裂呈横向开口、口腔深处暗、上牙弓可见；再从下方查看颏下与上颈部是否出现硬折角。
4. 重复 AU26 0→100→0 三次，确认面部与颈部复位不漂移。
5. 测试 AU27=100%，再测试 AU12=75%、AU26=60%、AU25=20%。显式 AU25/AU10 会改变露齿量，不应沿用纯张嘴的 1.8 mm 判定。
6. 分别关闭“自然联动”、开启“锁定对称”，检查笑容眼部联动与微差是否按开关改变；输入和保存的 AU 数值不应被自动联动改写。

默认启动仍为 `pnpm native:ensure-electron`，然后 `pnpm --dir apps/desktop exec electron .`。本次没有启动或改写用户正在运行的正式会话。
