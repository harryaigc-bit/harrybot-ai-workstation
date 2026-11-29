# CR-08 L3 — the backup of an overwritten map is a durable file, and it is not lost on the way

Executor: Claude Code · Worktree `D:/hairuibo-worktrees/hairuibo-cr08-l2-l3` · Branch `feature/cr08-l2-l3-finalization`

## 1. Identifiers

| Item                                          | Value                                                                                                                                                       |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Base (reviewed report HEAD)                   | `f12731c3c14e302ff17ef2d80844ede39042dd4d` (original worktree, untouched)                                                                                   |
| First L2 + L3 commit                          | `e4d4d8e99c94d9c14bce307ffbb2f74786b6790f` — kept the backup only for the lifetime of the page (see §6)                                                     |
| Corrective commit / final validated candidate | `baf94dbbd1c5c985e18dfd5875cb633cef82c38b` — backup survives sidebar navigation, per project; element-level screenshots; **all evidence below ran on this** |
| Evidence / report commit                      | the child of `baf94db` that adds `docs/cr08/evidence/` and these reports                                                                                    |
| `CR08_L3_BACKUP_FILE_EXPORT`                  | **PASS**                                                                                                                                                    |
| `CR08_L3_UNSAVED_BACKUP_PRESERVATION`         | **PASS** (the only remaining loss path is quitting the application, which is disclosed in the UI and in §7)                                                 |

## 2. The defect (audit limitation L3)

`CR08_FINAL_INTEGRATION_AUDIT.md` §7: _"`replacedBackup` is returned through IPC but not saved as a file by the UI"_. An overwrite replaced a map's complete content (scene, terrain history, placements, recipes, dependency records, work association) and the only copy was a field in an IPC result the UI never kept.

## 3. Design

```
Overwrite committed (Main: one transaction, replacedBackup = exportMap of the replaced map, 1.1.0, refs-only)
   └─ Renderer store: pendingBackup = UNSAVED  ── also retained in memory per PROJECT (outlives the page)
        └─ Backup panel (in the import/export panel, under the result dialog) — "This backup has NOT been saved"
             ├─ [Save backup…] ──► IPC hairuibo:worldmap:backup-save {projectId, packageJson}
             │       Main: trusted sender → validate like an import (parse + integrity, writes nothing) →
             │       native save dialog → write + fsync → read back and compare → { SAVED, fileName, bytes, contentHash }
             │       cancelled dialog → { CANCELLED };  any write problem → error "…备份尚未保存…"
             ├─ SAVED     → "Backup saved as <file name>" (released from memory)
             ├─ CANCELLED / FAILED → stays, says NOT saved + reason, [Try saving again…]
             └─ [Discard the backup without saving] → the only deliberate way to lose it
```

