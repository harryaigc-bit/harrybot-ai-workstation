# Harrybot AI Workstation · Gemini MCP 同步规范与技术基线（GEMINI_MCP_SYNC_SPEC）

> 本文档所有工具名称、Schema 约束、常量枚举、传输参数与模块数量均直接派生自仓库真实源码（`apps/desktop/src`、`packages/shared-types/src`、`packages/portfolio-domain/src`、`packages/portfolio-production/src`、`packages/prompt-engine/src`）。可用于严格同步 Gemini 端 Skill、工具白名单校验及双轨端到端 JSON 落盘。

---

## 一、 架构与清理后现状基线

### 1.1 工作站真实主链路（保留模块）

1. **写作台（`writing`）**：作品简介（`briefPatch`）、七区世界观（`worldBiblePatch`）、双轨大纲（`outlinePatch`：`MOVIE` 按 `ACT -> SCENE`，`SHORT_DRAMA` 按 `EPISODE -> SCENE`）与正文（`screenplayPatches`，按 `rawFormattedText` 与结构化绑定提交）。
2. **角色库（`characters`）**：三级渐进建档（`cast_skeleton` → `CORE` 逐人深化 → `sceneLooks` 分批挂载）、通用角色母版跨部派演（`transferCharacterBetweenProjects` / `syncCharacterIpAppearance` / `copyCharacterLookAcrossWorks`）、表演特征行为（`characterBehaviors`）与文字声线档案（`profileFields` + `voiceProfile` + `speechStyle` + `baseVoiceReferenceOverride`）。
3. **空间与美术资产（`mapEditor` / `worldMapV2` / `assets` / `assetPlanPatches`）**：空间拓扑草案（`mapPatch`）、场景设计卡与道具设计卡（`assetPlanPatches`）。
4. **提示词工作区（`promptWorkspace`）**：剧本智能分段与多阶段编译管道（`PLAN_SEGMENTS` → `GENERATE` → `COMPILE`）；与作品集共用单镜时长上限 **`5s / 10s / 15s / 30s`（默认 `15s`）**，并在界面明确区分 **`短剧台（按集统筹 ~180s）`** 与 **`电影台（按场独立定长）`**；完全解耦视频渲染模型上限对剧本分镜的强制钳位。
5. **作品集单场景工作室（`CleanSceneStudio` / `portfolio`）**：
   - 空场智能拆分卡（`SceneEmptySplitCard`）：过滤设定块与对白时间词的纯表演估算时长 + 自定义分/秒目标时长 + `5 / 10 / 15 / 30s` 单镜上限 + `3s–上限` 长短错落分布；规划渠道在 **设置 → 能力渠道 → 作品集** 配置（默认 `{ channel: 'follow', targetId: 'assistant' }` 跟随当前 AI 助手）；
   - 大场次（`> 12 镜` 或 `> 120s`）先拆镜预览确认后再批量流式生成提示词；
   - 场记选片室（Dailies Take）、站内四轨粗剪与 FFmpeg 合成、专业非编工程导出（FCPXML 1.10 / OTIO）。

### 1.2 已删减/废弃模块清单（Gemini Skill 严禁引用或引导用户访问）

源码完成精简合并后，以下旧 UI 组件、独立弹窗、旧版提示词填充链路与离线导出 CLI 已移除或退出主界面：
- 旧版多步影视/场记独立房间：`DailiesRoom`、`AssemblyCutRoom`、`CoverageMatrix`、`SlateMarkerBar`、`TakeComparePlayer`、`FilmAudioSetupStep`、`FilmShootStep`、`FilmStoryboardToolbar`
- 作品集旧分散面板与填充器：`portfolio-prompt-fill.tsx`、`portfolio-shot-editor.tsx`、`portfolio-shot-panel.tsx`、`portfolio-generation-controls.tsx`
- 旧版独立弹窗/入口：`ScriptPromptEntry.tsx`、`WorkSegmentPlannerDialog.tsx`、`VoiceDesignWorkshopDialog.tsx`、`GeneralCharacterProfile.tsx`、`ImportIpToCollectionDialog.tsx`、`MovementTab.tsx`、`exchange-cli.ts`
- 旧版独立宿主入口：`world-map-v2` / `world-map-3d` 独立页面宿主（统一收拢至写作台/地图动作路由）

### 1.3 MCP HTTP 传输、鉴权与内置通用动作规模

- **端点与方法**（见 `apps/desktop/src/main/agent/server.ts`）：仅支持 `POST /mcp`（`Content-Type: application/json`，JSON-RPC 2.0 单条请求；**不支持 JSON 数组批量请求**）。
- **请求体与压缩**：单次 HTTP 请求上限 **`4 MiB`（`4 * 1024 * 1024` bytes）**，超限返回 HTTP `413` / `-32600`；请求头携带 `Accept-Encoding: gzip` 且响应 JSON `>= 1024 bytes` 时自动返回 `Content-Encoding: gzip`。
- **鉴权与并发**：43 位 `Bearer` Token（OAuth / 本地签发），严格校验 `Host`（`127.0.0.1` / `localhost` / 配置公网域名）与 `Origin`；最大并发执行槽 `16`（超限返回 HTTP `429`），单请求超时 `10 分钟`。
- **内置通用动作面**（见 `apps/desktop/src/shared/creative-actions.json`）：通过 `list_creative_actions` / `execute_creative_action` 暴露 **12 个模块、232 个动作**：
  - `writing (89)`、`characters (41)`、`database (21)`、`promptWorkspace (16)`、`mapEditor (12)`、`portfolio (10)`、`assets (8)`、`comfyui (8)`、`workflow (8)`、`worldMapV2 (8)`、`execution (6)`、`map (5)`。

