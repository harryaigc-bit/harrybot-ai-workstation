# Pre-M14 Writing Desk — Interface Atlas

Rendered by `scripts/pre-m14/render-writing-desk-atlas.mjs` from the runtime-evidence inventory (`PRE_M14_FINAL_INTERFACE_ATLAS.csv`, see `PRE_M14_FINAL_INTERFACE_ATLAS.md` for the method). Every channel below is registered by one real `registerIpcHandlers()` call and reachable through the named Preload method. The design is `PRE_M14_WRITING_DESK_PROFESSIONAL_DESIGN.md`.

Whole registry at this commit: **585 channels, 577 served and exposed**, 8 declared and not served (script autosave ×3, AI writing ×5; see the gap register).

## 作品 (U2 list and header) — EXISTING (G-11) — 4 channels

| Preload method    | Channel                      | Status                |
| ----------------- | ---------------------------- | --------------------- |
| `createWork`      | `hairuibo:work:create`       | READY_FOR_M14_BINDING |
| `listWorks`       | `hairuibo:work:list`         | READY_FOR_M14_BINDING |
| `renameWork`      | `hairuibo:work:rename`       | READY_FOR_M14_BINDING |
| `setWorkCategory` | `hairuibo:work:set-category` | READY_FOR_M14_BINDING |

## 故事 — EXISTING (G-11) — 8 channels

| Preload method          | Channel                             | Status                    |
| ----------------------- | ----------------------------------- | ------------------------- |
| `getStoryProfile`       | `hairuibo:story:profile-get`        | READY_FOR_M14_BINDING     |
| `setStoryProfile`       | `hairuibo:story:profile-set`        | READY_FOR_M14_BINDING     |
| `createStory`           | `hairuibo:story:story-create`       | READY_FOR_M14_BINDING     |
| `deleteStory`           | `hairuibo:story:story-delete`       | READY_FOR_M14_BINDING     |
| `checkStoryDeleteGuard` | `hairuibo:story:story-delete-guard` | READY_FOR_M14_BINDING     |
| `getStory`              | `hairuibo:story:story-get`          | BOUND_IN_CURRENT_RENDERER |
| `listStories`           | `hairuibo:story:story-list`         | READY_FOR_M14_BINDING     |
| `updateStory`           | `hairuibo:story:story-update`       | READY_FOR_M14_BINDING     |

## 大纲 — EXISTING (G-11) — 31 channels

