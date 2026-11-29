# M14 FACS 嘴部、眼周及口腔材质修复记录

日期：2026-11-04。工作树：`D:\hairuibo-worktrees\hairuibo-m14-merge-batch-20261026`，分支：`integration/m14`。

实现提交：`f1f7ba04a9cc5a39da4397e81fa7f080e150dc38`。只提交到本地，未推送、合并或打标签。

本轮修复了口腔材质高光过强、静息眼睑过闭，以及嘴宽和眼到嘴距离偏离参考的问题。已安装到开发工作树，并在隔离的 Electron 副本内检查。**整体仍未达到用户要求的亚洲中性真人、照片 1:1 复刻；这是可继续编辑的修复版本，不是最终外观验收通过。**

## 背景与范围

用户反馈模型不像真人，嘴型错误、牙齿与嘴唇距离不自然、眼睛外突；此前调整贴图未达到预期，用户允许以原版扫描贴图继续修改。参考为项目中保留的虚构亚洲中性成人照片：`docs/m14/facs-photo-reference/asian-neutral-reference-v1.png`。

本轮从已恢复原扫描贴图的 v3 工程继续修改，不重新绘制贴图。图片自动拟合、表情反向生图仍按用户要求留待单独设计。提示词语言、导演内核等早先任务不属于本次 FACS 变更。

## 原因与证据

1. **口腔发灰不只是贴图颜色错误。** 原始舌头漫反射图本身为红色，UV 和图像仍在。v3 口腔顶点遮蔽压暗了漫反射，但导出材质仍使用默认强度的白色介电高光。固定相机、灯光和 AU26=100，仅关闭高光便能恢复红色；绕过遮蔽则进一步变亮。三张 A/B 证据分别为本目录下的 `facs-reference-v4/oral-original.png`、`oral-no-specular.png`、`oral-direct-diffuse.png`。最终版本保留原贴图和遮蔽，并保留较弱的高光，而非完全消除高光。
2. **中性眼睑闭合基准偏高。** v3 的静息闭合量为 0.42，产生较明显的半垂眼。本轮改为 0.24，同时重算闭眼及眼睑/AU 组合修正，保留完全闭眼端点。眼球和周围眼睑一同后移，转动枢轴随眼球移动。
3. **嘴型问题包含几何比例，而不是只换贴图。** 同一正交前视角测量显示，v3 嘴宽略大，眼到嘴的距离明显偏短。本轮调整下半脸纵向比例、嘴宽和下唇厚度。曾试过更明显的嘴宽收缩，但固定视角对照显示过窄，未采用该候选。
4. **舌头静息位置偏高。** 保留舌头随张嘴移动的原形变，降低静息高度和厚度；牙弓随嘴部位置平移。大张嘴时仍有生硬感，见剩余问题，不宣称口腔已经达到照片质量。

## 最终修改

| 文件                                                                 | 用途                                                              |
| -------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `scripts/facs/refine-cf01-reference.py`                              | 从受哈希保护的 v3 工程生成 v4；几何、眼睑修正、口腔材质及导出配方 |
| `scripts/facs/measure-cf01-reference.py`                             | 只读对比固定相机下的可见唇部标记、拓扑、UV 和形变有效性           |
| `apps/desktop/resources/facs-head/CF01_FACS_ART_HEAD_Production.glb` | 最终运行资源                                                      |
| `apps/desktop/resources/facs-head/correctives.json`                  | 资源版本及哈希；46 条修正规则保留                                 |
| `packages/ipc-contracts/src/facs-runtime.ts`                         | 运行资源哈希绑定                                                  |
| `apps/desktop/src/main/ipc/production-head.ts`                       | 修正规则文件哈希绑定                                              |
| `apps/desktop/scripts/package-desktop.cjs`                           | 打包资源完整性校验                                                |
| `apps/desktop/src/main/ipc/production-head.test.ts`                  | 更新真实资源字节数断言                                            |
| `apps/desktop/src/renderer/facs/facs-runtime-controller.test.ts`     | 真实 GLB 经 Three 加载后的口腔高光回归测试                        |
| `docs/m14/facs-reference-v4/`                                        | 固定视角、材质 A/B、真实程序截图和数值证据                        |

具体参数见 `facs-reference-v4/recipe.json`。嘴宽局部系数为 0.984，眼球及眼睑局部后移 0.00022（工程坐标）；舌头高度系数 0.65，再下移 0.0009，牙弓额外下移 0.00035。上述数值是该模型的坐标单位，不应直接解释为毫米。

口腔 Principled 的 Specular IOR Level：舌头 0.035、牙齿 0.08；导出后 `KHR_materials_specular.specularFactor` 分别为 0.07、0.16。实际 Three 加载结果保留这些参数及纹理、顶点颜色。

## 数值验证与边界

固定 900×1000 正交前视图，先在 v3 的可见唇部边界手动选点，射线落到模型表面，再在 v4 重投影相同顶点。参考照片为 1312×1199，人工记录瞳孔和嘴角像素。完整选点、顶点编号及原始数值见 `facs-reference-v4/measurements.json`。

