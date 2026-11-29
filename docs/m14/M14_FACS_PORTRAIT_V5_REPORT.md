# M14 FACS 外观优化与短黑发 v5

2026-11-04，`integration/m14`，工作树 `D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026`。

用户在 v4 复核后反馈“这个人太丑了，优化一下吧”，并明确选择“参考照那样的自然短黑发”。本轮已实际调整面部几何、皮肤材质参数，并将可编辑的短黑发网格装入程序。没有将离线渲染图替代程序中的模型。

实现提交见本报告末尾的提交记录；仅本地提交，未推送、合并或打标签。v4 的口腔与比例修复记录另见 `M14_FACS_REFERENCE_V4_REPORT.md`。

## 修改内容

- 在 v4 基础上调整眼睑静息开度、眉弓高度和前后位置，降低鼻梁投影，适度增加面颊宽度、收整下颌并减轻唇部厚重感；保留完全闭眼端点和眼睑/AU 组合修正。
- 皮肤法线强度由 0.20 改为 0.14，Specular IOR Level 改为 0.32。原始皮肤色图仍保留，没有声称已去除原图中的色斑或改变为参考人物的身份贴图。
- 新增独立的 `GEO-Hair-Scalp` 和 `GEO-Hair-Strands`。最终为 15,669 根短发、188,028 个发丝顶点、141,021 个发丝四边形；根部密度和透明度渐变，顶部向前侧倾，黑发采用较低高光。发丝是可导出的网格，不依赖 Blender 粒子系统。
- 头发避开眉眼活动区域，没有绑定到面部 AU；面部 132 个形变目标和 46 个修正驱动保留。
- 没有修改产品窗口大小、缩放设置或原有 profile。复核窗口标题为“FACS 亚洲中性短黑发 · 复核副本”，与旧窗口区分。

本轮文件：

| 文件                                                                 | 修改                                                      |
| -------------------------------------------------------------------- | --------------------------------------------------------- |
| `scripts/facs/refine-cf01-portrait.py`                               | 从受 SHA 保护的 v4 工程生成可编辑的 v5 面部               |
| `scripts/facs/add-cf01-short-hair.py`                                | 从 v5 面部生成短发、保存工程并导出 GLB；固定随机种子 1045 |
| `apps/desktop/resources/facs-head/CF01_FACS_ART_HEAD_Production.glb` | 安装新版真实模型                                          |
| `apps/desktop/resources/facs-head/correctives.json`                  | 新资源版本和哈希                                          |
| `packages/ipc-contracts/src/facs-runtime.ts`                         | 运行资源 SHA                                              |
| `apps/desktop/src/main/ipc/production-head.ts`                       | 修正规则 SHA                                              |
| `apps/desktop/scripts/package-desktop.cjs`                           | 打包资源及规则 SHA                                        |
| `apps/desktop/src/main/ipc/production-head.test.ts`                  | 真实资源大小断言                                          |
| `apps/desktop/src/renderer/facs/facs-runtime-controller.test.ts`     | 新增实际加载的短发、发际线 RGBA 及无面部形变绑定回归测试  |
| `docs/m14/facs-portrait-v5/`                                         | 实际程序截图、离线对照及数值证据                          |

## 实际遇到并修复的问题

**发际线硬、头发泛灰。** 第一候选的头皮边界直接沿源三角形截断，产生锯齿；默认介电高光使黑色细发呈灰白。候选图保存在 `facs-portrait-v5/rejected-hairline.png`。最终加入发根密度过渡和 RGBA 透明过渡，降低发丝高光，不更改照明来掩盖边界。

**首个导出超限。** 24,000 根候选的紧凑 GLB 为 70,253,376 bytes，超过现有读取上限 67,108,864 bytes，读取失败，运行测试 49 项因此跳过。减少发丝和纵向分段后，最终为 **62,892,564 bytes（约 59.98 MiB）**，现有资源边界读取通过，没有提高上限。

**透明过渡在 glTF 导出时丢失。** 中间版本在 Blender 中正常，但真实 Three 加载后没有 `color` 属性。检查本机 Blender 5.2 导出器 `primitive_extract.py` 发现它不处理仅识别到顶点 alpha 的材质图；常量颜色乘法也未被识别为顶点色。最终将颜色和 alpha 直接连接同一 RGBA 顶点色，导出 `COLOR_0`。测试验证 4 通道、最小 alpha < 0.1、最大 alpha=1，以及透明材质实际存在。这修复了程序中的发际线，而不只是离线图。

## 验证结果

| 检查                                                  | 结果                                                           |
| ----------------------------------------------------- | -------------------------------------------------------------- |
| 新短发回归测试对旧 v4                                 | 1 失败、48 跳过；旧模型没有短发节点                            |
| 导出通道中间版本                                      | 48 通过、1 失败；缺失发际线顶点颜色                            |
| 最终真实 GLB FACS 运行测试                            | 49/49 通过                                                     |
| 完整桌面测试，包含 renderer                           | **267 个文件、2805 项全部通过**；14:57:05 开始，126.99 秒      |
| IPC contracts 测试                                    | **8 个文件、74 项全部通过**                                    |
| 两个修改包 typecheck                                  | 均通过                                                         |
| 桌面 main / renderer 构建                             | 均通过；4.58 秒 / 4.39 秒                                      |
| 修改的 TS 文件 ESLint、Python 语法及 Blender 实际执行 | 通过                                                           |
| 差异空白检查与提交时全仓格式检查                      | 通过                                                           |
| 完整安装包与签名                                      | 未运行；本轮验证开发构建、真实 Electron 及已有资源打包边界测试 |