---

## 二、 Gemini MCP 工具白名单与权限矩阵

远程 Gemini Principal 仅暴露以下 **14 个工具**（`GEMINI_CREATIVE_TOOLS` 10 个 + `GEMINI_PRODUCTION_TOOLS` 4 个，定义于 `apps/desktop/src/shared/agent.ts`）：

### 2.1 只读与进度汇报工具（7 个）

| 工具名 | `readOnlyHint` | `idempotentHint` | 核心入参 Schema（`.strict()`） | 职责说明 |
| :--- | :---: | :---: | :--- | :--- |
| `agent_context` | `true` | `true` | `characterId?: uuid`, `stateId?: uuid`, `storyId?: uuid`, `documentId?: uuid` | 读取当前打开项目、角色列表与状态摘要、图/文配置及写作上下文 |
| `get_creative_work` | `true` | `true` | `storyId?: uuid`, `platform?: 'MOVIE' \| 'SHORT_DRAMA'`, `sceneIds?: uuid[1..3]`, `includeSkill?: boolean`, `characterDetail?: 'summary' \| 'full'`, `characterIds?: uuid[1..20]` | 读取作品目录或指定作品的完整快照、修订号、断点游标及缺项清单（默认 `characterDetail: "summary"`） |
| `list_work_character_states` | `true` | `true` | `storyId: uuid`, `characterIds: uuid[1..8]`, `includeDetails?: boolean` | 批量查询作品内 1–8 名角色的造型 `stateId`、`lookKey`、日次与可选外貌穿搭细节 |
| `export_creative_script` | `true` | `true` | `storyId: uuid` | 读取 `<= 3` 场作品的导出态剧本；短剧返回抖音送审格式，电影返回纯文本 |
| `query_reference_db` | `true` | `true` | `query?: string(1..500)`, `keywords?: string[1..6]`, `storyId?: uuid`, `creativeProfile?: 'MOVIE' \| 'SHORT_DRAMA'`, `page?: int(0..1000)`, `pageSize?: int(1..50)` | 按赛道检索参考资料库；传 `storyId` 自动隔离赛道并共享通用资料 |
| `list_creative_actions` | `true` | `true` | `module?: string`, `query?: string`, `action?: string`, `offset?: int(>=0)` | 发现 12 模块 / 232 个内置创作动作的参数签名与枚举 |
| `report_creative_progress` | `true` | `true` | Gemini 进度汇报对象（阶段、目标场次、下一步） | 向工作站进度条汇报写作与制作阶段；整稿 `gemini_creative_run` 步骤间勿调用 |

### 2.2 创作持久化与作品集直写工具（7 个）

| 工具名 | `readOnlyHint` | `destructiveHint` | 核心入参 Schema（`.strict()`） | 职责与权限边界 |
| :--- | :---: | :---: | :--- | :--- |
| `save_creative_work` | `false` | `false`（`idempotentHint: true`） | `operationId: uuid`, `target`（`{kind:'new',title,platform}` \| `{kind:'existing',storyId,expectedRevision}`）, `patches: creativeMcpBatchPatchesSchema`, `characterLinks?`, `applyRevision?: true`, `reviewRevision?: {summary}` | **核心主入口**：原子保存立项、世界观、大纲、角色、最多 **3 场**剧本正文、美术设计卡、摄影锁，以及通过 **`patches.segmentAndPromptPatches`** 直接真实落盘作品集时间线、素材/造型绑定与 ADOPTED 分镜提示词 |
| `gemini_creative_run` | `false` | `false`（`idempotentHint: true`） | `action: 'list'\|'start'\|'next'\|'submit'\|'continue'`, `jobId?: uuid`, `operationId?: uuid`, `patches?: creativeMcpPatchesSchema`, `sceneCast?`, `ledger?`, `audit?` (+ `start` 参数) | 网页端全流程状态机创作（`foundation → outline → cast_skeleton → character_deepen → scene → audit`），单步正文最多 1 场 |
| `execute_creative_action` | `false` | `true` | `projectId: uuid \| 'general-character-library'`, `storyId?: uuid`, `action: string`, `parameters: record` | 执行 `list_creative_actions` 发现的合法业务动作（**严禁传入音频/声纹类动作，已被 `creative-action-scope.ts` 拦截**） |
| `generate_prompt` | `false` | `false` | `projectId: uuid`, `planningModelProfileId: uuid`, `draft: record`, `portfolioShotId?: uuid`, `planningMode?: 'LINEAR' \| 'COVERAGE'` | 触发后端 Director Core 管道编译单镜/多机位提示词 |
| `generate_three_view` | `false` | `false` | `projectId`, `stateId: uuid`, `requestId: uuid`, `description?`, `referenceAssetId?`, `useExistingReference?` | 生成角色四视图总图并裁剪回写角色状态 |
| `generate_work_reference` | `false` | `false` | `projectId: uuid`, `workId: uuid`, `workEntryId: uuid`, `description: string` | 为 `SCENE` / `PROP` 资产设计卡生成并绑定参考图 |
| `refine_production_image` | `false` | `false` | `projectId: uuid`, `stateId?: uuid`, `workId?: uuid`, `workEntryId?: uuid` | 调用 Nano CLI 对既有角色图或场景/道具图去噪精修 |

### 2.3 明确禁用的权限边界（Red Lines）

1. **严禁调用音频/声纹生成**：
   - `generate_character_voiceprint` 已从 `GEMINI_PRODUCTION_TOOLS`（`apps/desktop/src/shared/agent.ts`）与嵌入式 Gemini 运行时（`gemini-runtime.ts`）彻底移除（仅保留在桌面端内建 Codex/工作站侧 `AGENT_TOOLS`）。
   - `execute_creative_action` 的白名单过滤器 `geminiCreativeAction`（`creative-action-scope.ts`）显式拒绝任何匹配 `/(?:generate|synthesize|preview|lock).*voice|voiceprint/iu` 的动作。
