# Pre-M14 Writing Desk — Professional Domain Design (DEC-01 + G-11)

Branch `pre-m14-writing-desk-professional`, from the verified baseline `7e19812` (code tested at `5d7dfc6`: 104 / 104 tasks, 5741 tests, 0 failed, 0 cached). The checkout, branch and tree were verified before starting (clean, no other task running). This document was written and committed (`6a91705`) **before** the implementation. After delivery the "Implementation status" column of §16 was updated and §19 records where the implementation deliberately differs from the first draft.

Authority order: latest user-approved requirements > later design supplements > verified contracts > sealed milestones > audit recommendations. The user delegated the technical and professional design of the Writing Desk domain to this task; the eight-tab navigation, Movie / Short Drama identity, canonical ownership, existing user-visible workflow, sealed contracts, FACS / 3D scope and the no-paid-AI policy were not changed.

## 1. Product objectives

1. A professional, film-production-oriented Writing Desk backend for **Movies and Short Dramas** that stores everything the approved eight tabs show, without creating a second story system.
2. One **canonical identity**: every Writing Desk record belongs to a Story (= the 作品 / Work, locked category Movie or Short Drama) of one Project.
3. A clear line between **confirmed canon**, **draft ideas**, **author notes**, **analysis** and **AI suggestions**, so that nothing generated can silently become story fact.
4. A **read-only story context** that Director Core / the M09 fact bridge can consume later, with provenance on every item.
5. Additive, backward-compatible, transactional persistence that survives clone, export / import and project upgrade.

## 2. Confirmed approved requirements (sources read)

| Source                                                   | What it fixes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `writing.html` (approved Open Design prototype)          | Eight tabs `故事｜大纲｜剧本｜人物｜世界观｜资料｜时间线｜分析`; data model per work: `story`, `outline` (幕 → 序列 → 场 → Beat), `script`, `cast` (姓名, 身份标签, 故事定位, 在故事中的目标, 关联场次), `world.rules` (规则名称 + 规则内容), `world.factions` (名称, 性质, 核心成员), `assets` (资料: name, kind, size; "正式文件由 Asset Engine 管理，剧本可直接引用"), `timeline.events` (故事内时间, 事件名称, 关联场), `timeline.lanes` (角色轨道 with state nodes), analysis = counts only ("分析项与自动检查的内容尚未冻结"), 评论 / 备注 panel anchored to scenes |
| 写作台 UI 回退与重构修改指令                             | U2 = fixed 作品 list, U3 = eight tabs; 作品类别 locked at first choice with the bound 角色库合集 and 作品集作品 and synchronized names; empty states for every tab                                                                                                                                                                                                                                                                                                                                                                                                        |
| 写作台 尺寸与专注模式 / UI 补充修改指令                  | layout, focus mode, collapsible navigation (UI only)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `workspace-memory-design.md`                             | business data lives in the Project database; UI workspace state is separate and never replaces persistence                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `prompt-mention-design.md`                               | a 作品集 timeline **Segment** is a production timeline section, different from the ≤ 15 s Prompt / Render sub-segment used for video generation                                                                                                                                                                                                                                                                                                                                                                                                                           |
| M09 `A02_FACT_BRIDGE_REPORT.md`, `A03_CONTEXT_REPORT.md` | the sealed fact bridge reads Story / Screenplay / Scene / Character / Location / Asset through public services with source ids, fingerprints and explicit GAPs                                                                                                                                                                                                                                                                                                                                                                                                            |

Explicit statements that shape the design: world rules "属于 Story Engine"; factions are "正式阵营 / 组织事实" that 作品关系图 reads; 资料 files are owned by the Asset Engine; story events are "按故事内时间排列 … 与场 / Beat 关联"; the character-state tab "观察角色在故事进程中的状态".

## 3. Exact eight-tab responsibility mapping

| Tab    | Responsibility                                   | Canonical owner                                                | Status before this task |
| ------ | ------------------------------------------------ | -------------------------------------------------------------- | ----------------------- |
| 故事   | premise, positioning, 主题, 核心冲突, 体量与受众 | Story (`t_story`) + `StoryProfileService`                      | EXISTING (G-11)         |
| 大纲   | 幕 / 序列 / 场 / Beat, Scene Card, Beat Card     | Story Engine outline + profile / purpose / Beat title          | EXISTING (G-11)         |
| 剧本   | screenplay text, versions                        | Screenplay Engine (`script:*`)                                 | EXISTING (G-06)         |
| 人物   | story-side character fields, 关联场次            | Character Engine + `StoryCastService`                          | EXISTING (G-11)         |
| 世界观 | 世界规则, 阵营 / 组织 (+ background setting)     | **new** `WorldEntry`                                           | NEW                     |
| 资料   | research and reference material                  | **new** typed `Note` (kind RESEARCH) + Asset Engine references | NEW                     |
| 时间线 | 故事事件, 角色状态变化                           | **new** `Event`, **new** `ArcPoint`                            | NEW                     |
| 分析   | overview counts (derived)                        | computed on demand, never stored                               | NEW (read only)         |

