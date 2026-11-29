# 09｜Google Flow（Veo 3.1 & Gemini Omni Flash 1.2）视频提示词规范

适用场景：需要将海瑞博工作站中的段落导演规划输出为可在 **Google Flow** 直接生成视频的提示词，或为 Director Core 编写 `google_flow_compatible` 渲染输出。

## 1. 模型与模式选型速查

Google Flow 目前主要使用两类底层视频模型：
- **Gemini Omni Flash 1.2**（Flow 默认模型）：支持 **3–15 秒**音画同出、Frames 首尾帧、Ingredients 多图与角色/风格参考、多轮编辑；成本更低，适合短剧高频试片与多段连续镜头。
- **Veo 3.1**（Lite / Fast / Quality）：标准 **8 秒**音画同出，电影质感与复杂光影/镜头语言表现强，支持原生 `16:9` 与 `9:16` 竖屏。

**模式对应关系（严格对齐工作站 `generationMode`）**：
- **`t2v` → Text to Video**：纯文本驱动，需写全 6 大要素。
- **`i2v` / `fl2v` → Frames to Video**：锁定首帧（及可选尾帧）；**只写运动、微表情、镜头变化与声音，禁止重复描述图片里已有的静态外观**。（注：工作站调用 `google_omni_flash_1_2` API 时，`fl2v` 时长硬上限为 **10s**。）
- **`r2v` → Ingredients to Video**：在 **Google Flow 网页端面板**推荐上传最多 **3 张**干净参考图（推荐分配：`1 主体/角色 + 1 关键道具 + 1 场景/风格`，上传顺序代表权重），正文用 `@资产名` 或 `reference image 1/2/3` 明确每个素材的职责。（若走工作站 `google_omni_flash_1_2` API 直调，硬上限为最多 6 张参考图 / 最多 2 位角色；11–15s 最多 1 段 `<=3s` 参考视频，3–10s 最多 3 段。）
- **高一致性组合打法（先图后视频）**：同时需要“锁定角色长相”和“精确构图”时，先用 Ingredients 生成满意的静态首帧图，再将该图作为首帧切入 `i2v` / `fl2v`（Frames to Video）。

## 2. Google Flow 标准提示词句序（黄金公式）

Google Flow 对**简洁、直接的英文自然句**响应最佳（不推荐 JSON 提示词，也不要堆砌抽象形容词）。标准结构如下：

```text
[Cinematography & Shot Type] + [Subject] + [Single Clear Action] + [Setting & Context] + [Lighting, Lens & Style] + [Audio & Dialogue (separate sentences)]
```

各模块写法要求：
1. **视频类型与镜头（Cinematography）**：开篇定调（如 `Realistic cinematic clip.`）+ 景别、机位、运镜（如 `Medium shot at eye level, slow dolly-in.`）。不要写内部坐标或焦距数字，改写为自然语言镜头感（如 `shallow depth of field, background bokeh`）。
2. **主体（Subject）**：给出 2–3 个具体可见特征；在多镜连续生成时，**锁死同一套人物描述词逐字复用**，只改动作与场景。在 `Frames` 模式下直接用 `The woman` / `He` 指代，不重写外貌。
3. **单一核心动作（Action）**：单个 8 秒片段只写 **1 个清晰的主动作**（动作开始 → 过程 → 落地结果），不要塞入 3 个以上复杂动作导致画面糊成一团。
4. **场景与时空（Context）**：地点、时段、天气与环境动态（如 `a rainy neon street in Tokyo at night, wet asphalt`）。
5. **光影与质感（Lighting & Style）**：主光来源、色温氛围与胶片/画面质感（如 `warm tungsten key light, subtle 35mm film grain, moody contrast`）。
6. **音频与对白（Audio & Dialogue — 必须独立成句）**：
   - Veo 3.1 / Omni 默认**每次都会生成声音**，不写声音模型就会自己瞎编。
   - **防烧录字幕规则**：写对白时优先使用**冒号而非双引号**（如 `She says: Wait for me.`），因为双引号在某些版本中容易诱导模型把台词文字直接烧录到画面上。台词控制在 1–2 句短句以内，确保 8 秒内能自然说完。
   - **中文对白写法**：画面描述保持英文，对白句明确指定语言（例如 `She looks up and says in Mandarin Chinese: 别回头，继续往前走。`）。
   - **排除项写法**：Omni 无独立 Negative Prompt 字段，需用简短直白句收尾（例如 `No dialogue. No background music. No subtitles.`）。