2. **严禁直接提交付费视频/音频渲染队列**：
   - MCP 不提供任何视频生成入队工具；Gemini 完成分段、`CleanSceneStudio` 绑定与 ADOPTED 提示词落盘后收口汇报，实际生图/配音/视频渲染均由用户在工作站手动点击触发。
3. **已有视频成片安全保护**：
   - 若目标场次或分集已存在有效 Dailies Take 视频记录或已生成结果，提交 `segmentAndPromptPatches` 时未传 `overwriteExistingVideos: true` 将抛出错误码 **`CREATIVE_PORTFOLIO_VIDEO_LOCKED`** 并回滚整笔事务。

---

## 三、 核心数据契约与字段清单

### 3.1 `CHARACTER_PROFILE_FIELDS`（25 项）与角色「声音特色」文字档案

定义于 `packages/shared-types/src/character-profile-fields.ts`，在 `characterPatches[].profileFields` 中使用 `.strict()` 校验：

| 分组 | 字段键（`key`） | 中文标签 | `maxLength` |
| :--- | :--- | :--- | :---: |
| 基础生理与身份 | `gender`、`identity` | 性别、身份 | `100`、`200` |
| 体型与面部外貌（8 项） | `height`、`bodyType`、`skinTone`、`hairStyle`、`hairColor`、`face`、`features`、`bodyTraits` | 身高、体型、肤色、发型、发色、面部、五官、身体特征 | `100`–`500`（`face`/`features`/`bodyTraits` 为 `500`） |
| 默认服装（5 项） | `topWear`、`bottomWear`、`shoes`、`accessories`、`props` | 上衣、裤/裙、鞋、饰品、道具 | `500` |
| 性格五维（5 项） | `strengths`、`weaknesses`、`fears`、`desires`、`motives` | 优点、缺点、恐惧、欲望、动机 | `500` |
| 声音语言（3 项） | `speechPace`、`catchphrase`、`voiceTimbre` | 语速、口头禅、音色 | `100`、`200`、`200` |
| 行为摘要（2 项） | `emotionActions`、`signatureActions` | 情绪动作、标志性动作 | `500` |

> **`sceneLooks[].profileFields`** 允许覆盖其中 **13 项**造型键（`CHARACTER_LOOK_PROFILE_KEYS`：`height`, `bodyType`, `skinTone`, `hairStyle`, `hairColor`, `face`, `features`, `bodyTraits`, `topWear`, `bottomWear`, `shoes`, `accessories`, `props`）及旧别名 `body` / `hairstyle` / `carriedItems` 与 `appearanceNotes`。

#### 角色「声音特色」强制文字字段规范（供外部配音模型直读）
创建或深化正式角色（`stage: 'formal_archive'`）时，除上述外貌档案外，须完整写入以下声音设定：
- **生理基准**：`profileFields.gender`（显式填 `男` / `女`）与顶层 `age`（具体岁数或年龄段，如 `28岁`）。
- **音色、语速与口头禅**：`profileFields.voiceTimbre`（写明音域声部 + 共鸣腔体 + 声带颗粒/清亮/沙哑质感 + 气息特征）、`profileFields.speechPace`、`profileFields.catchphrase`。
- **结构化声线包与声纹参考**：
  - `voiceProfile: { timbre, pace, habitualTone, catchphrase? }`：其中 `habitualTone` 须包含**惯用语气、情绪发声档位**以及 **1 句 20–35 字贴合人设的试音参考台词**；
  - 顶层 `speechStyle`（说话风格总述）与 `baseVoiceReferenceOverride`（默认声音/音色参考描述）。

### 3.2 `segmentAndPromptPatches` 作品集直写契约

定义于 `packages/shared-types/src/gemini-exchange.ts`（`segmentAndPromptPatchItem.strict()`），单笔 `save_creative_work` 最多提交 `1,000` 条：

```typescript
{
  sceneRef: string;              // 真实 sceneId 或同批 outlinePatch 中的 tempSceneKey
  segmentIndex: number;          // 从 0 或 1 起的非负整数（<= 100_000），决定同场内顺序
  durationSec: number;           // 3 ~ 30 秒有限数值（严禁机械均分 5s）
  generationMode: 't2v' | 'i2v' | 'fl2v' | 'r2v' | 'v2v' | 'rv2v';
  targetVideoModel: 'minimax_h3' | 'seedance_2_0' | 'seedance_2_5' | 'kling_3_0' | 'veo_3_1' | 'google_omni_flash_1_2';
  overwriteExistingVideos?: boolean; // 仅目标单元已有 Dailies/成片且用户确认覆盖时传 true
  referenceBindings: {
    sceneAndPropsFirst: string[];      // 场景/道具 assetId、geminiAssetKey、WorkEntry ID 或资产名称
    charactersAndLooksSecond: string[]; // 角色 characterId、姓名、stateId、lookKey 或 "姓名:lookKey"
  };
  directorEightDimensions?: {
    narrative: string; space: string; subject: string; pacing: string;
    cinematography: string; lighting: string; performance: string; sound: string;
  };
  finalCompiledPromptZh: string; // 非空中文导演最终提示词，直接写入提示词库并 adopt 到该镜头
}
```

#### 服务端直写事务链路（`apply-portfolio-segments.ts`）
1. 同步 `PortfolioStructureSync(db).reconcile(projectId)`：
   - **`MOVIE`**：映射到对应 `SCENE` division（`division.id === sceneId`）；
   - **`SHORT_DRAMA`**：多个同集场次按剧本顺序自动汇聚归入所属 **`EPISODE` division**（`division.id === act.id`）。