| Component                                                                   | Responsibility                                                                                                                                                                                                                                                                                                                            |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/desktop/src/main/ipc/world-map-backup-file.ts` (new, Main only)       | `saveBackupFile(chooser, input)`: dialog → write (`'w'`, flush) → read back → byte comparison; `electronBackupChooser`: native `showSaveDialog` owned by the asking window, `.json` filter, `showOverwriteConfirmation`, default `<map>-backup-YYYYMMDD-HHMMSS.hairuibo-map.json` under Documents. Returns a **file name**, never a path. |
| `world-map-handlers.ts`, `world-map-ipc-guard.ts`, `ipc-contracts`, preload | New channel `WORLD_MAP_BACKUP_SAVE` (50th World Map channel, UI surface 24 → 25). Trusted sender required; not a project write (works in a read-only project); package validated by `WorldMapAppService.validatePackage` **before** any dialog opens.                                                                                     |
| `worldMapStore.ts`                                                          | `pendingBackup` state machine (`UNSAVED/SAVING/SAVED/CANCELLED/FAILED`), `saveBackup()`, `discardBackup()`, per-project retention (`retainedBackups`), guard against a second overwrite while a backup is unresolved (`UI_BACKUP_PENDING`).                                                                                               |
| `ImportExportPanel.tsx`                                                     | Backup panel, Overwrite disabled with an explanation while unresolved, result dialog pointing at the backup, overwrite confirmation wording ("offered as a package file you can save and import again").                                                                                                                                  |

**Why a new IPC channel (brief: avoid unless existing APIs cannot safely support it).** No save-dialog infrastructure existed; the existing export path is a browser download that cannot report cancellation or success; filesystem access must stay in Main. The channel carries package text in and a file name out; it exposes no path, handle or raw filesystem operation (the contract tests that forbid `sql|file|path|raw…` channel names still pass).

### Retention rules (the corrective commit)

- A backup is recorded **at commit time under the project the commit was made for**, even if the page was left or the project changed while the commit ran.
- A new store (page mounted again) restores it **only for the same project id**; another project never shows it (store tests and Electron L3-03b).
- It is released only after a confirmed save (`SAVED`) or an explicit discard. `CANCELLED` and `FAILED` stay with their reason. A save whose outcome was never seen (page left while the dialog was open) is shown as **unsaved** — the safe reading.
- The guard "no second overwrite while a backup is unresolved" still applies after navigation.
- Memory only — no database, no file, no persisted state. Quitting the application loses an unsaved backup; the panel says so.

## 4. Brief → status

| Requirement of the brief                                                                                             | Status                                                                                                                                                                                                                                                                                                                                             |
| -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Save the complete overwritten-map backup as a portable package file                                                  | **Done** — saved file is the 1.1.0 package; its `contentHash` equals the hash of an export taken before the overwrite (Electron L3-06)                                                                                                                                                                                                             |
| Reuse existing infrastructure                                                                                        | Reused: package serializer/validator, error codes, trusted-sender guard, handler/guard/preload patterns, store/panel. New: native save dialog + verified write (nothing existed)                                                                                                                                                                   |
| Filesystem only in trusted Main/IPC                                                                                  | **Done**                                                                                                                                                                                                                                                                                                                                           |
| Preserve spatial objects, terrain history, Placement, recipes, dependency info, Work association, version, integrity | **Done** — the backup is the unmodified `replacedBackup`; native test L and Electron L3-06/L3-07 (5 objects, 2 terrain versions with recipes and placements, dependencies)                                                                                                                                                                         |
| Success message only after the file was saved                                                                        | **Done** — `SAVED` only after write + read-back; store/panel/Electron tests                                                                                                                                                                                                                                                                        |
| Cancel and failure never claim a durable backup                                                                      | **Done** — screenshots `08-l3-backup-failed.png`, Electron L3-04/L3-05                                                                                                                                                                                                                                                                             |
| Retain the backup for retry; warn if unsaved                                                                         | **Done**                                                                                                                                                                                                                                                                                                                                           |
| Do not silently discard the only backup while the app is open                                                        | **Done in `baf94db`** (sidebar navigation, project switch, in-flight save/commit); **not** in `e4d4d8e` (§6)                                                                                                                                                                                                                                       |
| Prefer saving before the destructive commit if a smaller safe change exists                                          | **Not implemented, deliberately.** `replacedBackup` is the lossless snapshot taken inside the commit transaction; a pre-commit export would add a mandatory dialog before every overwrite and a second source of truth. The remaining exposure is the window between commit and save, closed only by the user saving (or by the app staying open). |
| Do not silently overwrite an existing backup file                                                                    | **By the platform dialog**: unique time-stamped default name + `showOverwriteConfirmation`. The OS prompt itself was not driven (§5).                                                                                                                                                                                                              |
| Visible entry point in the existing import flow                                                                      | **Done** — Backup panel and a pointer in the import result                                                                                                                                                                                                                                                                                         |

## 5. Required tests → where they live

| #   | Required case                                                     | Automated                                                                                                                                                       | Real application (`cr08-l2l3-e2e.mjs`)                            |
| --- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| 1   | successful save                                                   | `world-map-backup-file.test.ts` "1. writes the package byte for byte…"; handler SAVED test; store "1. saving sends…"; panel "only a confirmed save shows saved" | L3-06                                                             |
| 2   | cancellation                                                      | backup-file "2. a cancelled dialog writes nothing"; chooser tests; handler CANCELLED; store "2."; panel "7."                                                    | L3-04 (dialog answered by the driver)                             |
| 3   | save failure                                                      | backup-file "3." ×3 (unwritable location, unreadable after write, differs after write); handler failed write; store "3."                                        | L3-05 (unwritable location); read-back faults are unit-level only |
| 4   | no backup when nothing was overwritten                            | native L "4."; store "4."; panel renders nothing                                                                                                                | L2-04, L3-07 ("importing a copy leaves no backup")                |
| 5   | complete saved package importable again                           | native L "1." (validates exactly like an import), "5+6." (re-import restores the replaced map; fingerprint equal)                                               | L3-07 (saved file imported through the normal flow)               |
| 6   | spatial objects + terrain history preserved                       | native L (7 objects, 2 versions, recipes, placements, 3 dependencies, work link)                                                                                | L3-06 (hash + counts), L3-07 (5 objects, 2 terrain versions)      |
| 7   | correct messaging when not saved                                  | panel tests ("NOT been saved", reason, "Try saving again…"); store tests                                                                                        | L3-04, L3-05; screenshots `07`, `08` (selected: `08`)             |
| —   | retention across navigation / project isolation / discard / guard | store: NAVIGATION ×2, PROJECT ISOLATION, SAVE, DISCARD, IN FLIGHT ×2, overwrite guard                                                                           | L3-03, L3-03b, L3-08                                              |

New automated cases for L3: 12 (`world-map-backup-file.test.ts`), 8 (`world-map-handlers.test.ts`: 7 written + 1 generated per-channel case), 1 guard, 1 preload (generated per-method case), 1 contract, 15 store, 9 panel, 5 in native section L. Together with the L2 cases (10 core, 9 native K, 2 panel) the full run grew from 6565 to 6638 tests (+73).

### Evidence classification

| Claim                                                                                         | Verified by                                                                                                                                                                     |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unsaved backup appears, with a warning and its contents                                       | **Real UI** (L3-02, `03-l3-backup-unsaved-with-result.png`)                                                                                                                     |
| Second overwrite blocked, also after returning to the page                                    | **Real UI** (L3-03, L3-03b, `04-l3-overwrite-blocked-plan.png`)                                                                                                                 |
| Survives sidebar navigation; another project shows nothing                                    | **Real UI** (L3-03b, `06-l3-backup-after-navigation.png`) plus store tests                                                                                                      |
| Cancel / failure / success handling                                                           | **Real UI buttons, native save dialog answered by the driver in Main** (FAULT injection) plus unit tests                                                                        |
| File content = replaced content; imports again                                                | **Real UI** (L3-06, L3-07)                                                                                                                                                      |
| Explicit discard ends it, nothing saved                                                       | **Real UI** (L3-08)                                                                                                                                                             |
| Read-back failure / mismatch, in-flight save and commit, restore of an unseen save as unsaved | **Unit tests with fault injection only**                                                                                                                                        |
| The operating-system save dialog and its overwrite prompt                                     | **Not exercised** (the dialog is replaced in Main by the driver; the options passed to it — JSON filter, `showOverwriteConfirmation`, time-stamped default name — are asserted) |

## 6. A defect found and fixed during this finalization

`e4d4d8e` stored the backup in the page-scoped store: clicking another sidebar entry destroyed the only copy while the application stayed open (the panel warned about it, which does not make it acceptable). Corrected in `baf94db` (§3, retention rules) with regression tests and Electron steps L3-03b/L3-08. The screenshots of `e4d4d8e` were viewport captures that missed the dialogs; they were replaced by element-level captures that were each opened and checked against the step they document. Nothing validated on `e4d4d8e` is claimed for `baf94db`; all validation was rerun on `baf94db`.

## 7. Remaining limitations of L3

1. **Quitting (or crashing) loses an unsaved backup**; no persistence by design. A renderer reload also loses it.
2. The backup is **refs-only** (exact asset-version SHA-256 records, no asset bytes): it re-imports into a project that has those assets (the original project does) and is blocked, fail-closed, in one that does not.
3. A save that was in progress when the page was left reads as unsaved afterwards; saving again may create a second file (harmless) or, in a narrow race, two dialogs.
4. No pre-commit save (§4).
5. After a project is closed, its retained backup stays in memory for the application session and reappears when the same project is opened again.
6. Windows, one machine; real native dialog not driven.
