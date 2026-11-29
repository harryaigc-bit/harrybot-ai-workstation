# Hairuibo AI Workstation 任务进度交接文档（Codex Handoff · `v0.1.100`）

> 生成时间：`2026-11-29`
> 适用交接对象：**Codex CLI / 仓库协作 Agent**
> 上一负责人：Antigravity（已完成 `v0.1.96` → `v0.1.100` 开发、本地数据库 `v3.0.0` → `v4.0.0` 升级、实机安装包部署与 CDP 视觉验收）

---

## 1. 当前基线总览（Baseline Snapshot）

| 维度 | 当前已验证状态 | 关键路径 / 指纹 |
| :--- | :--- | :--- |
| **代码仓库与 Git 基线** | 基于提交 `fc816c2`（含当前工作区未提交迭代改动，见 `git status`） | `C:/Users/MECHREVO/Desktop/hairuibo-ai-workstation` |
| **桌面端当前版本** | **`0.1.100`**（已静默安装至本机，可用且实机 CDP 通过） | `apps/desktop/package.json` → `E:/dsh/Hairuibo/resources/app/package.json` |
| **紧凑安装包产物** | `Hairuibo-AI-Workstation-Setup-0.1.100.exe`（`146,510,971` bytes / 约 139.7 MB） | `C:/Users/MECHREVO/Desktop/hairuibo-release/Hairuibo-AI-Workstation-Setup-0.1.100.exe` |
| **参考资料库实库版本** | **`4.0.0`**（`schema_version: 4.0.0`、`PRAGMA integrity_check = ok`） | `E:/dsh/Hairuibo/user-data/reference-library/database.db`（`66,793,472` bytes，`sha256: 385211183ac2ea9dcd46cd79aa066149925b2d03edd1f6454da242837a276736`） |
| **资料库体量与保护** | 26 张内容表合计 **`7,040` 行**，`search_index` FTS5 共 **`6,328` 行**；`images/` 原图完整保留；留有 `database.db.pre_v3.0.bak` 与 `database.db.pre_v4.0.bak` 备份 | `E:/dsh/Hairuibo/user-data/reference-library/manifest.json` |
| **Director Core 锁定版本** | `@prompt-skills/h3-prompt-director@2.1.1`（已含独立 `veo_3_1` 与 `google_omni_flash_1_2`） | `packages/prompt-engine/src/core-release-pin.ts`（`npmArchiveSha256: 42ce6533...bbf78`，`workstationOverlaySha256: 8d36148f...6919`） |
| **外层 Skill 同步状态** | **11 个文件已合并对齐**：`0.1.90` 源码审计校验版 `SKILL.md` + `agents/openai.yaml` + `01–08` + 新并入 `09-Google-Flow与Omni视频提示词规范.md`，仓库与 `.codex` 副本 SHA-256 完全一致（`DIFF_COUNT=0`） | 仓库：`apps/desktop/resources/skills/hairuibo-creative-production/`<br>本机：`C:/Users/MECHREVO/.codex/skills/hairuibo-creative-production/`<br>内置主序列：`apps/desktop/src/shared/assistant-production-sequence.ts` |

---

## 2. 本阶段已完成功能与核心改动清单（`v0.1.96` → `v0.1.100`）

### 2.1 AI 助手与数据库交互体验重构（`v0.1.96`–`v0.1.98`）
- **AI 助手悬浮球与抽屉重构**：除工作流页面外，AI 助手以悬浮球 + 轻量抽屉形态呈现，修复提示词页点击「创作需求」时的板块交错显示问题。
- **数据库页面 U2 / U3 交互优化与动画**：
  - 移除统一模式下冗余的 U2 `< 数据库` 多级跳转，改为顶部下拉切换专业库；
  - 右侧 U3 详情面板改为全高停靠式分栏（修正上方大面积留白、底部遮挡与工具栏筛选框换行问题），增加右侧滑入及 4→2 列卡片 FLIP 动画与 `Ctrl+K` 全局快速检索；
  - 修复 `表情库` 与 `服装库` 人像缩略图裁切问题（`4:5` 比例 + 偏上方人脸居中定位；道具 `4:3 contain`、镜头 `contain`）。