2. 检查 `DailiesTakeRepository` 与 `results`/`generationSegments` 锁定状态；有成片且未传 `overwriteExistingVideos: true` 时抛 `CREATIVE_PORTFOLIO_VIDEO_LOCKED`。
3. 调用 `overwriteSceneSegmentsInState(..., { maxSegmentSeconds: 30, segmentEntities })` 自动备份旧快照并创建对应秒数的活跃 `PortfolioSegment`。
4. 绑定 `linkedAssetIds`（解析场景/道具工作条目所关联的有效项目 `IMAGE` 资产）及 `characterBindings`（绑定角色与匹配 `stateId` 造型参考图）。
5. 通过 `@prompt-skills/h3-prompt-director`（`compilePromptVariant` + `editPromptVersion` + `activatePromptVersion` + `validatePromptVersionHistory`）将 `finalCompiledPromptZh` 写入 `t_prompt_workspace`，并通过 `bindPortfolioPrompt(..., { adopt: true, confirmReplace: true })` 采用到每个分段；回执返回 `portfolioSegmentsApplied` 并广播 `portfolio` / `promptWorkspace` 实时刷新事件。

### 3.3 双轨写作与分段体量规则（`SHORT_DRAMA` vs `MOVIE`）

| 维度 | 抖音短剧台（`SHORT_DRAMA`） | 电影台（`MOVIE`） |
| :--- | :--- | :--- |
| **大纲与时长预算** | 按 **「集（`EPISODE`）」** 统筹；标准单集 **约 3 分钟（基准 `180s`，合理区间 `150s–210s`）**，全剧目标分钟数按 `集数 × 3` 对齐 | 按 **「幕（`ACT`） → 场（`SCENE`）」** 推进；各场银幕时长完全独立，不套用 180s 整集定额 |
| **单集/单场结构** | 每集通常 **1–3 场高密度戏**；开篇黄金 3 秒钩子；尾场须含 `isEpisodeEnd: true`、`cliffhangerType` 与 `（本集完）` | 按人物选择、冲突转折与潜台词展开；严格过滤 `【场景需求】`/`【道具需求】`/制作备注与对白内部时间词（如“表调快五分钟”） |
| **时间线落地粒度** | 整集 1–3 场汇聚落入同一 **`EPISODE` 时间线** | 每一场各自拥有独立的 **`SCENE` 时间线** |
| **单镜时长区间** | 允许 `3s–30s`（工作站预设上限 `5 / 10 / 15 / 30s`，默认 `15s`），按节奏长短错落（严禁机械切分为等长 5 秒） | 允许 `3s–30s`（同左），可按戏剧张力使用长镜头铺垫与余韵 |
| **机位与摄影锁** | 仅 **`LINEAR`** 线性分段，**严禁**配置 `sceneDpLockPatches` 或 `COVERAGE` | 支持 **`Scene DP Lock`**（`sceneDpLockPatches`）与 `LINEAR` / `COVERAGE` |

---

## 四、 双轨端到端可落盘 JSON 示例（已通过 Zod Schema 实测）

以下两份完整 `save_creative_work` 请求载荷均严格符合 `creativeWorkDefinitions.save_creative_work.schema`。

### 4.1 示例 A：短剧台（`SHORT_DRAMA`）单集约 180s 全链路直写

