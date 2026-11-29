# 角色资产页：总图与关联资产

> 本文记录早期 UI 实验。用户指出拼接和显示裁切不符合要求后，该实现已撤销；当前单次生图、后续裁片与专用超分见 [单张四视图交付](M14_CHARACTER_SINGLE_SHEET_DELIVERY.md)。

2026-11-14，Asia/Taipei。以下为 Codex 自称的实现与实测，最终界面 verdict 待用户确认。分支 `integration/m14`，未推送、未合并、未打 tag；未更新安装包，也未重启用户评审窗口。

功能 commit：`21a6683`（`feat(characters): show reference sheet and related asset previews`）。

## 用户要求与本轮范围

角色资产只保留一个三视图主区域：左侧面部特写，右侧正面去头、侧面、背面。服装、道具、音频、视频等放到下方关联资产。只显示标题、操作和文件信息，不添加解释区块用途的说明文案。

本轮按“先修改 UI，再细化调整”实施。支持单张 TURNAROUND 原图及原来生成的分图回显，但**尚未修改生图流程**：当前内置 Codex / 商用 API 的三次生图链路仍在。下一步应改成一次生成高清总图、按统一布局裁剪特写/正侧背并入库；本轮没有宣称该生成与裁剪链路已经实现，也没有为此消耗生图额度。

## 原因与实现

用户生成成功后，角色资产页原来只查询引用和文件名，渲染十个文字按钮；有图片时点击打开替换/移除菜单。页面没有读取图片内容，也没有图片预览组件，因此入库成功仍看不到图片。

现在通过已有的 `getAsset` 和 `readAssetVersionBytes` 读取当前版本，主进程原有的项目权限、路径、大小与 SHA-256 校验不变；renderer 使用 Blob URL 显示图片，不接收文件路径。多个预览串行读取，重复进行中的同版本请求合并；卸载释放 URL，迟到结果不能覆盖新角色/版本。

主区域优先显示真实的 TURNAROUND 图片；没有总图时兼容原来的正/侧/背图片，左侧用已有面部特写，或对旧正面图片作页面显示裁切。右侧正面预览裁去头部，点击仍可查看完整原文件。旧图的裁切只是 CSS 预览，不产生新的图片文件，也不冒称独立生成的特写或单次生成的总图。

下方关联资产按实际引用显示缩略图，允许同类多张并存。移除只针对指定引用，不删除文件；三视图替换不动关联资产。只读项目可查看已有图片，不能导入或移除。图片导入使用原有 IMAGE 文件选择过滤。

## 变更文件

- `apps/desktop/src/renderer/characters/tabs/AssetsTab.tsx`：一个主图区域、兼容旧分图、原图弹窗、下方关联资产及菜单。
- `apps/desktop/src/renderer/characters/character-assets.css`（新增）：布局、显示裁切、关联卡片、原图弹窗。
- `apps/desktop/src/renderer/characters/AssetMedia.tsx`（新增）：精确版本图片/音视频读取与 URL 生命周期。
- `apps/desktop/src/renderer/characters/use-state-assets.ts`：文件版本及 MIME、完整引用列表、关联资产追加、精确解除引用。
- `apps/desktop/src/renderer/characters/AssetMedia.test.tsx`（新增）、`CharacterTabs.test.tsx`、`testing/fake-characters-api.ts`：查看、替换、追加、删除、权限、错误与异步生命周期回归。
- 本报告及 `docs/m14/character-assets-ui-20261114/`：实机截图与计数。无文件改名、移动或删除；无数据库、主进程、付费接口或其他包变更。

## 实机检查与数字

使用用户 profile 的数据库只读备份和资产副本：`.tmp/m14/character-assets-review-20261114/`。副本项目和 registry 路径均重新指向隔离目录；只在副本内执行导入/移除。没有修改用户项目。

| 条件                           | 观测                                                                                                                |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| 已存三张图片但页面没有图片元素 | 回显 4 个图片区域，来自实际的 3 个图片文件（左侧使用正面的显示裁切），读取错误 0                                    |
| 点击原按钮只有管理菜单         | 点击正面打开实际 **1024×1536** 图片；页面可关闭弹窗返回                                                             |
| 单张总图入口                   | 导入既有的 **1200×720** 对照图作为纯 UI 测试文件后，主区域为 **1** 张图，原来三个分图引用仍在；不是新生成的高清总图 |
| 同类关联资产被单槽替换         | 同类导入 **2** 张，刷新后仍为 **2** 张，删除选中引用后剩 **1** 张                                                   |
| 用户数据隔离                   | 原项目始终 **3** 资产、**3** 引用；测试副本最终 **6** 资产、**5** 引用（含导入的测试文件）                          |
| 生图调用                       | **0** 次；没有调用付费生图 API                                                                                      |