### 2.2 写作台与提示词页「剧本预览」语义色彩区分（`v0.1.99`）
- **领域结构保留块列表**：`packages/prompt-domain/src/script-scenes.ts` 为 `PromptScriptScene` 增加可选 `blocks?: readonly PromptScriptBlock[]` 并填充每场原始块数据。
- **写作台剧本配色**：`apps/desktop/src/renderer/writing-desk/writing-desk.css` 在保持原有缩进位置排版的条件下，为 8 类 `.blk[data-t=...]` 元素（场景标题蓝、角色/对白琥珀、括号潜台词紫斜体、动作深墨、镜头青绿等宽、转场玫红、注释鼠尾草绿虚线）增加语义色标与边框线。
- **提示词页剧本预览重构**：`apps/desktop/src/renderer/prompt-workspace/ScriptWorkspacePanels.tsx` 与 `prompt-design.css` 将纯文本 `<textarea>` 替换为可滚动、可划词复制的颜色分段预览视图（`data-od-id="script-rich-preview"`，顶部附「场景 / 角色·对白 / 动作 / 镜头·转场」小图例）。
- 同步更新断言：`PromptPage.test.tsx`、`ScriptPromptEntry.test.tsx`、`ScriptTaskQueue.test.tsx`。

### 2.3 设置页「作品专注模式」按创作平台区分（`v0.1.100`）
- **修复问题**：此前设置弹窗中的「作品专注模式」会混列当前项目所有作品，未区分当前处于 `电影台`（`MOVIE`）还是 `短剧台`（`SHORT_DRAMA`）。
- **核心改动**：
  - `packages/ipc-contracts/src/prompt-workspace.ts`：`PromptSourceOptions['stories']` 增加 `category?: 'MOVIE' | 'SHORT_DRAMA' | null`。
  - `apps/desktop/src/main/ipc/prompt-source-options.ts`：查询 `t_work_link.category`（含缺表兜底 `try/catch`）并随作品列表下发。
  - `apps/desktop/src/renderer/prompt-workspace/PromptSettingsDialog.tsx`：在 `focus-mode-section` 顶部新增 **`创作平台`**（`#focus-platform`，`电影台` / `短剧台`）下拉框，联动切换平台；下方的「专注模式」（`#focus-on`）与「绑定作品」（`#focus-work`）严格按当前平台过滤作品。
  - `apps/desktop/src/renderer/prompt-workspace/PromptU3.tsx` & `ScriptPromptEntry.tsx`：同步平台过滤、自动清理残留跨平台选中，并在从作品集跳入时先对齐目标作品所属平台。
  - `apps/desktop/src/renderer/prompt-workspace/PromptPage.test.tsx` & `testing/fake-prompt-api.ts`：补齐双平台隔离切换单测。

### 2.4 参考资料库 `v3.0.0` → `v4.0.0` 整建制升级与六部门 RAG 对齐
- **实库整建制归并与碎片清除**：
  - 清除 `library_taxonomy` 中全部 `唐代·%` 等 1~2 条孤立碎片节点与 `0` 计数旧行（0 残留）；
  - `costumes -> 服装 -> 中国传统` 收敛为 8 大整建制断代目录（`唐代` 50、`明代` 33、`两宋` 25、`先秦与秦汉三国` 24、`清代与民族古风` 23、`近代民国` 22、`魏晋南北朝` 20、`仙侠·武侠与中式奇幻` 20），`scenes` `中国历史·唐代` 补齐 24 景（室内 11 + 室外 13），`slang` 补齐 8 大完整断代行业词典（每类 14–21 条），`gold_prompt_exemplars` 扩充至 `GS001–GS048`（48 题 × 5 模型 = 240 条），`director_sensory_recipes` 扩充至 `SR01–SR24`，`director_story_beats` 至 70 条，`director_character_archetypes` 至 52 条。