| 指标                   |      v3 |      v4 | 参考照片估计 |
| ---------------------- | ------: | ------: | -----------: |
| 嘴宽／瞳距             | 0.87913 | 0.86525 |      0.86498 |
| 瞳孔水平线到嘴缝／瞳距 | 0.96199 | 1.17090 |      1.16245 |
| 唇厚／嘴宽             | 0.23869 | 0.31656 | 未作精确标注 |
| 中性闭眼基准           |    0.42 |    0.24 |       不适用 |

这是局部二维比例核对，不是身份相似度或“复刻百分比”。人工选点存在误差，照片的透视与正交渲染也不同；单张照片不能约束后脑、侧面深度或全部表情。

资源与工程检查：

- 原始 10 张内嵌贴图与保留的生产源逐字节一致。
- Head 仍为 53,487 个源顶点、106,752 个固定源三角形；多边形拓扑与皮肤 UV 不变。
- 132 个形变目标、46 个启用的修正驱动保留；所有形变坐标有限。
- 固定源三角形的最小面积比为 0.61393；修改前后退化三角形均为 0。该检查不等于对所有组合表情进行全局自交检测。
- 原始导出到紧凑 GLB 的 150 个 POSITION accessor 逐字节一致；体积优化没有重写位置数据。
- AU25 左右合成与双侧残差为头宽的 0.00001418%，低于验证阈值 0.0001%。审计 JSON 中的 before=2.13035% 对应更早的原生产源，不是本轮 v3 基线，不能将它算成本轮新增改善。

## 实际程序与测试

全部实际程序检查使用复制的 profile，排除 credentials、缓存和日志，并重映射副本内的项目路径；没有在用户正在使用的 profile 内保存测试表情。测试后的截图不是用户数据的新版本。

最终资源进行了 23 个状态、92 张截图的 Electron 检查：中性、AU12 的 0/25/50/75/100、AU4、AU5、AU26、AU43、AU6+AU12+AU26，额外 AU24/25/26，以及“表情信息”入口的微笑、抿嘴、张嘴、四向视线和重置。`facs-reference-v4/runtime-summary.json` 保留时间、资源哈希、实际权重、顶点位移和眼球节点读数。

- AU12 强度 0/25/50/75/100，对应最大顶点位移占头宽 0/1.09890/2.19779/3.29669/4.39559%，逐级增加。
- AU24、AU25、AU26 均产生非零实际顶点位移。
- 四向视线的最大眼球中心漂移为 6.19×10⁻⁹ 工程单位；重置恢复中性权重和眼球节点。
- 人工查看实际程序中性、闭眼、张嘴和组合截图：闭眼合拢、舌头红色恢复。大张嘴的形态和整体真人质感仍未验收通过。

| 检查                                            | 结果                                                                           |
| ----------------------------------------------- | ------------------------------------------------------------------------------ |
| 新口腔材质回归测试对 v3                         | 1 失败、47 跳过；实际加载为默认高光的 MeshStandardMaterial，未满足口腔高光约束 |
| `pnpm --dir apps/desktop test`，最终资源        | 267 个文件、2804 项全通过；2026-11-04 14:05:25 开始，119.19 秒                 |
| `pnpm --dir packages/ipc-contracts test`        | 8 个文件、74 项全通过；1.37 秒                                                 |
| 两个修改包各自 `typecheck`                      | 均退出 0                                                                       |
| 桌面 `build:main` / `build:renderer`            | 均通过；renderer 仍提示部分 chunk 大于 500 kB                                  |
| 修改的 TS 文件 ESLint                           | 通过                                                                           |
| Python 语法编译、只读 Blender 测量脚本          | 通过                                                                           |
| `git diff --check`、提交钩子全仓 `format:check` | 通过                                                                           |
| 完整安装包构建及签名                            | 未运行；本轮验证开发构建、实际 Electron 和已有资源打包边界测试                 |

首次桌面全量运行曾为 262 个文件通过、5 个失败，共 12 项失败；原因是 PowerShell 7 环境传入 Windows PowerShell 5 子进程，导致 H3 校验脚本找不到 `Get-FileHash`。只为测试进程设置 Windows PowerShell 模块目录后，先复测失败的 5 个文件共 29 项通过，再执行上表的完整 2804 项通过。没有为此改动产品代码。

本机 Electron 使用 SQLite ABI 130；Node 测试使用 `.tmp/m14/node-sqlite-binding.cjs` 的隔离 ABI 137 预加载，未切换正在运行程序的共享原生模块。重跑 Node 测试时使用该预加载，并为子 PowerShell 设置：

```powershell
$env:NODE_OPTIONS='--require=D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026/.tmp/m14/node-sqlite-binding.cjs'
$env:PSModulePath='C:\WINDOWS\system32\WindowsPowerShell\v1.0\Modules;C:\Program Files\WindowsPowerShell\Modules;C:\Users\MECHREVO\Documents\WindowsPowerShell\Modules'
pnpm --dir apps/desktop test
pnpm --dir packages/ipc-contracts test
pnpm --dir apps/desktop typecheck
pnpm --dir packages/ipc-contracts typecheck
```

