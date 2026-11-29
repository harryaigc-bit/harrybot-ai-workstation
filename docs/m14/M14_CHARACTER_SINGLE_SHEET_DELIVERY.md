# 单张四视图总图 → 裁切 → 专用超分

2026-11-14，Asia/Taipei。以下为 **Codex 自称的交付与实际测试**，最终画面由用户在 app 内目视确认。仓库 `C:\Users\MECHREVO\Desktop\hairuibo-ai-workstation`，分支 `integration/m14`。未推送、未合并、未打 tag，没有更新安装包或重启用户评审窗口。

功能 commit：`68ce8a2`（`feat(characters): generate one sheet before cropping and model upscaling`）。

## 目标与之前的问题

用户要直接生成一张四视图设定总图：左侧大面部特写，右侧正面身体（没有头部及颈部）、完整侧面、完整背面。**总图生成后才裁片，再对裁片超分**；主区域保留这张完整总图，服装/道具等关联资产在下方。禁止用三次独立生图加页面拼图来代替，也不能通过页面遮挡头颈来伪装生成结果符合要求。

此前实现理解错误：内置 Codex 指令明确要求正/侧/背各调用一次 image_gen，付费入口 ThreeViewService 同样循环调用三次；AssetsTab 又把旧图片放进四列、复制正面作为特写，并用 CSS clip-path/缩放遮挡头部及脖子。因此人物缩放、背景和边缘不连续，构图也不是单张生成的总图。此前 `21a6683` / `eff9068` 的拼接回显与显示裁切已经撤销，旧图仍可从关联资产单独查看。

## 本轮实现

1. 内置会话工具集升级到 4，保留可见聊天记录，但旧后端线程不继续使用旧的三次生图指令。先读取当前角色资料、关联及实际图片，身份参考优先 FACE_CLOSEUP / TURNAROUND，避免用无头的身体裁片识别人脸。
2. 只调用一次内置 image_gen，直接生成完整总图。公共提示合同明确左约 43%、右三个身体区、正面无头无颈且不保留颈柱，侧背完整，无边框或拼图接缝。保留商用接口的凭据、模型配置和路由；外部工具名仍为 generate_three_view，但其内部也只请求一张横向总图（n=1）。本轮未实付调用此商用通道。
3. 新内置 `save_character_sheet(stateId, sheetImageId, regions?)` 只收一个当前对话拥有的图片编号，不接受三张独立图片。通过既有 Asset / Character 服务保存 TURNAROUND、FACE_CLOSEUP、PORTRAIT、SIDE_VIEW、BACK_VIEW 共五个资产引用。全部导入后事务更新引用，失败不覆盖旧引用。
4. 在主进程中从同一张总图裁出四片，默认分区 3/7、4/21、4/21、4/21；也可按实际留白指定归一化矩形。检查边界、非空和不重叠；**不再额外裁掉正面的头颈**，这必须已由生成模型完成。至少 1024×768 的横向图，不接收旧的独立竖向正面图冒充总图。
5. 借用已连接的 ComfyUI 及已安装的 4x-UltraSharp 或 RealESRGAN_x4plus。严格走 LoadImage → UpscaleModelLoader → ImageUpscaleWithModel → SaveImage，不通过扩散重绘或 nativeImage.resize 插值来冒充超分。上传校验 SHA-256，下载和解码核验尺寸及比例。兼容旧数组和新版 COMBO/options 两种模型列表格式。
6. 超分只作用于裁片，完整总图保持不裁切。四片全部成功才标记 complete；无连接、无模型或失败时返回 pending，并保留总图和全部原始裁片，不混合部分超分结果，不静默改走付费接口。
7. `process_character_sheet(stateId, sheetAssetId, regions?)` 可对角色已绑定的 TURNAROUND 调整裁片/补做超分，**生图调用为 0**。保留总图资产 ID，处理状态更新到引用 context。同一用户指令及相同参数重试返回同一组资产 ID，不再次处理或导入。
8. 页面只显示真实 TURNAROUND 原图，旧图不合成。查看窗口可切换总图和四张裁片；正常页面仍只留一个总图区域和下方关联资产。没有添加解释区块用途的文案。

## 实机证据

全部写操作在独立隐藏 profile：`.tmp/m14/codex-character-sheet-1794664130630/profile`。测试角色“沈砚 · Agent 测试”，有完整人物档案、一个关联人物及时间线，身份图为此前生成的虚构亚洲中性参考照。用户的皮夹克女性图仅用于理解版式，没有充当测试角色的身份图。没有改用户正在使用的项目。