| Preload method             | Channel                                 | Status                    |
| -------------------------- | --------------------------------------- | ------------------------- |
| `createAct`                | `hairuibo:story:act-create`             | READY_FOR_M14_BINDING     |
| `deleteAct`                | `hairuibo:story:act-delete`             | READY_FOR_M14_BINDING     |
| `getAct`                   | `hairuibo:story:act-get`                | READY_FOR_M14_BINDING     |
| `listActs`                 | `hairuibo:story:act-list`               | BOUND_IN_CURRENT_RENDERER |
| `updateAct`                | `hairuibo:story:act-update`             | READY_FOR_M14_BINDING     |
| `createBeat`               | `hairuibo:story:beat-create`            | READY_FOR_M14_BINDING     |
| `deleteBeat`               | `hairuibo:story:beat-delete`            | READY_FOR_M14_BINDING     |
| `getBeat`                  | `hairuibo:story:beat-get`               | READY_FOR_M14_BINDING     |
| `listBeats`                | `hairuibo:story:beat-list`              | READY_FOR_M14_BINDING     |
| `listBeatTitles`           | `hairuibo:story:beat-title-list`        | READY_FOR_M14_BINDING     |
| `setBeatTitle`             | `hairuibo:story:beat-title-set`         | READY_FOR_M14_BINDING     |
| `updateBeat`               | `hairuibo:story:beat-update`            | READY_FOR_M14_BINDING     |
| `bindAssetToScene`         | `hairuibo:story:scene-asset-bind`       | READY_FOR_M14_BINDING     |
| `listSceneAssets`          | `hairuibo:story:scene-asset-list`       | READY_FOR_M14_BINDING     |
| `unbindAssetFromScene`     | `hairuibo:story:scene-asset-unbind`     | READY_FOR_M14_BINDING     |
| `addCharacterToScene`      | `hairuibo:story:scene-character-add`    | READY_FOR_M14_BINDING     |
| `listSceneCharacterRefs`   | `hairuibo:story:scene-character-list`   | READY_FOR_M14_BINDING     |
| `removeCharacterFromScene` | `hairuibo:story:scene-character-remove` | READY_FOR_M14_BINDING     |
| `updateSceneCharacterRef`  | `hairuibo:story:scene-character-update` | READY_FOR_M14_BINDING     |
| `createScene`              | `hairuibo:story:scene-create`           | READY_FOR_M14_BINDING     |
| `deleteScene`              | `hairuibo:story:scene-delete`           | READY_FOR_M14_BINDING     |
| `getScene`                 | `hairuibo:story:scene-get`              | READY_FOR_M14_BINDING     |
| `listScenes`               | `hairuibo:story:scene-list`             | READY_FOR_M14_BINDING     |
| `getScenePurpose`          | `hairuibo:story:scene-purpose-get`      | READY_FOR_M14_BINDING     |
| `setScenePurpose`          | `hairuibo:story:scene-purpose-set`      | READY_FOR_M14_BINDING     |
| `updateScene`              | `hairuibo:story:scene-update`           | READY_FOR_M14_BINDING     |
| `createSequence`           | `hairuibo:story:sequence-create`        | READY_FOR_M14_BINDING     |
| `deleteSequence`           | `hairuibo:story:sequence-delete`        | READY_FOR_M14_BINDING     |
| `getSequence`              | `hairuibo:story:sequence-get`           | READY_FOR_M14_BINDING     |
| `listSequences`            | `hairuibo:story:sequence-list`          | READY_FOR_M14_BINDING     |
| `updateSequence`           | `hairuibo:story:sequence-update`        | READY_FOR_M14_BINDING     |

## 剧本 — EXISTING (G-06) — 30 channels

| Preload method            | Channel                               | Status                |
| ------------------------- | ------------------------------------- | --------------------- |
| `—`                       | `hairuibo:script:autosave-configure`  | DECLARED_NOT_SERVED   |
| `—`                       | `hairuibo:script:autosave-force-save` | DECLARED_NOT_SERVED   |
| `—`                       | `hairuibo:script:autosave-get-state`  | DECLARED_NOT_SERVED   |
| `addScriptBlock`          | `hairuibo:script:block-add`           | READY_FOR_M14_BINDING |
| `removeScriptBlock`       | `hairuibo:script:block-remove`        | READY_FOR_M14_BINDING |
| `reorderScriptBlocks`     | `hairuibo:script:block-reorder`       | READY_FOR_M14_BINDING |
| `updateScriptBlock`       | `hairuibo:script:block-update`        | READY_FOR_M14_BINDING |
| `createScriptDocument`    | `hairuibo:script:document-create`     | READY_FOR_M14_BINDING |
| `deleteScriptDocument`    | `hairuibo:script:document-delete`     | READY_FOR_M14_BINDING |
| `getScriptDocument`       | `hairuibo:script:document-get`        | READY_FOR_M14_BINDING |
| `listScriptDocuments`     | `hairuibo:script:document-list`       | READY_FOR_M14_BINDING |
| `updateScriptDocument`    | `hairuibo:script:document-update`     | READY_FOR_M14_BINDING |
| `exportScript`            | `hairuibo:script:export`              | READY_FOR_M14_BINDING |
| `importScript`            | `hairuibo:script:import`              | READY_FOR_M14_BINDING |
| `getScriptMetrics`        | `hairuibo:script:metrics-get`         | READY_FOR_M14_BINDING |
| `getScriptNavigatorItems` | `hairuibo:script:navigator-get-items` | READY_FOR_M14_BINDING |
| `navigateScriptScene`     | `hairuibo:script:navigator-navigate`  | READY_FOR_M14_BINDING |
| `addScriptReference`      | `hairuibo:script:reference-add`       | READY_FOR_M14_BINDING |
| `removeScriptReference`   | `hairuibo:script:reference-remove`    | READY_FOR_M14_BINDING |
| `updateScriptReference`   | `hairuibo:script:reference-update`    | READY_FOR_M14_BINDING |
| `replaceInScript`         | `hairuibo:script:replace`             | READY_FOR_M14_BINDING |
| `bindScriptScene`         | `hairuibo:script:scene-bind`          | READY_FOR_M14_BINDING |
| `getScriptSceneBinding`   | `hairuibo:script:scene-get-binding`   | READY_FOR_M14_BINDING |
| `unbindScriptScene`       | `hairuibo:script:scene-unbind`        | READY_FOR_M14_BINDING |
| `searchScript`            | `hairuibo:script:search`              | READY_FOR_M14_BINDING |
| `applyScriptSync`         | `hairuibo:script:sync-apply`          | READY_FOR_M14_BINDING |
| `evaluateScriptSync`      | `hairuibo:script:sync-evaluate`       | READY_FOR_M14_BINDING |
| `createScriptCheckpoint`  | `hairuibo:script:version-checkpoint`  | READY_FOR_M14_BINDING |
| `listScriptVersions`      | `hairuibo:script:version-list`        | READY_FOR_M14_BINDING |
| `restoreScriptVersion`    | `hairuibo:script:version-restore`     | READY_FOR_M14_BINDING |