## 可编辑交付与重建

最终目录：`D:/hairuibo-3d-assets/facs-head/reference-v4/20261104-r2/`。

| 文件                                                          | SHA-256                                                            |
| ------------------------------------------------------------- | ------------------------------------------------------------------ |
| `CF01_Reference_v4.blend`                                     | `4114217e4cbcba624cbd2420b28ace549281d4b1f289fcd0017d62615446226a` |
| `CF01_Reference_v4.glb`（与程序内资源一致，55,403,328 bytes） | `bfd08057aceed94063e35c2d129be6a135393b61f28a371254edc535062feb55` |
| 程序 `correctives.json`                                       | `52d730f1905e545123e3c6c33fefe5830f1d30ef8c84527b573780637e6fba07` |

目录还包含 raw GLB、recipe JSON 和 13 张离线渲染。`.blend` 未放入 Git，接手工程师需要保留此目录；不要误用没有 `-r2` 后缀的中间候选目录。

保留的源工程与原版资源没有覆盖。源路径及 SHA 在 `facs-reference-v4/artifact-verification.json`。Blender MCP 本轮无法连接，因此使用本机 `D:/blender/blender.exe`，版本 5.2.1 LTS，无界面、禁用自动执行脚本。以下在工作树根目录运行，输出应选新的目录：

```powershell
$parentBlend='D:/hairuibo-3d-assets/facs-head/source-texture-v3/20261104/CF01_SourceTexture_v3.blend'
$originalDir='D:/hairuibo-3d-assets/facs-head/production'
$outputDir='D:/hairuibo-3d-assets/facs-head/reference-v4/rebuild-review'
& D:/blender/blender.exe --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/facs/refine-cf01-reference.py -- --source $parentBlend --out $outputDir --export
node scripts/facs/compact-cf01-gltf.mjs "$outputDir/CF01_Reference_v4_raw.glb" "$outputDir/CF01_Reference_v4.glb" "$originalDir/CF01_FACS_ART_HEAD_Production.glb"
node scripts/facs/verify-cf01-source-artifact.mjs "$originalDir/CF01_FACS_ART_HEAD_Production.glb" "$outputDir/CF01_Reference_v4_raw.glb" "$outputDir/CF01_Reference_v4.glb" "$originalDir/CF01_FACS_ART_HEAD.blend" $parentBlend "$outputDir/CF01_Reference_v4.blend" "$outputDir/artifact-verification.json"
& D:/blender/blender.exe --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/facs/measure-cf01-reference.py -- --before $parentBlend --after "$outputDir/CF01_Reference_v4.blend" --output "$outputDir/measurements.json"
```

重建文件可能包含不同导出元数据，SHA 不应预先假定相同。替换运行资源前，要重新校验并同步上表代码中的资源及规则哈希。配方针对 v3 源，不是对任意头模通用的自动拟合；不要将 v4 再当成 v3 重复变形。后续可以直接编辑交付的 `.blend`，保持 canonical AU 名称、眼球 pivot、UV 和修正驱动契约，再走现有导出校验。

## 用户在程序内复核

打开的副本标题为“FACS 嘴部与眼周修复 · 复核副本”，使用独立 profile。正常窗口沿用原应用默认尺寸，未改变产品窗口配置或用户窗口；自动截图的放大视图只发生在隐藏测试副本。

1. 进入“数据库 → FACS 系统 → 3D 编辑”，先看无 AU 的嘴唇轮廓、眼睛与眼睑位置；拖动到侧面检查眼球与嘴部深度。
2. 加入 AU12，将强度依次设为 0、25、50、75、100，确认嘴角逐级移动；关闭后恢复中性。
3. 分别检查 AU24（压唇）、AU25（唇分离）、AU26（下颌下落）。重点观察牙齿与嘴唇距离、舌头颜色、张嘴形态；AU26=100 的口腔仍是待改进项。
4. 检查 AU43=100，确认眼睑合拢；分别切换四向视线，确认眼球围绕自身中心转动。
5. 点击“重置”，确认嘴部和视线回到中性；再试 AU6+AU12+AU26 组合。副本中的测试不需要保存到正式表情库。

## 未达到的要求与下一步

- **尚未完成照片 1:1 复刻。** 皮肤、鼻形、眶周、整体身份仍主要来自原扫描模型，没有因两个比例接近就成为参考人物。
- **大张嘴时口腔仍生硬。** 舌头和牙弓需要继续按正面、侧面和张嘴参考调整形态、遮挡及随下颌运动；目前只确认材质发灰原因已修正和控制链路有效。
- 头部无发、皮肤光学及眼周细节仍影响真人感。本轮未增加毛发、皮肤次表面散射或新的身份贴图。
- 自动图片拟合和双向表情/生图流程未实现，遵守用户此前要求单独设计。
- 下一轮优先修复大张嘴口腔结构，然后补全多视角身份参考，继续校准鼻唇、眶周和皮肤。不要用继续扩大 AU 强度或仅更换生成模型来替代几何与材质对照。

证据图与数值已随实现提交保存；最终外观仍需要用户实际查看，不能由自动测试替代验收。