The comment / remark panel (评论 / 备注) is served by `Note` kinds COMMENT and NOTE anchored to a scene, beat, character, world entry, event or script document.

## 4. Existing architecture inventory (reused, not duplicated)

| Concern                   | Existing owner                                                            | Used by the Writing Desk as                                                                                 |
| ------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Work / Story              | `StoryService`, `WorkLinkService` (`t_story`, `t_work_link`)              | the single owner id (`story_id`) of every new record                                                        |
| Outline                   | `t_story_act / sequence / scene / beat`                                   | event and note anchors; narrative order is **derived** from the outline order                               |
| Screenplay                | `screenplay-engine`, `t_script_document`                                  | note anchor (document), word count for the overview; text is never copied                                   |
| Characters                | Character Engine (`t_character`, `t_character_state`), `StoryCastService` | link target; no profile is duplicated                                                                       |
| Relationships             | G-08 `t_char_relation`                                                    | optional link of an arc point ("event-driven relationship change")                                          |
| Character timeline        | M05 `t_character_timeline_event` (project-wide, library "角色时间线" tab) | **not reused for story events** (§11); stays the character library's own biography timeline                 |
| Assets                    | Asset Engine, `t_asset_reference (domain, target type, target id, role)`  | attachments of notes through the existing polymorphic reference; scene assets already use `STORY` / `SCENE` |
| Locations                 | Location Engine (`t_location`)                                            | link target of world entries; not copied                                                                    |
| Portfolio                 | M10 production state                                                      | untouched; `works[].id` equals the story id                                                                 |
| Director / prompt context | sealed M09 fact bridge                                                    | not modified; the new context service is a separate read-only projection                                    |
| Pre-M14 profile fields    | `StoryProfileService`, `t_cast_member`, Beat title                        | unchanged                                                                                                   |

## 5. Proposed domain model (decision matrix for the six reference concepts)

The prior proposal named `WorldRule`, `Organization / Faction`, `WorldFact`, `StoryEvent`, `CharacterStateChange`, `StoryNote`. They were evaluated against the criteria in the instruction (expressive power, stable identity, consistency, extensibility, low duplication, efficiency, AI readiness, maintainability, migration safety). Result:

| Reference concept      | Decision                                                                                                    | Reasoning                                                                                                                                                                                                                                                              |
| ---------------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WorldRule              | **Consolidated** into `WorldEntry`, kind `RULE`                                                             | same shape as factions and background facts (title, body, canon status, links); a separate table would duplicate lifecycle code                                                                                                                                        |
| Organization / Faction | **Consolidated** into `WorldEntry`, kind `FACTION`, plus typed links to characters (members, with a role)   | the prototype needs 名称 / 性质 / 核心成员; the 作品关系图 must read members as real character references, not as free text                                                                                                                                            |
| WorldFact              | **Consolidated** into `WorldEntry`, kind `SETTING` with a free `subtype` (社会, 文化, 科技, 超自然, 历史 …) | covers setting, history, culture and technology without fantasy-only assumptions; realistic modern and historical dramas use the same kind                                                                                                                             |
| StoryEvent             | **Dedicated entity** `Event` with typed links to scenes, beats and characters                               | `CharacterTimelineEvent` is project-wide, belongs to the character library and has no scene link; changing it would alter an M05 contract and mix two products                                                                                                         |
| CharacterStateChange   | **Dedicated entity** `ArcPoint`                                                                             | `CharacterState` is a full appearance / profile snapshot owned by the library; a dramatic transition (信任 → 怀疑) is lighter, story-scoped and event-driven; optional links to a `CharacterState` and a `t_char_relation` row connect them without duplicating either |
| StoryNote              | **Kept** as one generic typed `Note`                                                                        | one table with a `kind` replaces separate research / comment / continuity / analysis tables; anchors are typed foreign keys; attachments reuse the Asset Engine reference                                                                                              |