```json
{
  "operationId": "11111111-1111-4111-8111-111111111111",
  "target": {
    "kind": "new",
    "title": "遗产清单三分钟",
    "platform": "SHORT_DRAMA"
  },
  "patches": {
    "briefPatch": {
      "title": "遗产清单三分钟",
      "genre": "都市悬疑爽剧",
      "tone": "凌厉紧凑、高密度反转",
      "synopsis": "女清算师林夏在三分钟董事会上凭一条旧录音拆穿假遗嘱，夺回控股权。",
      "targetEpisodeCount": 20,
      "targetDurationMinutes": 60,
      "targetAudience": "抖音短剧高频反转受众"
    },
    "characterPatches": [
      {
        "op": "upsert",
        "characterId": null,
        "tempCharacterKey": "char_linxia",
        "stage": "formal_archive",
        "name": "林夏",
        "profileTier": "CORE",
        "age": "26岁",
        "roleLabel": "女主",
        "identity": "资深遗产清算师",
        "positioning": "冷静破局大女主",
        "goal": "当众拆穿伪造公证书",
        "speechStyle": "语速干脆清晰，关键字重音落地稳准",
        "baseVoiceReferenceOverride": "青年女中高音，唇齿音利落清脆，尾音带冷感压缩",
        "profileFields": {
          "gender": "女",
          "identity": "资深遗产清算师",
          "height": "168cm",
          "bodyType": "匀称挺拔",
          "skinTone": "冷白肤色",
          "hairStyle": "低马尾配微碎八字刘海",
          "hairColor": "深黑棕色",
          "face": "清冷鹅蛋脸，眼神锐利",
          "features": "左耳垂细银钉",
          "bodyTraits": "右腕常戴黑色皮带机械表",
          "topWear": "米白剪裁西装外套内搭黑丝绒吊带",
          "bottomWear": "高腰烟管西裤",
          "shoes": "黑色尖头低跟鞋",
          "accessories": "银框防蓝光眼镜",
          "props": "钢笔型数字录音笔",
          "strengths": "算账与证据链检索极快",
          "weaknesses": "习惯独自扛事",
          "fears": "母亲旧物被家族侵吞",
          "desires": "拿回遗留股契",
          "motives": "还原当年车祸与遗嘱真相",
          "speechPace": "明快沉稳，反问前停顿半拍",
          "catchphrase": "先对笔迹再说话。",
          "voiceTimbre": "女中高音清冽亮泽，胸腔带轻微实音支撑，无多余气音拖尾",
          "emotionActions": "摘下眼镜用指节轻敲桌面",
          "signatureActions": "拇指单手按亮录音笔红灯"
        },
        "voiceProfile": {
          "timbre": "青年女中高音，声带清亮有锋芒，中频凝聚穿透力强",
          "pace": "语速偏快而节奏分明，重音干脆不拖音",
          "habitualTone": "压迫式冷静反问；试音台词：公章落款比张叔去世晚了整整四十八小时，这笔账你打算怎么圆？",
          "catchphrase": "先对笔迹再说话。"
        },
        "sceneLooks": [
          {
            "lookKey": "linxia_boardroom",
            "label": "董事会白色西装造型",
            "visualPromptZh": "26岁中国女性，米白干练西装外套配黑色西裤，低马尾银框眼镜，手持银色录音笔，冷色调高光。",
            "continuityState": { "dayIndex": 1, "weatherState": "晴", "generalState": "整洁利落" },
            "boundSceneRefs": ["ep1_s1", "ep1_s2"]
          }
        ]
      }
    ],
    "outlinePatch": {
      "containers": [
        {
          "op": "upsert",
          "containerType": "EPISODE",
          "containerId": null,
          "tempContainerKey": "ep_1",
          "index": 1,
          "title": "第一集",
          "summary": "林夏3秒打断假遗产宣读并逼退二叔。"
        }
      ],
      "scenes": [
        {
          "op": "upsert",
          "sceneId": null,
          "tempSceneKey": "ep1_s1",
          "parentContainerRef": "ep_1",
          "sceneCode": "1-1",
          "title": "主会议室",
          "location": "盛华集团顶楼会议室",
          "intExt": "内",
          "timeOfDay": "日",
          "summary": "林夏踹门扔出原件公证书打断宣读。",
          "purpose": "前90秒完成压制反杀",
          "beats": ["推门扔卷宗", "亮出时间差证据", "迫使二叔变脸"]
        },
        {
          "op": "upsert",
          "sceneId": null,
          "tempSceneKey": "ep1_s2",
          "parentContainerRef": "ep_1",
          "sceneCode": "1-2",
          "title": "走廊截击",
          "location": "电梯前玻璃长廊",
          "intExt": "内",
          "timeOfDay": "日",
          "summary": "林夏拦截准备转移母盘的二叔秘书并接到神秘来电。",
          "purpose": "收束本集悬念钩子",
          "beats": ["快步截住电梯口", "按键播放原始录音", "匿名电话接入形成悬念"]
        }
      ]
    },
    "screenplayPatches": [
      {
        "op": "upsert",
        "sceneId": null,
        "tempSceneKey": "ep1_s1",
        "episodeHeader": "第一集",
        "slugline": "1-1盛华集团顶楼会议室日内",
        "castList": ["林夏"],
        "sceneRequirements": ["集团会议室"],
        "propRequirements": ["钢笔录音笔"],
        "rawFormattedText": "△林夏一脚踢开双开木门，将蓝色卷宗甩到长桌中央。\n林夏（冷声）：先对笔迹再说话。"
      },
      {
        "op": "upsert",
        "sceneId": null,
        "tempSceneKey": "ep1_s2",
        "slugline": "1-2电梯前玻璃长廊日内",
        "castList": ["林夏"],
        "sceneRequirements": ["玻璃长廊"],
        "propRequirements": ["钢笔录音笔"],
        "rawFormattedText": "△林夏单手抵住将合的电梯门，拇指按下录音笔红灯。\n林夏（笑）：真正立遗嘱的人，昨晚还在医院醒过一次。",
        "isEpisodeEnd": true,
        "cliffhangerType": "信息揭示"
      }
    ],
    "assetPlanPatches": {
      "scenes": [
        {
          "assetKey": "asset_boardroom",
          "name": "集团会议室",
          "status": "supplement_image",
          "boundSceneRefs": ["ep1_s1"],
          "spatialDesign": {
            "doorWindowOrientation": "南侧全景落地玻璃窗，北侧双开胡桃木门",
            "keyLightPosition": "南窗强逆光配合顶棚冷白条灯",
            "landmarkProps": ["十米黑色石材会议长桌"],
            "colorAndMaterial": "冷灰石材、深胡桃木与银灰金属框"
          }
        },
        {
          "assetKey": "asset_corridor",
          "name": "玻璃长廊",
          "status": "supplement_image",
          "boundSceneRefs": ["ep1_s2"],
          "spatialDesign": {
            "doorWindowOrientation": "东侧整面幕墙玻璃，西侧金属电梯井",
            "keyLightPosition": "东侧天光斜射",
            "landmarkProps": ["拉丝不锈钢双开电梯门"],
            "colorAndMaterial": "浅灰水磨石与钢化玻璃"
          }
        }
      ],
      "props": [
        {
          "assetKey": "asset_recorder_pen",
          "name": "钢笔录音笔",
          "status": "supplement_image",
          "holderCharacterName": "林夏",
          "styleAndEra": "现代商务极简金属款",
          "material": "磨砂钛灰铝合金与镀铬笔夹",
          "scaleProportion": "长14厘米、直径1厘米",
          "physicalState": "笔帽顶端隐藏红色指示微灯正常点亮",
          "boundSceneRefs": ["ep1_s1", "ep1_s2"]
        }
      ]
    },
    "segmentAndPromptPatches": [
      {
        "sceneRef": "ep1_s1",
        "segmentIndex": 1,
        "durationSec": 4,
        "generationMode": "t2v",
        "targetVideoModel": "minimax_h3",
        "referenceBindings": {
          "sceneAndPropsFirst": ["asset_boardroom", "asset_recorder_pen"],
          "charactersAndLooksSecond": ["林夏:linxia_boardroom"]
        },
        "finalCompiledPromptZh": "竖屏9:16高反差电影感，会议室双开木门猛然推开，26岁米白西装女子林夏冷峻跨步掷出蓝色卷宗砸向黑石长桌正中，纸页四散飞起。"
      },
      {
        "sceneRef": "ep1_s1",
        "segmentIndex": 2,
        "durationSec": 18,
        "generationMode": "r2v",
        "targetVideoModel": "seedance_2_5",
        "referenceBindings": {
          "sceneAndPropsFirst": ["asset_boardroom"],
          "charactersAndLooksSecond": ["linxia_boardroom"]
        },
        "finalCompiledPromptZh": "中近景环摇绕拍会议长桌两侧，林夏双手撑桌前沿迎上落地窗逆光，冷声开口\"先对笔迹再说话。\"，桌面公章文件与众董事震惊反应清晰可见。"
      },
      {
        "sceneRef": "ep1_s1",
        "segmentIndex": 3,
        "durationSec": 26,
        "generationMode": "t2v",
        "targetVideoModel": "minimax_h3",
        "referenceBindings": {
          "sceneAndPropsFirst": ["asset_boardroom", "asset_recorder_pen"],
          "charactersAndLooksSecond": ["linxia_boardroom"]
        },
        "finalCompiledPromptZh": "稳定器跟拍林夏沿黑色石材长桌缓步推进，右腕机械表特写后拉至中景，她单手举起钛灰录音笔对准屏幕投影日期误差，窗外天光在镜片上冷冽反光。"
      },
      {
        "sceneRef": "ep1_s1",
        "segmentIndex": 4,
        "durationSec": 24,
        "generationMode": "t2v",
        "targetVideoModel": "minimax_h3",
        "referenceBindings": {
          "sceneAndPropsFirst": ["asset_boardroom"],
          "charactersAndLooksSecond": ["linxia_boardroom"]
        },
        "finalCompiledPromptZh": "俯拍略斜仰角切换正反打，林夏合拢文件夹利落转身走向北侧门厅，会议室内窃窃私语与空调低噪混响渐强。"
      },
      {
        "sceneRef": "ep1_s1",
        "segmentIndex": 5,
        "durationSec": 18,
        "generationMode": "t2v",
        "targetVideoModel": "minimax_h3",
        "referenceBindings": {
          "sceneAndPropsFirst": ["asset_boardroom"],
          "charactersAndLooksSecond": ["linxia_boardroom"]
        },
        "finalCompiledPromptZh": "背影跟拍，林夏推门大步跨入明亮玻璃长廊，西装下摆随步伐扬起。"
      },
      {
        "sceneRef": "ep1_s2",
        "segmentIndex": 1,
        "durationSec": 16,
        "generationMode": "i2v",
        "targetVideoModel": "google_omni_flash_1_2",
        "referenceBindings": {
          "sceneAndPropsFirst": ["asset_corridor", "asset_recorder_pen"],
          "charactersAndLooksSecond": ["linxia_boardroom"]
        },
        "finalCompiledPromptZh": "侧前方快步跟拍玻璃长廊，尖头高跟鞋清脆踏过水磨石地砖，不锈钢电梯门即将合拢之际林夏抬手稳稳抵住门边。"
      },
      {
        "sceneRef": "ep1_s2",
        "segmentIndex": 2,
        "durationSec": 28,
        "generationMode": "t2v",
        "targetVideoModel": "minimax_h3",
        "referenceBindings": {
          "sceneAndPropsFirst": ["asset_corridor", "asset_recorder_pen"],
          "charactersAndLooksSecond": ["linxia_boardroom"]
        },
        "finalCompiledPromptZh": "中景固定带微推，电梯门重新弹开，东侧斜射阳光勾勒林夏利落轮廓，她拇指按下录音笔红色指示微灯并清晰吐字反击。"
      },
      {
        "sceneRef": "ep1_s2",
        "segmentIndex": 3,
        "durationSec": 24,
        "generationMode": "t2v",
        "targetVideoModel": "minimax_h3",
        "referenceBindings": {
          "sceneAndPropsFirst": ["asset_corridor", "asset_recorder_pen"],
          "charactersAndLooksSecond": ["linxia_boardroom"]
        },
        "finalCompiledPromptZh": "极端特写焦点切换，从闪烁红光的录音笔虚化拉焦至林夏含笑却毫无温度的双眼，电梯冷光与幕墙日光形成冷暖对撞。"
      },
      {
        "sceneRef": "ep1_s2",
        "segmentIndex": 4,
        "durationSec": 22,
        "generationMode": "t2v",
        "targetVideoModel": "google_omni_flash_1_2",
        "referenceBindings": {
          "sceneAndPropsFirst": ["asset_corridor"],
          "charactersAndLooksSecond": ["linxia_boardroom"]
        },
        "finalCompiledPromptZh": "慢推收尾定格悬念，林夏手机屏幕亮起未知来电提示，她指尖停在接听键上方半秒微扬嘴角，环境脚步声骤然收静。"
      }
    ]
  }
}
```