证据：[实际角色页](character-assets-ui-20261114/character-assets.png)、[原图预览](character-assets-ui-20261114/character-preview.png)、[UI 计数](character-assets-ui-20261114/ui-evidence.json)、[数据库计数](character-assets-ui-20261114/database-counts.json)。关联资产测试用现有参考照片作为文件 fixture，不代表正式服装内容。

## 验证

- 完整 renderer 运行：160 文件通过、1874 项通过；另一个 FACS 文件的 15 项因 `better-sqlite3` 为 Electron ABI 130、测试 Node 要求 ABI 137，初始化失败而未运行。记录 `.tmp/m14/character-assets-renderer-full.log`，434.75 秒。
- 使用已有 `.tmp/m14/node-sqlite-binding.cjs` 和 `.tmp/m14/node-native/better_sqlite3.node` 只对测试进程指定 Node binding 后，补跑该 FACS 文件：**15/15 通过**，10.15 秒。记录 `.tmp/m14/character-assets-native-recheck.log`。应用的 Electron binding 未替换，没有重装。
- 最终全部角色 UI 回归包含新增的图片生命周期及删除回归：**6 文件、63 项通过，3.26 秒**，见 `.tmp/m14/character-assets-final-targeted.log`。完整 renderer 后补跑的最终改动为预览裁切、精确删除实际引用和图片选择过滤；没有重复执行无关的长时 FACS 网格测试。
- Desktop typecheck、变更 TS/TSX ESLint、renderer build 和 `git diff --check` 均通过。日志分别为 `.tmp/m14/character-assets-typecheck.log`、`character-assets-lint.log`、`character-assets-build.log`。其他 package 未改动。
- 已有 Vitest 重复 testTimeout、Vite 大 chunk 提示仍在。

## 用户在 app 内检查

加载这版源码窗口后，进入角色库 → 韩立 → 角色资产：上方只有一个三视图区域，左特写、右正面去头/侧面/背面；点击图片可打开查看并关闭。下方为关联资产，不再显示旧的十个空文件槽或 Asset Engine 说明。

用三视图区域“导入”选择一张完整总图，应整张显示，点击可查看原图；旧分图文件保留。关联资产“添加”连续选择两张服装图，应并存，重开页面仍保留，移除一张只影响选中的引用。评审时无需再次生图。

后续待用户细化：单次高清总图的最终尺寸与构图、各裁片区域/命名、旧图显示裁切是否需要手工调整。当前 4 倍特写显示裁切只兼容居中的旧全身图，不具备自动人脸定位能力。

## 用户参考图补充：头与颈均去掉

用户随后提供 `C:/Users/MECHREVO/Downloads/棕色皮夹克女性角色转面设定图.png`，要求参考其结构，但正面剩余的脖子也必须去掉。图片仅用作版式参考，没有作为当前角色的身份参考，没有发起生图。

旧分图回显布局从左侧 29.4%、整体 2.3:1 调整为左侧 **42.86%**、右侧三列各 **19.05%**，整体 **4:3**。隔离实机测得区域 **880×660 CSS px**，各列约 **377.1 / 167.6 / 167.6 / 167.6 px**。特写回显改为 3.2 倍显示裁切，正面使用原图顶部 **20%** 的显示裁切；该居中旧全身图中不再显示头颈，侧背保留完整头部到鞋。不是任意图片的人脸/颈部自动分割，未来总图不应依赖固定百分比来识别人像。

本次只改 `character-assets.css`；原总图仍完整显示，未修改原图片或资产引用。新截图：[角色图区域](character-assets-ui-20261114/reference-layout.png)、[页面实机](character-assets-ui-20261114/reference-layout-app.png)。截图来自原有三个图片文件，不冒称一次生成的总图。

63 项角色 UI 回归通过（6 文件，3.77 秒），desktop typecheck、renderer build、`git diff --check` 通过。日志 `.tmp/m14/character-assets-layout-{tests,typecheck,build,visual}.log`。只有 CSS 调整，未重复上一轮无关的长时 FACS 变形测试。用户窗口未重启，安装包未更新。

下一步单次生图的提示要求应包含（记录规格，**尚未接入生图链路**）：

> 根据当前角色档案和参考图，生成一张高清人物四视图参考总图，横向 4:3。左侧约 43% 是正对镜头的面部特写，右侧等宽排列正面、严格 90 度侧面和背面。正面人物从衣领与肩线开始，仅保留躯干、服装、四肢及鞋，头部和脖子完全不出现，不保留任何颈柱或残留颈部，不以假人头颈替代。侧面与背面保留完整头部至鞋底。三个人物身体比例、服装、站姿、缩放及脚底基线一致，保持同一角色身份。统一浅色背景，无文字、编号、水印和分割线；四个区域在同一张图中一次生成。