Deferred (no approved requirement, would be speculative): per-character motivation / internal-conflict columns (represented today by character-anchored `NOTE` entries and by arc-point dimensions `GOAL`, `BELIEF`), absolute calendar dates, event-to-event causal links (a text `consequences` field and arc points carry consequences), relationship graphs between factions, and any model-driven extraction.

Table names use the prefix `t_wd_` (Writing Desk). The prefix `t_story…` is deliberately avoided: the sealed M06 down-migration check enumerates `t_story%` tables.

```text
t_story ──< t_wd_world_entry ──< t_wd_world_link >── t_character / t_location
   │            (kind RULE | FACTION | SETTING; status; origin)
   ├──< t_wd_event ──< t_wd_event_link >── t_story_scene / t_story_beat / t_character
   │       (time_label, chrono_order, consequences; status; origin)
   ├──< t_wd_arc_point >── t_character (required), t_wd_event, t_story_scene,
   │       t_char_relation, t_character_state   (all optional, SET NULL)
   └──< t_wd_note (kind; one optional anchor: scene | beat | character | world entry | event | script document)
            └── assets: t_asset_reference (STORY / STORY_NOTE / <note id> / role)
```

## 6. Entity ownership

| Entity           | Owner                          | Identity | Deleted when                                                                                                  |
| ---------------- | ------------------------------ | -------- | ------------------------------------------------------------------------------------------------------------- |
| `WorldEntry`     | the Story (Work)               | own uuid | its story is hard-deleted (cascade) or the author deletes it                                                  |
| `WorldLink`      | the entry                      | own uuid | the entry, the character or the location is deleted (cascade)                                                 |
| `Event`          | the Story                      | own uuid | as above                                                                                                      |
| `EventLink`      | the event                      | own uuid | the event, scene, beat or character is deleted (cascade)                                                      |
| `ArcPoint`       | the Story and one Character    | own uuid | the story or the character is deleted (cascade); event / scene / relation / state links fall back to NULL     |
| `Note`           | the Story                      | own uuid | the author deletes it; a deleted anchor turns the note into a story-level note (SET NULL), no content is lost |
| asset attachment | the Asset Engine reference row | existing | detached with the note; the Asset itself is never deleted by the Writing Desk                                 |

A story is soft-deleted by `StoryService`; Writing Desk reads require a live story, so soft-deleted stories hide their records and do not expose orphans. Cross-project use is impossible: every row carries `project_id`, every service call filters by it, and every link target is checked to belong to the same Project.

## 7. Relationships and lifecycle

- All writes run in one transaction; a failed write leaves no partial row or link.
- Clone, backup / restore and export → import remap story, character, scene, beat, location, relation, character-state and script-document ids together through the existing project-core remap (`STORY_REMAP_TABLES`); asset reference targets of type `STORY_NOTE` are added to the Asset contributor's target-table map.
- Movie and Short Drama use the same tables. A Short Drama's episodes are the story's acts (portfolio divisions of kind `EPISODE`); an event or note anchors to the same scene / beat ids either way. Nothing mixes data between stories because every query is `story_id`-scoped.
- The 作品 lock (`setWorkCategory`) is unchanged and is reused as is: new records attach to the same story id before or after the lock.

## 8. Canon, draft and origin

Every `WorldEntry`, `Event` and `ArcPoint` carries two independent attributes:

- `status`: `CANONICAL` (confirmed story fact), `DRAFT` (idea under consideration), `SUPERSEDED` (replaced, kept for history).
- `origin`: `USER` (written by the author), `IMPORTED`, `AI_SUGGESTION` (produced by a model).

Rules enforced by the service, not by the UI: an `AI_SUGGESTION` record can only be created as `DRAFT`; the Renderer-facing IPC channels cannot set `origin` at all (always `USER`) so no UI path can fabricate a suggestion; `DRAFT → CANONICAL` is an explicit update by the author and stamps `confirmed_at`; nothing promotes automatically. `Note` has an `origin` too (analysis produced by a model is `AI_SUGGESTION`); notes are not canon.

## 9. Story and character continuity

Continuity is carried by three structured things instead of prose: world entries with `CANONICAL` status (constraints), events with a chronological key (what happened when), and arc points (how a character changes). `CONTINUITY` notes record observations by the author. An arc point may reference the event that caused it, the scene that shows it, the `CharacterState` snapshot it corresponds to, and the `t_char_relation` that changes (the relation must involve that character). Character development state is dramatic / story context; it is never FACS intensity and shares no table with the FACS branch.

## 10. Worldbuilding model

