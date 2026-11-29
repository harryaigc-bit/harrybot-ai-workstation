# A02 sourced workstation fact bridge

Baseline: A01 checkpoint `0b8769b9da63135704a632668d09b4bf6c55349c`; branch `integration/m09`. Core2.1.1 and M08 seals unchanged.

The sole bridge reads existing public services through scoped ports, captures detached original typed values, validates IDs/ownership and projects finite Core fields. It creates no canonical Character, Location, Action, Expression, Dialogue or Asset store and performs no planning. Main session binding is assigned to A11.

| Source                                 | Read/projection and provenance                                                                                                                                                                                                               |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Project                                | Public ProjectRepository; original Project snapshot, stable project ID/name, observed revision                                                                                                                                               |
| Story/Screenplay/Scene                 | Public Story/Scene/Script services; ordered blocks, references, full authored snapshots and source revisions; finite chapter reference                                                                                                       |
| Character/Relationship                 | Public selected CharacterState and effective profile; preserve null versus empty text, independent state ID/revision; relationship prose remains sourced and explicitly unmapped                                                             |
| Location/environment/spatial/map       | Public services preserve original dimensions, local meter coordinates, degree orientation, environment, blocking detail, place, ordered waypoints and null map scale; corresponding absent Core slots are explicit GAPs                      |
| Asset/image/video/audio/costume/object | Public Asset metadata/version identity and per-asset ownership check; verified MIME selects media family; non-media facts remain in the snapshot with explicit GAP. Actual file transport and semantic reference binding are assigned to A06 |
| Action/Expression/Dialogue/Idiom       | Existing Global public services; original millisecond action timing, normalized AU intensity and authored observable effects; selected references carry source IDs. No invented AU strength conversion or unnamed effects                    |
| Explicit controls                      | Independent creativeProfile/professionalLevel/tokenMode/generationMode/targetModel/modelVersion/outputMode; mechanical projection separates planning options from later compilation selection, preserving omitted legacy profile             |

Missing optional facts are reported. Missing or unverified required roots/fields reject with a registered PRM error before Core. Host snapshots do not imply every original field has a Core semantic slot. A03 supplies the authored text/Script entry, A04 supplies profile switching, and A06 supplies actual media/semantic bindings; H05 remains stage-owned pending those stages and A11 retrieval.

## Ordinary upstream defects repaired

- Existing Location search ignored text and omitted soft deletion. The original repository now applies a parameterized literal filter and identical WHERE clauses to count/select before paging; original IPC forwards query. Database RED18/20 and IPC RED2/2 became GREEN62/62 and6/6.
- Official additive Dialogue migrations retain required legacy `name` and `speaker_role` columns while A16 public repositories omitted them. The real migrated-service tests exposed both NOT NULL failures. Minimal inserts derive the name from the owning DatabaseEntry and role from the owning ParticipantSlot when those legacy columns exist. Existing A16-only schemas continue to work. No historical migration changed or table recreated.
- pnpm12 persisted store configuration belongs in YAML (`storeDir`, `packageImportMethod: copy`), so this worktree explicitly owns `.tmp/m09/pnpm-store`. Generated broken links were moved into the worktree temp directory and restored. Tool versions/rules were not relaxed; isolated Node native binary was restored.

## Observed verification

Evidence lives in `.tmp/m09/logs/` and is execution evidence, not committed generated output.

- Fact bridge/control/required/spatial/library tests: 15/15; domain selection2/2; registered errors7/7.
- Core installed package/registry/root loader regression: 3/3; exact sealed inventory/pins unchanged.
- Database full: 43 files1320/1320; DatabaseEntry full: 12 files1095/1095; Desktop full: 21 files331/331; failed0.
- Affected six-package typecheck and lint: exit0, no reported warnings. Public dependencies/engine/domain build and package verification: exit0.
- Meaningful RED retained: fact public entry4 failures, selection2, missing required roots6, control projection1, real Dialogue schema failures, Location filtering/paging failures. All have corresponding GREEN evidence.
- Production Core imports remain root-only. M08 historical migrations and sealed tags remain unchanged.

`WORKSTATION_CORE_DATA_BRIDGE_PASS=YES`. This flag covers A02; it does not declare later transport, profile, persistence, IPC or UI stages complete.
