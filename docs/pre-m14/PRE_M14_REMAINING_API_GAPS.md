# PRE-M14 — Remaining API Gaps (after the complete remediation)

| Item   | Value                                                                                                                                                                                |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Branch | `pre-m14-complete-remediation` (previous edition: `pre-m14-g01-g02-core-interface-repair`)                                                                                           |
| Method | Every item re-checked against the code of this branch (handler registrations at runtime, channel registry, services, native tests, Electron run), not against the audit text.        |
| Detail | The complete register is `PRE_M14_FINAL_API_GAP_REGISTER.md`; channel inventory in `PRE_M14_FINAL_INTERFACE_ATLAS.md`; per-page binding contract in `PRE_M14_OPEN_DESIGN_HANDOFF.md` |

## 1. Closed (cumulative)

| Gap                                                                         | State                                                                        |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| G-01 / G-01b legacy error transport, sender guard                           | PASS (G-01c repaired: sealed Prompt / Portfolio rejections are decodable)    |
| G-02 secure project entry                                                   | PASS (G-02b repaired: Main-owned path boundary; DEC-10 picks the operations) |
| G-03 provider / model / credential                                          | PASS                                                                         |
| G-05 asset import                                                           | PASS                                                                         |
| G-06 screenplay IPC                                                         | PASS (autosave channels unserved, AI writing blocked)                        |
| G-07 ten libraries                                                          | PASS (whole-library package import / export not implemented)                 |
| G-08 character relationships                                                | PASS                                                                         |
| G-11 writing-desk alignment (作品 flow, Writing Desk domain; DEC-01 closed) | PASS (see `PRE_M14_WRITING_DESK_PROFESSIONAL_DESIGN.md`)                     |
| G-12 character AI integrity                                                 | PASS                                                                         |
| R-6 elevation mapping, R-13 2D background / reference                       | PASS                                                                         |

## 2. Still open

| ID                         | Kind                           | Needs                                                                                                                             |
| -------------------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| G-04 (DEC-04)              | BLOCKED_BY_USER_DECISION       | Persist the ComfyUI endpoint? (M12 is sealed session-only)                                                                        |
| G-13 (DEC-05)              | BLOCKED_BY_USER_DECISION       | 账号 / 订阅 / 更新 in this version?                                                                                               |
| DEC-02, 06, 07, 08, 09, 10 | BLOCKED_BY_USER_DECISION       | Library split and seeds; local software settings; map history; location anchor order; 生成任务 placement; project-page operations |
| G-10                       | BLOCKED_BY_EXTERNAL_DEPENDENCY | FACS expression authoring lives on the unmerged `codex/cf02-facs-production-runtime` line                                         |
| R-11, R-12                 | FUTURE_ENGINE_ONLY             | Renderer terrain streaming, 3D view / picking / geometric editing                                                                 |
| G-06c                      | BLOCKED_BY_USER_DECISION       | AI writing has no approved model execution path                                                                                   |

## 3. Documented limitations

G-03a, G-06b, G-06d, G-07b, G-07c, G-08b, G-11b, G-11c, G-12b: see the register, section 2.

Closed in the residual-blocker task: DEC-03 (device-local workspace state), G-01c, G-02b, and G-02c (project delete / duplicate / import / relocate in the bundled app). See `PRE_M14_FINAL_RESIDUAL_BLOCKER_REPORT.md`.