> 上述 9 镜合计 `4 + 18 + 26 + 24 + 18 + 16 + 28 + 24 + 22 = 180s`，完整汇聚于 `第一集（EPISODE）` 时间线。

### 4.2 示例 B：电影台（`MOVIE`）单场独立规划与摄影锁直写

```json
{
  "operationId": "22222222-2222-4222-8222-222222222222",
  "target": {
    "kind": "new",
    "title": "旧钟表匠的夜",
    "platform": "MOVIE"
  },
  "patches": {
    "briefPatch": {
      "title": "旧钟表匠的夜",
      "genre": "年代剧情悬疑电影",
      "tone": "静谧压抑、暗调写实",
      "synopsis": "老钟表匠陈默在雨夜修完最后一只停摆十六年的怀表，决定独自走进车站。",
      "targetDurationMinutes": 105,
      "targetAudience": "院线文艺与悬疑观众"
    },
    "characterPatches": [
      {
        "op": "upsert",
        "characterId": null,
        "tempCharacterKey": "char_chenmo",
        "stage": "formal_archive",
        "name": "陈默",
        "profileTier": "CORE",
        "age": "62岁",
        "roleLabel": "男主",
        "identity": "老街修表匠",
        "positioning": "沉默克制的老手艺人",
        "goal": "确认怀表夹层字条的去向",
        "speechStyle": "字少声轻，句与句之间留白长",
        "baseVoiceReferenceOverride": "老年男低音，声带干燥略沙哑，呼吸沉缓带喉底共鸣",
        "profileFields": {
          "gender": "男",
          "identity": "老街修表匠",
          "height": "172cm",
          "bodyType": "微驼清瘦",
          "skinTone": "偏暗黄带老年斑",
          "hairStyle": "花白寸头",
          "hairColor": "灰白相间",
          "face": "深法令纹配沉静双眼",
          "features": "右眼常戴铜框单眼修表放大镜",
          "bodyTraits": "左手拇指关节粗大微弯",
          "topWear": "洗旧藏青布面工作衫配深灰毛线背心",
          "bottomWear": "深褐色灯芯绒长裤",
          "shoes": "黑色软底布鞋",
          "accessories": "老式黄铜单眼放大镜",
          "props": "精细黄铜镊子与铜壳怀表",
          "strengths": "双手极稳、耐性惊人",
          "weaknesses": "长期封闭自我不肯解释",
          "fears": "当年的误会再无当面说清的机会",
          "desires": "把怀表交还原主",
          "motives": "十六年守诺",
          "speechPace": "缓慢低沉，常只吐出三五字短句",
          "catchphrase": "发条紧过头会断。",
          "voiceTimbre": "低沉苍老的男中低音，声门闭合略松带柔和气沙与岁月磨砺质感",
          "emotionActions": "摘下铜放大镜放在丝绒垫上良久不动",
          "signatureActions": "借暖光台灯侧照校准擒纵轮"
        },
        "voiceProfile": {
          "timbre": "62岁老年男低音，低频厚实而气音干燥微哑，带平稳老练的腔体余韵",
          "pace": "极缓克制，开口前先有半声轻微叹气",
          "habitualTone": "淡定温和却暗藏决绝；试音台词：这根游丝偏了半毫米，当年要不是雨水进表壳，早该走到站了。",
          "catchphrase": "发条紧过头会断。"
        },
        "sceneLooks": [
          {
            "lookKey": "chenmo_workbench",
            "label": "修表台暖光工作服",
            "visualPromptZh": "62岁中国老年男性，藏青旧工作衫与灰毛线背心，花白短发，右眼摘下黄铜单眼放大镜，暖光台灯低照度电影质感。",
            "continuityState": { "dayIndex": 1, "weatherState": "暴雨夜", "generalState": "微疲惫专注" },
            "boundSceneRefs": ["scene_shop_1"]
          }
        ]
      }
    ],
    "outlinePatch": {
      "containers": [
        {
          "op": "upsert",
          "containerType": "ACT",
          "containerId": null,
          "tempContainerKey": "act_1",
          "index": 1,
          "title": "第一幕",
          "summary": "雨夜表店重开怀表。"
        }
      ],
      "scenes": [
        {
          "op": "upsert",
          "sceneId": null,
          "tempSceneKey": "scene_shop_1",
          "parentContainerRef": "act_1",
          "sceneCode": "1",
          "title": "修表店雨夜",
          "location": "老街陈记钟表铺",
          "intExt": "内",
          "timeOfDay": "夜",
          "summary": "陈默将怀表表调快五分钟后装盒，拿起雨伞出门。",
          "purpose": "以器物细节建立人物十六年的克制等待",
          "beats": ["低头调试齿轮", "掀开后盖看到泛黄字条", "合盖装盒撑伞离店"]
        }
      ]
    },
    "screenplayPatches": [
      {
        "op": "upsert",
        "sceneId": null,
        "tempSceneKey": "scene_shop_1",
        "slugline": "内景 老街陈记钟表铺 夜",
        "castList": ["陈默"],
        "sceneRequirements": ["老街陈记钟表铺"],
        "propRequirements": ["铜壳怀表"],
        "rawFormattedText": "△老台灯照着绿色绒布垫。陈默用镊子拔正秒针，把表调快五分钟。\n陈默（自语）：发条紧过头会断。\n△他合上铜盖，取下墙边黑布伞拉门走入雨夜。"
      }
    ],
    "assetPlanPatches": {
      "scenes": [
        {
          "assetKey": "shop_interior",
          "name": "老街陈记钟表铺",
          "status": "supplement_image",
          "boundSceneRefs": ["scene_shop_1"],
          "spatialDesign": {
            "doorWindowOrientation": "南侧格子玻璃临街木门，北侧木墙挂满旧挂钟",
            "keyLightPosition": "工作台绿色罩老台灯暖主光配窗外青蓝雨夜补光",
            "landmarkProps": ["绿绒垫修表长台", "满墙滴答作响的旧座钟"],
            "colorAndMaterial": "2700K琥珀钨丝暖光、暗绿绒布与深色老榆木"
          }
        }
      ],
      "props": [
        {
          "assetKey": "pocket_watch",
          "name": "铜壳怀表",
          "status": "supplement_image",
          "holderCharacterName": "陈默",
          "styleAndEra": "二十世纪末怀旧机械猎表",
          "material": "包浆紫铜外壳配玻璃镜面",
          "scaleProportion": "直径5厘米",
          "physicalState": "表壳边沿磨出暖铜亮色，后盖内侧贴有折痕字条",
          "boundSceneRefs": ["scene_shop_1"]
        }
      ]
    },
    "sceneDpLockPatches": [
      {
        "sceneId": "scene_shop_1",
        "enabled": true,
        "keyLightDirection": "桌面绿罩台灯右上45度硬暖主光，窗外雨夜青蓝弱逆光勾边",
        "contrastRatio": "8:1 高反差暗调",
        "colorTempKelvin": 2900,
        "defaultFocalMm": 50,
        "dofStyle": "SHALLOW",
        "aspectRatio": "2.39:1",
        "axisRuleNote": "180度轴线锁定于修表台面向街门侧，摄影机不越过工作台后墙。"
      }
    ],
    "segmentAndPromptPatches": [
      {
        "sceneRef": "scene_shop_1",
        "segmentIndex": 1,
        "durationSec": 14,
        "generationMode": "t2v",
        "targetVideoModel": "minimax_h3",
        "referenceBindings": {
          "sceneAndPropsFirst": ["shop_interior", "pocket_watch"],
          "charactersAndLooksSecond": ["陈默:chenmo_workbench"]
        },
        "finalCompiledPromptZh": "2.39:1宽银幕50mm浅景深电影质感，暴雨夜老街钟表铺幽暗安静，唯有绿罩老台灯投出2900K暖黄光圈，62岁老修表匠陈默俯身屏息，用精细镊子轻拨紫铜怀表游丝，四周挂钟滴答错落低响。"
      },
      {
        "sceneRef": "scene_shop_1",
        "segmentIndex": 2,
        "durationSec": 9,
        "generationMode": "i2v",
        "targetVideoModel": "veo_3_1",
        "referenceBindings": {
          "sceneAndPropsFirst": ["pocket_watch"],
          "charactersAndLooksSecond": ["chenmo_workbench"]
        },
        "finalCompiledPromptZh": "Extreme close-up under 2900K warm desk lamp in 2.39:1 cinema scope: weathered thumb of elderly watchmaker flips open tarnished brass pocket-watch back revealing a creased paper note, quiet rain ticking against glass outside. No subtitles."
      },
      {
        "sceneRef": "scene_shop_1",
        "segmentIndex": 3,
        "durationSec": 19,
        "generationMode": "t2v",
        "targetVideoModel": "minimax_h3",
        "referenceBindings": {
          "sceneAndPropsFirst": ["shop_interior", "pocket_watch"],
          "charactersAndLooksSecond": ["chenmo_workbench"]
        },
        "finalCompiledPromptZh": "2.39:1缓慢后拉长镜头，陈默摘下右眼铜放大镜放回绿绒垫，轻声开口\"发条紧过头会断。\"随后缓步起身关掉工作台灯，拉开门铃轻响的老木门撑开黑布伞步入冷蓝暴雨街巷。"
      }
    ]
  }
}
```