`WorldEntry { kind RULE | FACTION | SETTING, title, body, subtype, status, origin }` plus `WorldLink { character | location, role }`. Faction members and character affiliations are character links with a role (首领, 成员, 顾问 …); places a setting or faction is tied to are location links. Superseded entries stay readable but are excluded from the default listing and from the default Director context. No fantasy-only vocabulary is baked in: `subtype` is free text.

## 11. Event and timeline model

`Event { title, description, consequences, time_label, chrono_order, status, origin }`, linked to scenes, beats and participating characters.

- **Chronological story order** = `chrono_order` (author-controlled integer, default append) together with the free `time_label` ("第三天夜", "三年前"). No absolute date is invented or required.
- **Narrative presentation order** = derived: the smallest position, in the story's outline order, of the scenes the event is linked to (`null` when unlinked). It is never stored, so reordering scenes cannot make it stale.
- **Scene / Beat position** = the links themselves.
- **Consequences** = the `consequences` text plus the arc points that reference the event.
- The existing story timeline service and the M05 character timeline are not changed. A 作品集 timeline Segment is a production section and has nothing to do with these events; this model never creates or reads Segments or Prompt / Render sub-segments.

## 12. Notes and analysis model

`Note { kind RESEARCH | NOTE | COMMENT | CONTINUITY | ANALYSIS, title, body, origin, resolved_at, one optional anchor }`.

- 资料 = notes of kind `RESEARCH`; a file is attached through the Asset Engine reference (`STORY` / `STORY_NOTE`, role `REFERENCE` or `ATTACHMENT`). Only references and Writing Desk metadata are stored here.
- 评论 / 备注 = `COMMENT` (with `resolved_at` for review remarks) and `NOTE` anchored to a scene, beat, character, world entry, event or script document.
- `ANALYSIS` notes are analysis the author chose to **save**; the 分析 tab itself shows an **ephemeral computed overview** (counts) that is never stored.

## 13. Director Core context contract (read-only)

`WritingDeskContextService.build(projectId, storyId, options)` returns a typed, deterministic projection. It does not write, calls no model and does not touch any sealed package.

- Sections: story profile, outline with scene purposes / Beat titles, cast with positioning and goals, character relations, world entries, events (with both orders), arc points, notes, research attachments (asset ids and versions only), script document ids (text stays in the Screenplay Engine and is read by the sealed bridge).
- Every item carries `provenance` ∈ `CANONICAL_FACT`, `DRAFT_CONTENT`, `USER_NOTE`, `ANALYSIS_RESULT`, `AI_SUGGESTION`, its source entity type and id, and `updatedAt`.
- Mapping: story / outline / cast / relation data and `CANONICAL` (author-confirmed) world entries, events and arc points → `CANONICAL_FACT`; `DRAFT` ones → `DRAFT_CONTENT`; an unconfirmed record or note produced by a model (origin `AI_SUGGESTION`) → `AI_SUGGESTION`; notes → `USER_NOTE`; saved analysis → `ANALYSIS_RESULT`. A suggestion becomes `CANONICAL_FACT` only after the author confirmed it (`status` `CANONICAL`, `confirmed_at` set); its `origin` stays visible in the item data. `SUPERSEDED` items are history and are never included.
- Drafts, suggestions and notes are included only on request (`includeDrafts`, `includeSuggestions`, `includeNotes`, default off), so a generated interpretation can never overwrite or masquerade as canon.
- `fingerprint` = SHA-256 of the canonical JSON, `gaps[]` lists missing optional parts. A future adapter maps this contract to the sealed Director Core input; that adapter is documented here and **not implemented**.

## 14. Data migration plan

One additive migration `pre_m14_g11_writing_desk_domain` (PROJECT scope, after `pre_m14_g11_work_link`): creates the six tables, indexes and CHECK constraints; changes no existing table, row or constraint; nothing is backfilled or guessed. Rollback drops only the new tables and triggers. Existing projects upgrade by running the migration chain; tests apply the whole prior chain first, seed data, then the new migration, and compare existing rows.

## 15. IPC / Preload implementation plan (delivered, see §16)

One channel group `WRITING_CHANNELS` (`hairuibo:writing:*`), served through the project-scoped registrar (trusted sender → exact schema → open Project → project id match → read-only refusal). 23 channels: world (6), event (6), arc (4), note (6), overview (1). Details and Preload names in §16.

## 16. Field mapping

`IMPLEMENTED` marks a name introduced and delivered by this task (it was `PROPOSED` in the first draft, commit `6a91705`); `EXISTING` marks one that was already in the repository.