![一次直接生成的完整四视图总图](character-single-sheet/sheet.png)

这是一张实际 image_gen 结果，**不是 UI 拼接或代码作画**。原生成尺寸 1536×1024；并未虚称模型返回了 4K 总图。脸、身体、服装、解剖比例仍待用户验收。

| 检查             | 本轮观测                                                                                                                                                               |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 三次独立生成     | 对话里只有 **1** 张 image_gen 图片；总图直接含四个区域，正面无头无颈                                                                                                   |
| 原图后处理次序   | 先有这一张总图，再裁四片，再由专用模型超分；没有页面 clip-path 或分图拼接                                                                                              |
| 超分首次实测     | 新版 ComfyUI 返回 COMBO/options，初版解析器只识别旧格式，因此真实返回 pending，保存了总图/原始裁片，没有假报完成                                                       |
| 格式兼容后       | 在已有总图上补做 4x-UltraSharp，四片全部 complete，没有新增生图                                                                                                        |
| 特写             | **658×1024 → 2632×4096**                                                                                                                                               |
| 正面             | **293×1024 → 1172×4096**                                                                                                                                               |
| 侧面             | **292×1024 → 1168×4096**                                                                                                                                               |
| 背面             | **293×1024 → 1172×4096**                                                                                                                                               |
| 最终重复处理验证 | **56 秒**，相同参数调用处理工具 **2 次成功**，返回相同四个裁片 ID；图片数量始终 **1 → 1**；真正只执行一轮四片超分                                                      |
| 总图             | 资产 ID 始终为 `10b90173-cce1-46a4-a2e7-e34a29c18425`，1536×1024；处理前后 SHA-256 均为 `10c971bfacf5579c2fd96046d329faff8ef24ad4e3c48cce847e97ea64c4dad2`             |
| 数据库复核       | 最终 **14** 个资产、**5** 个当前引用：原身份图 1 + 首次总图/原始裁片 5 + 第一轮超分 4 + 最终验证新指令超分 4。各轮新指令有新结果，同一指令内第二次调用新增资产为 **0** |

总图入库时经 nativeImage 无损规范化为 PNG；“处理前后 SHA 相同”指已入库总图在裁切和超分期间未改变，不宣称重新编码后与生图原文件的编码字节相同。

证据：[单次生成记录](character-single-sheet/generation-evidence.json)、[最终处理记录/尺寸/哈希](character-single-sheet/sr-evidence.json)、[实际角色资产页](character-single-sheet/character-assets.png)。超分原始输出在上述测试 profile 的 `general-library/assets/objects/`，对应路径记录在 sr-evidence.json。

测试脚本首次读取审计数据用了 evaluate 中不可见的 require，读数阶段报错，之后改为 bootstrap 的测试专用 require 钩子；没有因为这个脚本问题重复生图。第一次补超分实测的计数起点误读了默认作品会话，之后先等待连接并切到通用角色范围再取基线，最终得到上述 1→1 数字。错误记录留在 `.tmp/m14/character-sheet-real.log` / `character-sheet-retry.log`，没有将其包装成首次全程通过。

临时超分测试服务使用已有 ComfyUI / PyTorch / 权重，只监听 127.0.0.1:8194，输入、输出和用户目录均在 `.tmp/m14/character-sheet-sr/`；测试结束后已停止。没有安装依赖、下载权重或改写真实 ComfyUI 设置。

## 文件与维护接口

只改 desktop 包、手工测试脚本及文档，未改数据库 schema 或其他 package。