## 人物 — EXISTING (G-08, G-11) — 8 channels

| Preload method            | Channel                              | Status                |
| ------------------------- | ------------------------------------ | --------------------- |
| `createCharacterRelation` | `hairuibo:character:relation-create` | READY_FOR_M14_BINDING |
| `deleteCharacterRelation` | `hairuibo:character:relation-delete` | READY_FOR_M14_BINDING |
| `listCharacterRelations`  | `hairuibo:character:relation-list`   | READY_FOR_M14_BINDING |
| `updateCharacterRelation` | `hairuibo:character:relation-update` | READY_FOR_M14_BINDING |
| `addStoryCastMember`      | `hairuibo:story:cast-add`            | READY_FOR_M14_BINDING |
| `listStoryCast`           | `hairuibo:story:cast-list`           | READY_FOR_M14_BINDING |
| `removeStoryCastMember`   | `hairuibo:story:cast-remove`         | READY_FOR_M14_BINDING |
| `updateStoryCastMember`   | `hairuibo:story:cast-update`         | READY_FOR_M14_BINDING |

## 世界观 — NEW (DEC-01) — 6 channels

| Preload method            | Channel                              | Status                |
| ------------------------- | ------------------------------------ | --------------------- |
| `createWritingWorldEntry` | `hairuibo:writing:world-create`      | READY_FOR_M14_BINDING |
| `deleteWritingWorldEntry` | `hairuibo:writing:world-delete`      | READY_FOR_M14_BINDING |
| `addWritingWorldLink`     | `hairuibo:writing:world-link-add`    | READY_FOR_M14_BINDING |
| `removeWritingWorldLink`  | `hairuibo:writing:world-link-remove` | READY_FOR_M14_BINDING |
| `listWritingWorld`        | `hairuibo:writing:world-list`        | READY_FOR_M14_BINDING |
| `updateWritingWorldEntry` | `hairuibo:writing:world-update`      | READY_FOR_M14_BINDING |

## 资料 and 评论 / 备注 — NEW (DEC-01) — 6 channels

| Preload method           | Channel                              | Status                |
| ------------------------ | ------------------------------------ | --------------------- |
| `attachWritingNoteAsset` | `hairuibo:writing:note-attach-asset` | READY_FOR_M14_BINDING |
| `createWritingNote`      | `hairuibo:writing:note-create`       | READY_FOR_M14_BINDING |
| `deleteWritingNote`      | `hairuibo:writing:note-delete`       | READY_FOR_M14_BINDING |
| `detachWritingNoteAsset` | `hairuibo:writing:note-detach-asset` | READY_FOR_M14_BINDING |
| `listWritingNotes`       | `hairuibo:writing:note-list`         | READY_FOR_M14_BINDING |
| `updateWritingNote`      | `hairuibo:writing:note-update`       | READY_FOR_M14_BINDING |