## 3. 四种常用模式可直接套用的标准模板

### 模板 A｜`t2v`（Text to Video · 完整电影/短剧单镜）
```text
Realistic cinematic clip. Medium two-shot at eye level, slow push-in. In a dim 1970s diner booth at night, a tired woman in her 30s with short dark hair and a beige trench coat slowly slides a worn brass key across the wooden table toward a tense young man in a rain-soaked jacket. She stops her hand on the table and holds his gaze. Warm tungsten overhead light, shallow depth of field, subtle 35mm film grain. Ambient sound: steady rain tapping on the window, faint hum of a refrigerator. She says: You left this behind. No background music. No subtitles.
```

### 模板 B｜`i2v` / `fl2v`（Frames to Video · 首帧/首尾帧驱动，严格做外观减法）
```text
Slow dolly-in from medium shot to close-up. The woman exhales slowly, lowers her eyes to the letter in her hands, and folds it tightly before looking sharply toward the doorway off-screen. Soft dust motes drift through the window light. Audio: crisp paper folding, a heavy wooden door creaking open in the distance, quiet room tone. No dialogue. No background music.
```
> 注意：使用首尾帧（`fl2v`）时，两张图应保持相近的机位与主光方向，正文只写从首帧自然演进到尾帧的过渡动作。

### 模板 C｜`r2v`（Ingredients to Video · 多图资产 `@` 绑定，最多 3 图）
```text
Medium tracking shot, handheld slight movement. @LinWan (from reference image 1) grips @BrassCompass (from reference image 2) tightly and walks briskly through @RainyAlley (from reference image 3), glancing back over her shoulder before ducking into a narrow doorway. Wet reflections under cold streetlamps, shallow depth of field. Audio: hurried footsteps splashing on wet stone, distant thunder, heavy breathing. She whispers in Mandarin Chinese: 他们追上来了。No background music. No subtitles.
```
> 注意：不要在正文中重新改写参考图里已固定的发型、五官或基础服装；若当前场次有**战损/污损连续性**，仅补充新增状态（如 `her coat sleeve is torn and smeared with mud`）。

### 模板 D｜`v2v` / `rv2v`（续接 / 局部编辑 · Omni Edit / Scene Extension）
```text
Seamless continuation from the previous clip's final frame and camera momentum. The camera continues tracking right as the man steps out from the shadows into the streetlight, wiping rain from his brow and stopping three paces away. Maintain the same wet night lighting and color grade. Audio: rain hitting the pavement, steady footsteps stopping on gravel. He says in Mandarin Chinese: 你不该一个人来这里。No subtitles.
```

## 4. 严禁进入 Flow 最终提示词的“脏内容”清单

在将海瑞博工作站提示词交付给 Google Flow 前，必须过滤掉以下内部数据：
- ❌ FACS 的 `AU` 编号（如 `AU12`、`AU4`）→ 必须已转写为镜头可见的微表情动作。
- ❌ 精确空间坐标与角度 JSON（如 `xMeters: 1.5, yawDegrees: 45`）→ 改写为前景/背景、左右、朝向与相对距离。
- ❌ H3 专属区块头（`===== 公共设定 =====`、`fully_preserved`、`[Shot 1] At 00:00.000,`）与工作站内部校验标记（`〔能力未验证〕`、`saved=true`）。
- ❌ 抽象心理独白或空泛词（如“充满电影感的悲伤与压迫感”）→ 改为具体眼神、呼吸、停顿、构图与现场声音。