| Approved UI operation                                                                     | Canonical owner          | Domain entity                      | Read service                                                      | Write service                                                                      | IPC channel                                                                                       | Preload method                                                                                                                | Persistence                       | Validation                                                                            | Status      |
| ----------------------------------------------------------------------------------------- | ------------------------ | ---------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------- | ----------- |
| 世界观 → 世界规则 list                                                                    | Story                    | WorldEntry (RULE)                  | `WritingWorldService.list` IMPLEMENTED                            | —                                                                                  | `hairuibo:writing:world-list` IMPLEMENTED                                                         | `listWritingWorld` IMPLEMENTED                                                                                                | `t_wd_world_entry`                | story in Project                                                                      | IMPLEMENTED |
| 添加 / 编辑 / 删除规则 (规则名称, 规则内容)                                               | Story                    | WorldEntry                         | —                                                                 | `create / update / delete` IMPLEMENTED                                             | `world-create`, `world-update`, `world-delete` IMPLEMENTED                                        | `createWritingWorldEntry`, `updateWritingWorldEntry`, `deleteWritingWorldEntry` IMPLEMENTED                                   | `t_wd_world_entry`                | title 1–200, body ≤ 20000, kind, status / origin rules                                | IMPLEMENTED |
| 阵营 / 组织 (名称, 性质)                                                                  | Story                    | WorldEntry (FACTION)               | same                                                              | same                                                                               | same                                                                                              | same                                                                                                                          | `t_wd_world_entry.subtype` = 性质 | subtype ≤ 100                                                                         | IMPLEMENTED |
| 阵营 核心成员                                                                             | Character Engine         | WorldLink → `t_character`          | `list` returns links                                              | `addLink / removeLink` IMPLEMENTED                                                 | `world-link-add`, `world-link-remove` IMPLEMENTED                                                 | `addWritingWorldLink`, `removeWritingWorldLink` IMPLEMENTED                                                                   | `t_wd_world_link`                 | character of the same Project, once per entry                                         | IMPLEMENTED |
| 资料 list / filter by kind                                                                | Story + Asset Engine     | Note (RESEARCH) + asset references | `WritingNoteService.list` IMPLEMENTED                             | —                                                                                  | `note-list` IMPLEMENTED                                                                           | `listWritingNotes` IMPLEMENTED                                                                                                | `t_wd_note`, `t_asset_reference`  | story in Project                                                                      | IMPLEMENTED |
| 添加资料 (file)                                                                           | Story + Asset Engine     | Note + AssetReference              | —                                                                 | `create`, `attachAsset` IMPLEMENTED (uses EXISTING `AssetReferenceService.attach`) | `note-create`, `note-attach-asset` IMPLEMENTED                                                    | `createWritingNote`, `attachWritingNoteAsset` IMPLEMENTED                                                                     | as above                          | asset of the same Project                                                             | IMPLEMENTED |
| 评论 / 备注                                                                               | Story                    | Note (COMMENT / NOTE) with anchor  | `list` (filter by anchor)                                         | `create / update / delete`                                                         | `note-*` IMPLEMENTED                                                                              | `…WritingNote…` IMPLEMENTED                                                                                                   | `t_wd_note`                       | at most one anchor, same story                                                        | IMPLEMENTED |
| 故事事件 list (故事内时间, 事件名称, 关联场)                                              | Story                    | Event + EventLink                  | `WritingEventService.list` IMPLEMENTED (returns `narrativeOrder`) | —                                                                                  | `event-list` IMPLEMENTED                                                                          | `listWritingEvents` IMPLEMENTED                                                                                               | `t_wd_event`, `t_wd_event_link`   | story in Project                                                                      | IMPLEMENTED |
| 添加 / 编辑 / 删除事件, 关联场 / Beat / 人物                                              | Story                    | Event, EventLink                   | —                                                                 | `create / update / delete / addLink / removeLink` IMPLEMENTED                      | `event-create`, `event-update`, `event-delete`, `event-link-add`, `event-link-remove` IMPLEMENTED | `createWritingEvent`, `updateWritingEvent`, `deleteWritingEvent`, `addWritingEventLink`, `removeWritingEventLink` IMPLEMENTED | same                              | link target of the same Project and story                                             | IMPLEMENTED |
| 角色状态变化 (角色轨道, 状态节点)                                                         | Story + Character Engine | ArcPoint                           | `WritingArcService.list` IMPLEMENTED                              | `create / update / delete` IMPLEMENTED                                             | `arc-list`, `arc-create`, `arc-update`, `arc-delete` IMPLEMENTED                                  | `listWritingArcPoints`, `createWritingArcPoint`, `updateWritingArcPoint`, `deleteWritingArcPoint` IMPLEMENTED                 | `t_wd_arc_point`                  | character in Project; relation involves the character; state belongs to the character | IMPLEMENTED |
| 分析 overview (幕, 序列, 场, Beat, 剧本字数, 人物, 世界规则, 阵营 / 组织, 资料, 故事事件) | derived                  | none (computed)                    | `WritingOverviewService.get` IMPLEMENTED                          | —                                                                                  | `overview-get` IMPLEMENTED                                                                        | `getWritingOverview` IMPLEMENTED                                                                                              | none                              | story in Project                                                                      | IMPLEMENTED |
| Director context                                                                          | derived                  | none                               | `WritingDeskContextService.build` IMPLEMENTED                     | —                                                                                  | none (main-process consumer)                                                                      | none                                                                                                                          | none                              | story in Project                                                                      | IMPLEMENTED |
| 故事 / 大纲 / 剧本 / 人物 / 版本 / 作品                                                   | existing                 | existing                           | existing                                                          | existing                                                                           | existing (`story:*`, `script:*`, `work:*`)                                                        | existing                                                                                                                      | existing                          | existing                                                                              | EXISTING    |