## 时间线 (故事事件, 角色状态变化) — NEW (DEC-01) — 10 channels

| Preload method           | Channel                              | Status                |
| ------------------------ | ------------------------------------ | --------------------- |
| `createWritingArcPoint`  | `hairuibo:writing:arc-create`        | READY_FOR_M14_BINDING |
| `deleteWritingArcPoint`  | `hairuibo:writing:arc-delete`        | READY_FOR_M14_BINDING |
| `listWritingArcPoints`   | `hairuibo:writing:arc-list`          | READY_FOR_M14_BINDING |
| `updateWritingArcPoint`  | `hairuibo:writing:arc-update`        | READY_FOR_M14_BINDING |
| `createWritingEvent`     | `hairuibo:writing:event-create`      | READY_FOR_M14_BINDING |
| `deleteWritingEvent`     | `hairuibo:writing:event-delete`      | READY_FOR_M14_BINDING |
| `addWritingEventLink`    | `hairuibo:writing:event-link-add`    | READY_FOR_M14_BINDING |
| `removeWritingEventLink` | `hairuibo:writing:event-link-remove` | READY_FOR_M14_BINDING |
| `listWritingEvents`      | `hairuibo:writing:event-list`        | READY_FOR_M14_BINDING |
| `updateWritingEvent`     | `hairuibo:writing:event-update`      | READY_FOR_M14_BINDING |

## 分析 (computed overview) — NEW (DEC-01) — 1 channels

| Preload method       | Channel                         | Status                |
| -------------------- | ------------------------------- | --------------------- |
| `getWritingOverview` | `hairuibo:writing:overview-get` | READY_FOR_M14_BINDING |

Channels listed for the eight tabs and the 作品 header: 104. Character-library channels (`character:*`, `location:*`, `asset:*`) are used by the tabs but belong to their own pages; they are listed in the full atlas.

## Services (main process, `@hairuibo/story-engine` unless noted)

| Service                                              | Responsibility                                                                                      | Tables                                               |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `WritingWorldService`                                | 世界规则, 阵营 / 组织, background setting; character and location links                             | `t_wd_world_entry`, `t_wd_world_link`                |
| `WritingEventService`                                | 故事事件, chronological key, derived narrative order, scene / beat / character links                | `t_wd_event`, `t_wd_event_link`                      |
| `WritingArcService`                                  | 角色状态变化 (arc points) with event / scene / relation / state references                          | `t_wd_arc_point`                                     |
| `WritingNoteService`                                 | 资料, 评论 / 备注, continuity, saved analysis; Asset attachments through the Asset Engine reference | `t_wd_note`, `t_asset_reference` (existing)          |
| `WritingOverviewService`                             | computed 分析 overview                                                                              | none                                                 |
| `WritingDeskContextService`                          | read-only Director Core context with provenance                                                     | none                                                 |
| `StoryProfileService`, `StoryCastService`            | story profile, scene purpose, Beat title; story cast                                                | `t_story.metadata`, `t_cast_member` (existing, G-11) |
| `WorkLinkService` (`@hairuibo/portfolio-production`) | 作品 category lock, bound collection, 作品集 work                                                   | `t_work_link` (existing, G-11)                       |

## Director Core context (no IPC channel)

`WritingDeskContextService.build(projectId, storyId, { includeDrafts, includeSuggestions, includeNotes })` returns `WritingDeskStoryContext` (`schemaVersion: "hairuibo-writing-desk-context/1"`): story, outline, cast, relations, world, events, arc points, notes, script document ids, `gaps[]`, `fingerprint`. Each item has `provenance` ∈ `CANONICAL_FACT`, `DRAFT_CONTENT`, `USER_NOTE`, `ANALYSIS_RESULT`, `AI_SUGGESTION`. It is a main-process read-only boundary: it writes nothing, calls no model and imports no sealed Director Core or prompt package. Its adapter to the sealed Core input is documented in the design (§13) and not implemented.