- **工程检索与 RAG 代码对齐**：
  - `packages/prompt-domain/src/workspace-contract.ts`、`packages/prompt-engine/src/library-context.ts`（导出 `V4_UNIFIED_TAXONOMY`，接入 `cat_tertiary`/`cat_secondary` 及 `searchReferenceIndex` 的 `< 3` 字 `LIKE` 兜底）、`context-adapter.ts`、`gold-style-guidance.ts`。
  - `apps/desktop/src/main/reference-library/reference-library.ts`：补充 `GS033–GS048`、`SR21–SR24` 匹配规则，更新 `matchEraAnchors` 对齐 `v4.0.0` 全部断代/世界观命名，并对测试库精简表结构使用 `this.has(...)` 做列存在性保护。
  - `apps/desktop/src/main/reference-library/brief-retrieval.ts`：增强 `KNOWN_TWO_CHAR_DOMAIN_TERMS`（`唐代`、`明代`、`两宋`、`魏晋`、`清代`、`民国`、`鱼符`、`法槌`等）2 字短词识别。

---

## 3. 近期已通过的验收与测试证据

1. **构建与单元测试（最新修改后实跑全过）**：
   - `pnpm --filter @hairuibo/prompt-domain build` & `pnpm --filter @hairuibo/prompt-engine build` 通过。
   - 7 组核心测试文件 **137/137 全部通过**（执行命令：`pnpm exec vitest run packages/prompt-engine/src/library-context.test.ts apps/desktop/src/main/reference-library/brief-retrieval.test.ts apps/desktop/src/main/reference-library/reference-library.test.ts apps/desktop/src/shared/assistant-production-sequence.test.ts apps/desktop/src/renderer/prompt-workspace/PromptPage.test.tsx apps/desktop/src/renderer/prompt-workspace/ScriptPromptEntry.test.tsx apps/desktop/src/renderer/prompt-workspace/ScriptTaskQueue.test.tsx`）。
   - `v3.0` 阶段全量回归参考：Director Core / RAG 相关 12 组（89/89）通过，渲染层 `prompt-workspace` + `writing-desk` + `database` 35 组（452/452）通过。
   - 外层 Skill 双端镜像校验：`MIRROR_COUNT=11 DIFF_COUNT=0`。
2. **实机安装包与 CDP 视觉验收（`E:/dsh/Hairuibo/Hairuibo.exe`，`v0.1.100`）**：
   - 验收脚本：`C:/Users/MECHREVO/.gemini/antigravity/scratch/hairuibo-ui-qa/qa-verify-v100.mjs`（`QA_EXIT=0`，退场后 `HAIRUIBO_PROCS=0`，`9334` 端口无监听）。
   - Ctrl+K 搜索实测命中：`唐代`(40)、`明代`(40)、`两宋`(40)、`不良帅`(7)、`飞鱼服`(4)、`皇城司`(1)。
   - 实机截图（均已人工/视觉审阅通过）：
     - `v100_01_costume_tree_tang.png`（服装库 8 大断代、零碎片、唐代 50 条及实拍图）
     - `v100_02_scene_tree_tang.png`（场景库 `中国历史·唐代`）
     - `v100_03_slang_tree.png`（俗语库 8 大完整断代行业分类）
     - `v100_04_focus_movie.png`（设置页选择 `电影台` 仅展示 4 部电影作品）
     - `v100_05_focus_short_drama.png`（设置页切换 `短剧台` 仅展示短剧作品 `测试（写作台创建）`）
   - 剧本语义配色实机截图（`v0.1.99`）：`v99_01_prompt_script_preview.png`、`v99_02_writing_desk_script.png`、`v99_03_database_v3.png`（位于 `C:/Users/MECHREVO/.gemini/antigravity/scratch/hairuibo-ui-qa/`）。

---

## 4. Codex 接手红线与常见坑位（Guardrails & Pitfalls）

1. **外层 Skill 与 Director Core 保护**：
   - **禁止**用旧包覆盖 `apps/desktop/resources/skills/hairuibo-creative-production/`（现 11 个文件已含 `0.1.90` 源码对齐修正与 `09` 号 Flow/Omni 规范）；改动 `01–09` 后请同步运行 `assistant-production-sequence.test.ts` 并镜像至 `C:/Users/MECHREVO/.codex/skills/hairuibo-creative-production/`。
   - **禁止**直接手动修改 `node_modules/@prompt-skills/h3-prompt-director/` 或绕过 `core-release-pin.ts`；若真要修改内核，必须严格走「解包编译 → 重建清单 → 更新 `.patch` → 更新 `vendor/*.tgz` 与 `core-release-pin.ts` → 跑通 `registry-integrity.test.ts` / `omni-hard-limits.test.ts` / `omni-prompt-hygiene.test.ts` / `cross-model-dialogue.test.ts`」。