测试仍会输出仓库已有的重复 `testTimeout` 配置警告，renderer 构建仍有大 chunk 提示；本轮未更改这些配置。Node 测试仍使用隔离 SQLite ABI 预加载和进程级 Windows PowerShell 模块路径，方法见 v4 报告，没有切换用户程序正在使用的原生模块。

实际 Electron 检查了 **11 个状态、44 张截图**，包括无表情、AU12 的 0/25/50/75/100、皱眉、提上睑、张嘴、闭眼及组合表情。资源 SHA 与安装资源一致；微笑最大顶点位移随输入逐级增加。证据为 `facs-portrait-v5/runtime-summary.json`。人工查看了正面、侧面和闭眼截图，确认头发实际存在、边缘透明过渡保留，眼睑可合拢。

源工程与资源保全：

- 10 张原始贴图逐字节保留；头部 UV、多边形拓扑不变。
- 源头部仍为 53,487 顶点、132 个形变、46 个启用驱动；所有形变坐标有限。
- 固定源三角形最小面积比 0.54410，退化三角形为 0；不等于验证了所有表情组合的全局自交。
- 紧凑导出保留全部 155 个 POSITION accessor，包括新增头发。
- AU25 左右合成残差为头宽的 0.00001418%。
- 嘴宽／瞳距约 0.86523，眼到嘴／瞳距约 1.17343，唇厚／嘴宽由 v4 的 0.31656 调整为 0.28904；只作为局部几何记录，不代表相似度分数。

## 可编辑工程与复现

最终短发目录为 **`D:/hairuibo-3d-assets/facs-head/short-hair-v5/20261104-r4/`**，不要使用前面的超限或缺少顶点色候选。

| 文件                                      | SHA-256                                                            |
| ----------------------------------------- | ------------------------------------------------------------------ |
| `CF01_ShortHair_v5.blend`                 | `b1a8a0752ccb4577ecb58e3da848086dbbf9957c25b6f6de3464fd143928bd6c` |
| `CF01_ShortHair_v5.glb`（与程序资源相同） | `7dad26838a005d9f79465adc3a0e87c095f5f8d916cdfa17ecce356969f84798` |
| 程序 `correctives.json`                   | `1b4f102b69645b2b86a53c00fc0c143564db169b607649dc7bc284f284478700` |

另有无发的可编辑中间工程：`D:/hairuibo-3d-assets/facs-head/portrait-v5/20261104/CF01_Portrait_v5.blend`。所有 `.blend` 保留在上述本地目录，不在 Git 中；交接时须连同目录保留。原 v4 与最初扫描工程未覆盖。

在工作树根目录运行，选择新的输出目录：

```powershell
& D:/blender/blender.exe --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/facs/refine-cf01-portrait.py -- --source D:/hairuibo-3d-assets/facs-head/reference-v4/20261104-r2/CF01_Reference_v4.blend --out D:/hairuibo-3d-assets/facs-head/portrait-v5/rebuild
& D:/blender/blender.exe --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/facs/add-cf01-short-hair.py -- --source D:/hairuibo-3d-assets/facs-head/portrait-v5/rebuild/CF01_Portrait_v5.blend --out D:/hairuibo-3d-assets/facs-head/short-hair-v5/rebuild
node scripts/facs/compact-cf01-gltf.mjs D:/hairuibo-3d-assets/facs-head/short-hair-v5/rebuild/CF01_ShortHair_v5_raw.glb D:/hairuibo-3d-assets/facs-head/short-hair-v5/rebuild/CF01_ShortHair_v5.glb D:/hairuibo-3d-assets/facs-head/production/CF01_FACS_ART_HEAD_Production.glb
```

随后按 v4 报告的 `verify-cf01-source-artifact.mjs` 方法核验，父工程填 v4，最终工程填新短发 `.blend`；检查文件小于 64 MiB，并同步资源与规则哈希后才能安装。重新导出的 SHA 可能因元数据不同而变化。面部脚本只能从指定 v4 开始，不能反复作用于 v5；头发脚本要求无发 v5，避免重复添加。

## 用户复核和剩余边界

选择标题为“FACS 亚洲中性短黑发 · 复核副本”的窗口。进入“数据库 → FACS 系统 → 3D 编辑”，观察中性脸和发际线；转到侧面检查鼻梁、下颌与耳旁头发。分别试 AU12 的 25/50/100、AU43=100、AU4 和 AU26，再重置。测试使用 profile 副本，未写入原表情库；窗口沿用应用原有默认比例。

**本轮是外观优化，没有达到照片 1:1 身份复刻。** 原扫描肤色、眼周细节和鼻唇形态仍可辨认；大张嘴时的口腔结构仍生硬。发丝在高倍放大时可见细线锯齿，实际帧率没有做独立性能基准。没有新增皮肤身份贴图、次表面散射或自动拟合。用户尚未对本轮外观作最终验收。

程序实际画面：

![实际程序中的短黑发版本](facs-portrait-v5/runtime-neutral-front-close.png)

## 提交记录

实现提交：`ff0ed7c0b69314d41747bc8628124676a3c737c8`。