## 17. Explicit out-of-scope

Page layouts and any Renderer UI; model execution of any kind (no paid calls, no extraction, no generation); changes to FACS, 3D World Map, M09–M13 sealed code or integration branches; absolute calendars; event causality graphs; faction-to-faction relations; per-character motivation columns; persistence of the ephemeral analysis overview; UI workspace state (DEC-03); deleting a 作品 (G-11c).

## 18. Technical and product risks

| Risk                                                     | Mitigation                                                                                                                                                |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Polymorphic asset reference targets are not foreign keys | the service detaches references on note delete; the Asset contributor remaps `STORY_NOTE` targets; clone / import test covers it                          |
| Many foreign keys to remap on clone / import             | one remap entry per table, exercised by a clone and an export → import test                                                                               |
| Notes anchored to a deleted object                       | SET NULL keeps the note at story level; documented behaviour                                                                                              |
| Soft-deleted stories keep rows                           | reads require a live story; nothing leaks; hard delete is not offered                                                                                     |
| Scope creep into unapproved UI features                  | the channels expose only data the approved tabs show; extra capacity (SETTING kind, note kinds) is backend-only and is listed in the handoff as not bound |
| Future AI adapter overwrites canon                       | enforced in the service: AI origin is DRAFT-only, promotion is an explicit author update                                                                  |

## 19. Implementation notes (where the delivery differs from the first draft)

1. **Triggers instead of some foreign keys.** The sealed M05 and M06 down-migration checks run every PROJECT migration and then the `down` of an early one. SQLite refuses the next `DROP` when a table that still exists references an already dropped parent. M06 drops `t_story_beat` and `t_story_scene`, M05 drops `t_character_state`, before their other tables. Therefore `beat_id` (event links, notes), `scene_id` (event links, arc points, notes) and `character_state_id` (arc points) are plain columns, and the migration installs three triggers (`trg_wd_beat_deleted`, `trg_wd_scene_deleted`, `trg_wd_state_deleted`) that do exactly what the foreign keys would have done (delete the event link, or fall back to NULL). Rows, characters, stories, locations, relations, script documents, world entries and events keep real foreign keys. The two sealed tests were not touched and pass.
2. **Migration id.** `pre_m14_g11_writing_desk_domain`: the id must sort before `pre_m14_world_map_integration`, which a sealed test requires to run last.
3. **Soft deletion.** The Story Engine soft-deletes scenes and beats. Event links to a soft-deleted scene or beat are not shown (and no longer count for the narrative order), an arc point reads as having no scene, and a note anchored to one reads as a story-level note; the content is never lost.
4. **Provenance.** Refined as written in §13: an author-confirmed record that began as a suggestion is `CANONICAL_FACT`, and keeps `origin: AI_SUGGESTION` in its data.
5. **Asset target type.** `STORY_NOTE` was added to the Asset contributor's clone / import target map so attachments are remapped with their notes.
6. **No unapproved UI surface.** 23 channels only; `SETTING` entries and the `ANALYSIS` / `CONTINUITY` / `NOTE` kinds are backend capacity that the approved tabs do not show, and the handoff lists them as not bound.