2. **NSIS 紧凑打包防膨胀铁律（极重要）**：
   - `apps/desktop/scripts/package-desktop.cjs` 会把 `apps/desktop/dist/` 下全部文件打进 `resources/app/dist/`，而 `electron-builder` 默认把 `.exe` / `.blockmap` / `builder-debug.yml` 输出到 `apps/desktop/dist/`。
   - **每次打包前、以及把安装包拷出到 `C:/Users/MECHREVO/Desktop/hairuibo-release/` 之后**，必须执行 `Remove-Item "dist\*.exe","dist\*.blockmap","dist\builder-debug.yml" -Force -ErrorAction SilentlyContinue`，否则下次安装包会被套娃膨胀（正常体积应保持约 **140 MB**）。
3. **本机实库 SQLite Schema 特殊约束**：
   - `E:/dsh/Hairuibo/user-data/reference-library/database.db` 的 `sounds.source_url` 为 `TEXT NOT NULL`（增量 SQL 插入需给 `''` 不能给 `NULL`）；
   - `library_taxonomy` 实际列名为 `lib_key, lib_name, cat_primary, cat_secondary, cat_tertiary, sort_order, row_count, note, browsable`（不是 `item_count`）；
   - 严禁删改 `E:/dsh/Hairuibo/user-data/reference-library/images/` 下图片文件。
4. **已知既有无关警告 / 测试 Runner 差异**：
   - `pnpm --filter @hairuibo/desktop typecheck` 在 `apps/desktop/src/main/ipc/portfolio-main-service.test.ts(391,45)` 存在 1 条既有的 `TS7016`（导入 `.mjs` 缺 `.d.ts`），其余文件（含本轮全部改动）0 报错。
   - `packages/prompt-engine/tests/*.test.mjs` 是 Node 原生测试，请用 `node --test` 执行，不要用 `vitest`。
   - 此外 `apps/desktop/src/main/ipc/` 下部分文件名含 `.native.test.ts` 涉及本机 `better-sqlite3` ABI 切换（打包时 `package-desktop.cjs` 会切 Electron ABI 并在结束时恢复 Node ABI；若中断打包，需执行 `node scripts/native/ensure-native-abi.cjs node`）。
5. **Windows PowerShell 5.1 规范**：
   - 禁止使用 `&&` 或 `||` 链接命令；统一使用 `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }`。
   - 避免在仓库根目录执行 `Get-ChildItem -Recurse`（`.tmp/` 与深层 `node_modules` 会触发路径过长报错）。

---

## 5. 建议 Codex 下一步动作（Next Steps）

1. **审阅与整理工作区 Git 提交（可选，按用户指令决定是否 commit）**：
   ```powershell
   Set-Location "C:\Users\MECHREVO\Desktop\hairuibo-ai-workstation"
   git status --short
   ```
   当前积累了多轮跨包改动（UI 交互、剧本配色、专注模式平台隔离、`v4.0` RAG、`v0.1.99/0.1.100` 资源），建议先按主题分批 `git add` / `commit`（并注意 `.tmp/` 与无用临时文件不要误入版本库）。
2. **可选清理既有 `typecheck` 卡点**：
   - 如有全量 CI 门禁要求，可为 `packages/prompt-workspace/tests/populated-state.mjs` 补充声明或在 `portfolio-main-service.test.ts:391` 处理 `TS7016`，使 `pnpm --filter @hairuibo/desktop typecheck` 恢复退出码 `0`。
3. **快速复验命令参考**：
   ```powershell
   Set-Location "C:\Users\MECHREVO\Desktop\hairuibo-ai-workstation"
   pnpm exec vitest run packages/prompt-engine/src/library-context.test.ts apps/desktop/src/main/reference-library/brief-retrieval.test.ts apps/desktop/src/main/reference-library/reference-library.test.ts apps/desktop/src/shared/assistant-production-sequence.test.ts apps/desktop/src/renderer/prompt-workspace/PromptPage.test.tsx
   ```
