# M10 accepted production binding specification

Authority: user instruction `9d4214fe-f2f9-4de5-b815-4b746204d2b6`, 2026-10-10; complete A01–A14 continuously with stage checkpoints, ordinary repairs and final STOP. Frozen written interaction/business contract is authoritative. User clarification70dbe30d resolves UI source formally; full parsed handoff is frozen in M10_OPEN_DESIGN_CONTRACT.md. Formal M09 has no productionU1/U2/U3 implementation and user explicitly permits newReactA12. New functional connection must match the supplied frozen structure inside the current shell, never claim an absent component was preserved or undertake M14 visual redesign.

## Source ownership

Project owns scope/session/db/lifecycle. Existing Story and StoryAct identify work and divisions; PortfolioWork and ActOrEpisodeRef are production descriptors keyed by those existing IDs, no duplicate narrative titles/content. Explicit work kind MOVIE or SHORT_DRAMA determines ACT/EPISODE labels, separately from optional M09 Creative Profile. Existing StorySequence/StoryScene/Beat remain their original facts.

A new portfolio-production owner stores stable Timeline boundary nodes, business PortfolioSegment, reference bindings, production Shot instances, model GenerationSegment bindings, execution/result reference histories in a Project-only revisioned business snapshot. Workspace state is independently persisted, scoped by work/division, and contains route/selection/scroll/panels only; it must never embed business facts. Business段 is distinct from Sequence/Scene/Shot/GenerationSegment/task; 30/61/90/300/600+ seconds remain valid. Node boundaries/order are explicit and source scope is optional existing Scene ID, never inferred from model segmentation.

Prompt text, Core Version and ExecutionPackage remain canonical M09 archive data. M10 binding records only canonical IDs, adoption and scope/source evidence; data views resolve public M09 contracts. Director import retains an immutable public WorkspaceDirectorResult artifact/version/revision and Core source IDs; it never generates a second plan. New imported production Shot IDs are UUIDs, mapped to bounded public Core Shot IDs. Generation binding IDs are stable business UUIDs with the separate Core GenerationSegment ID and complete capability/model provenance.

## Persistence and transactions

Append a Project migration; never edit old M02–M09 migration bodies. Portfolio repository validates full identity graph and compares expected revision inside the commit transaction. Existing canonical M09 PromptWorkspaceRepository.save beforeCommit callback runs in its DB transaction: validated Portfolio prepared commit is performed there when an operation appends/edits/adopts Prompt or package, so both owners publish atomically without adding another Prompt repository or modifying its public contract.

Existing lifecycle contributors remap live Project/Story/Act/Scene/Character/Asset IDs; new Portfolio contributor declares only its owned snapshot and uses existing shared remap. Immutable historical Core origins/source IDs remain historical with explicit stale/GAP, not rewritten. Clone/import/backup/restore/relocate/delete plus failure rollback use existing public Project services.

Every external fact is resolved by existing scoped public owners before binding. Missing/deleted sources retain stable reference and explicit GAP; never borrow another project's same-looking record or manufacture asset. Invalid parent and cross-project/work/division/segment/Shot/package hierarchies are rejected at trust boundaries and persisted-state validation.

## Manual data and history

Bindings carry provenance and manual-confirmation state. Prompt generation/manual edits use existing M09 append-only Versions. Per-business-scope adoption is separate from latest generated Version. Changed local source/duration/profile marks the relevant binding stale/needs-regeneration and preserves old userEdited text. Replan imports an explicit new revision; confirmed manual Shot fields/order, character links, chosen Prompt Version and adopted video result stay preserved or acquire visible conflict, never silently overwritten.

Allowed production Shot edits are local label/notes/linked assets and ordering; original Core Shot archive and knowledge are immutable. Generation duration/ordering comes from existing createWorkspaceExecutionHandoff and a verified capability; unknown capability blocks generation execution. No global15s rule. Changing target recompiles accepted IR through existing M09 compileWorkspaceModel with specific shotId, no parsing/fact regeneration or Prompt translation.

Execution bindings point to exact canonical M09 package and Version, retain history with separate adopted reference, and validate target/capability. VideoResult bindings point to actual scoped Asset/Version or explicit local result reference; failed results carry failure state and no fabricated asset. Missing media produces GAP. No live SDK/ComfyUI/cloudGPU or stitching/export engine in M10.

## Main/preload/UI

Single existing ProjectSession owner. New typed Portfolio channels and boundary validators check UUID business IDs separately from bounded Core archive IDs. Main verifies all parents, read-only/closed/session/request/revision before and after async calls and inside atomic commits; sanitized wire errors. Renderer only typed preload and returned DTOs, no Node/SQLite/runtime Core.

U1 work list → U2 movie幕 or short-drama集 → U3 production. Linear timeline, short node labels, numbered-node delete and between-node+ open the corresponding business段. Segment management contains Prompt/Character/Shot regions; video stays as existing specified region, configurable TOP/BOTTOM with BOTTOM default. Character cards show real name/identity/portrait and matching-size add entry. Current app shell remains; no redesign. Business selection/draft/order/panels/scroll restoration persists across unmount/U1/U2/U3/project reopen/real restart; transient hover does not.

## Gates

Each exact user stage commit follows focused/affected tests, typecheck/lint and diff review; observed CLEAN then next stage. Fresh baseline distinguishes environment failures from product regressions. Final full workspace test count must exceed4962, failed0; Core integration/full reference1483; all typecheck/build/lint0/0/Prettier. Actual Electron Main/preload/Renderer Movie/ShortDrama E2E and restart, H3+nonH3, long段; native DB FK0/integrityok/crossproject0/global0. Preserve all M09/M08 tag objects. No final M10 tags, M11/M14 scope or false live vendor PASS. Hard Blocker only as specified by user.

## Authoritative UI additions

The full handoff contract is `M10_OPEN_DESIGN_CONTRACT.md`. U2 three-level navigation platform→work list→overview/幕集, explicit source character work snapshot+manual sync, node12Unicode-character cap/drag/noncrossing/add/delete/data-preservation, scales0.6/1/1.6, unlimited totalduration and source-independent generation limits, three panels1:1.35:1, video16:9/max~400px/BOTTOMdefault/TOP, actualsaving/saved/error, PromptWorkspace→Portfoliobinding/conflict path and all3window-size visual/Electron gates are mandatory. Business andWorkspace persistence are separate owners and revisions. Timeline displayScale is a persisted business display setting; restored views read it from business before applying Workspace viewport/selection, avoiding a second mutable business value in Workspace. User snapshots forCharacter are intentionally narrow, versioned Work projections with stableSourceIDs, never a secondCharacterlibrary; no auto-sync.