- `apps/desktop/src/shared/character-sheet.ts`（新增）：统一总图提示及矩形合同；同名 test（新增）：边界与像素分区。
- `apps/desktop/src/main/agent/character-sheet.ts`（新增）：真实裁片与专用超分端口；同名 test（新增）：总图保持、四片顺序、pending、尺寸校验。
- `apps/desktop/src/main/agent/three-view.ts` / `.test.ts`：一次生成后的处理编排、幂等与失败不重扣。
- `apps/desktop/src/main/agent/image-provider.ts` / `.test.ts`：同一商用接口的一张横向总图请求，不改密钥/模型设置。
- `apps/desktop/src/main/agent/desktop-services.ts`：五资产入库、已有总图处理、来源矩形与完成状态。
- `apps/desktop/src/main/agent/codex-runtime.ts`：受限的单总图保存/已有总图处理工具。
- `apps/desktop/src/main/agent/codex-session.ts`：工具集升级、一次生成指令与实际状态汇报。
- `apps/desktop/src/main/agent/server.ts`：外部工具说明更新，名称及鉴权范围保持。
- `apps/desktop/src/main/comfyui/character-sheet-upscaler.ts` / `.test.ts`（新增）：现有会话的超分适配及两种模型列表格式；`comfy-handlers.ts`：注册/释放。
- `apps/desktop/src/shared/agent.ts`：结果增加总图 ID、特写及实际超分状态。
- `apps/desktop/src/renderer/characters/tabs/AssetsTab.tsx`、`character-assets.css`：移除拼接和去头颈显示裁切，展示总图与裁片切换。
- `apps/desktop/src/renderer/characters/ThreeViewControl.tsx` / `.test.tsx`、`CharacterTabs.test.tsx`、`renderer/settings/AgentSection.test.tsx`：四视图入口和对应回归。
- `scripts/agent/codex-character-sheet-smoke.mjs`（新增）：真实单总图手工试验；`codex-character-smoke.mjs`：转到新流程，不再发三张独立生成指令；`codex-character-replay.mjs`：已有总图的处理重试。

以后替换构图要求，改 shared/character-sheet.ts 的合同；替换专用超分后端，接 registerSheetUpscaler，无需改生图渠道；不要把超分替换为重新生成角色。裁片矩形是可替换的区域合同，目前没有自动人脸分割算法。

## 检查结果与限制

- 完整 renderer 加 Agent/Comfy/shared 检查：**183 文件，1999 项通过、1 项失败，419.36 秒**。唯一失败是原设置页测试仍点击旧“生成正／侧／背三张”文案；已更新为单总图和四片结果。
- 兼容修正及旧文案测试更新后，最终相关检查 **29 文件、173 项全部通过，10.43 秒**，覆盖全部修改逻辑、角色 UI、设置入口及 Comfy。新 COMBO 回归在最终检查中通过；没有重复无关的长时 FACS 网格检查。
- 最终 desktop typecheck、完整 build、git diff --check 通过。ESLint 0 errors，扫描的原有 Agent 代码含 8 个既有非空断言/返回类型 warnings，新增代码未引入这些 warnings。
- 测试 Node 通过已有 `.tmp/m14/node-sqlite-binding.cjs` 读独立 Node ABI 副本，应用的 Electron ABI 130 未替换；第一轮未带该钩子的 native 上下文测试失败，最终检查已实际运行通过。
- 记录：`.tmp/m14/character-sheet-all-tests.log`、`character-sheet-final-tests.log`、`character-sheet-typecheck.log`、`character-sheet-final-build.log`、`character-sheet-lint-final.log`、`character-sheet-retry-final.log`。
- 超分要求应用连接到有相关节点/权重的 ComfyUI。没有连接时只保存原图/裁片并明确 pending，不伪装完成。未新增超分设置文案或改变原 UI 结构。商用接口的网络/额度与实际出图仍需在用户配置下验证。
- 模型的一次生成构图仍是概率输出；内置助手会查看结果，不合格时不能靠后期遮挡冒充正确。默认分区不是人物检测，必要时可按总图留白调整 regions。上限：总图 3200 万像素、单张超分输出 4000 万像素/64 MiB。

## app 内待用户确认

1. 用户确认后加载新版源码窗口；总设置的密钥、计费和模型配置保持原样。超分需要先连接已有 ComfyUI，并有 UltraSharp / RealESRGAN。
2. 角色库选择角色，点 C 输入“给当前角色生成一张完整四视图总图，正面没有头和脖子，之后裁切超分并存入角色资产”。应只出现一次生图结果。
3. 角色资产页的四视图区域应为这一张总图，正面头颈应在源图片里就不存在，而非 CSS 遮挡；关联服装/道具仍在下面，没有区块解释文案。
4. 打开总图，可切换面部特写、正面、侧面、背面；检查裁片边界是否切到身体、超分纹理及尺寸是否合适。不要把图像模型的比例/衣服差异误当作后处理已经完全解决。
5. 要调整区域或补做超分时直接指示处理已有总图，应不再新增生图，不改总图资产 ID。无 ComfyUI 时应明确未完成超分。