> 上述电影台剧本正文中虽然出现“把表调快五分钟”，但服务端仅按可拍表演动作与潜台词停顿独立定长为 **`14s + 9s + 19s = 42s`**，不会被台词时间词误判成 300s，也不会被机械均分为 5s 小块。

---

## 五、 Gemini Skill 同步检查清单

- [ ] **工具白名单同步**：确认 Gemini 端已彻底移除 `generate_character_voiceprint` 与任何视频渲染排队指令；所有图片/配音/视频渲染仅指导用户在工作站手动触发。
- [ ] **声音特色建档校验**：每次创建/深化角色必须写出 `profileFields.gender`、`age`、`profileFields.voiceTimbre`、`profileFields.speechPace`、`profileFields.catchphrase`、`voiceProfile`（`habitualTone` 含 20–35 字试音台词）、`speechStyle` 与 `baseVoiceReferenceOverride`。
- [ ] **直写作品集分段链路**：拆分镜头与编写分镜提示词时优先通过 `save_creative_work.patches.segmentAndPromptPatches` 提交，`referenceBindings` 严格遵循“先场景/道具 → 后人物/造型”，写入后核对回执中的 `portfolioSegmentsApplied`。
- [ ] **双轨体量对齐**：短剧台严格按 **单集 ~180s（150s–210s）** 归并到所属 `EPISODE` 时间线；电影台按每 `SCENE` 独立规划，不把台词时间词当成视频总长。
- [ ] **单镜时长区间**：单镜头允许 `3s–30s`（工作站共用选项 `5s / 10s / 15s / 30s`，默认 `15s`），按剧情节拍长短错落，禁止机械均分 5 秒。
- [ ] **错误码与冲突处理**：
  - `-32602`：Schema 校验失败，按 Zod 错误路径修正字段并用新 `operationId` 重试；
  - `CREATIVE_REVISION_CONFLICT`：先调 `get_creative_work` 读取最新 `revision`，合并不覆写后再提交；
  - `CREATIVE_BINDING_INVALID` / `CREATIVE_CAST_UNBOUND`：补齐场次引用、设计卡引用或正式角色名/造型绑定；
  - `CREATIVE_PORTFOLIO_VIDEO_LOCKED`：目标场次已有生成成片，先向作者确认是否保留成片或显式传入 `overwriteExistingVideos: true`。
