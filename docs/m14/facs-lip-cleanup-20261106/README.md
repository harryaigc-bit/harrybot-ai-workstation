# 唇缘、唇色与口腔材质修复（2026-11-06）

工作目录：`D:\hairuibo-worktrees\hairuibo-m14-merge-batch-20261026`，分支 `integration/m14`。在已有未提交修改上增量修复，未提交、未切换分支、未替换生产 GLB。

## 对照与回归图

- [修复前后对照](before-after.png)：上行为上一轮实际运行截图，下行为本轮；相同相机、光照、裁切，未修饰图像。
- [AU25 五档](au25-contact-sheet.png)、[AU26 五档](au26-contact-sheet.png)、[AU27 五档](au27-contact-sheet.png)。每张含正面 / 65°、贴图 / Clay。
- [完整回归数据](visual-matrix.json)、[验证汇总](verification.json)、[测试结果](tests.json)。

## 根因和修改

1. **唇缘几何**：原始资产外唇存在真实折叠，只有重算法线无法去除。新增 `lip-surface.ts`，在加载阶段沿网格邻接执行 48 次带权 Jacobi Laplacian，覆盖下唇外缘、嘴角与异常唇峰；固定开边界及上下唇分界，UV 重复点共享结果。局部回退阻止平滑产生新的前视翻面。原始顶点、索引和 morph 数据不改写，修正量进入运行时残差，每帧重算角度加权法线。
2. **错误口腔掩码**：旧算法会把法线朝后的外唇折叠及部分鼻底认作口腔。新增相对口裂的深度边界，并使用修复后的几何法线和位置进行材质、形变两处分类，消除外皮肤上的黑色斑块。测试覆盖旧算法给鼻底外点赋予约 0.784 口腔权重的案例。
3. **唇色及反射**：外唇饱和度乘 0.60、亮度乘 1.15；对原贴图中残留的深紫暗色进一步限制蓝通道并设置线性亮度下限 0.16。颜色与光学属性在静态语义区域以 5 mm smoothstep 羽化，随顶点移动；唇区粗糙度 0.45、clearcoat 0.025。内唇移除肤色贴图，粗糙度 0.45，clearcoat / specularIntensity 为 0。
4. **口腔与牙齿**：口腔背景漫反射乘 `0.075 × depthResponse`，完整口腔权重处的普通高光及 clearcoat 高光为 0。固定的前上排牙冠单独使用 `(0.82, 0.79, 0.74)`，受 `0.8 + 0.2 × depthResponse` 的轻度遮蔽；后壁、牙龈、舌根不接受牙齿增白。下牙床和舌头的运动仍由原下颌解算驱动。
5. **皮肤暗部**：外皮肤保留 AO 贴图禁用及顶点脏色归一化。纠正口腔掩码后，外皮肤不再承受口腔的黑色乘法压暗；暗部添加受光照约束的暖色漫反射补偿 `vec3(0.12, 0.05, 0.03) × 0.20 × shadow`，口腔不接受该补偿。这里移除了误施加在皮肤上的口腔 AO，而非将整个口腔提亮 50%。

## 验证结果与边界

- 7 个相关测试文件、78 项测试通过；包含真实生产 GLB、资源恢复、独立上下唇、骨骼刚体、牙齿显露以及材质分类。类型检查与 renderer 构建通过。
- 生产头部静息态的**前视可见唇缘反折三角面**：84 → 0；最大局部修正 2.9744 mm，低于 3.5 mm 上限。该指标是外唇区域可见性测试，不等于全脸通用自碰撞证明。
- AU25/26/27 各 0 / 25 / 50 / 75 / 100%，加 6 组复合表情，共 21 组、84 张截图；浏览器错误、颈部翻面、下颌侧面翻面均为 0。
- 三种单 AU 的门牙显露均保持约 1.8 mm。AU26 / AU27 最大下巴下移分别约 9 / 18 mm，Z/Y 比约 0.08，嘴角跟随约 42%。
- 回归脚本现在以**修复后的静息态**计算嘴角位移，避免把静态平滑修正误当成 AU 运动。旧回归目录不覆盖。
- Clay 模式保留口腔深度着色以便检查唇缘；它不是完全无光照的线框图。原始贴图的雀斑/肤色纹理仍保留。暖色补偿属于近似 SSS，而非体积散射模拟。
- 此轮是运行时几何与着色修复；生产 GLB SHA256 仍为 `23d13ca8b0a7320f2072918c4b2a81398b4ada265d521a9ef3593f97097663ca`。

## 复现

```powershell
pnpm --dir apps/desktop typecheck
pnpm --dir apps/desktop build:renderer
$env:FACS_REVIEW_OUT='docs/m14/facs-lip-cleanup-20261106'
node scripts/facs/metahuman/verify-anatomy-matrix.mjs
powershell -NoProfile -File scripts/facs/metahuman/compose-anatomy-review.ps1 -ReviewRoot docs/m14/facs-lip-cleanup-20261106
powershell -NoProfile -File scripts/facs/metahuman/compose-lip-cleanup-review.ps1
```

截图脚本使用已安装的 Electron 与匹配的 SQLite 原生模块，在隔离 profile 中运行。`incremental.patch` 只记录本轮改动，基础是本轮开始时的未提交状态；不是相对 HEAD 的完整补丁。
