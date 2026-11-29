# C05 — Resource Lifecycle / Pre-validation Cleanup

Stage: **M08-CLEAN / C05**
Branch: `feature/m08-clean-final`
Principle: **ZERO FUNCTIONAL CHANGE** — no user-visible feature, business contract,
database semantics, Global/Project copy semantics, or IPC public contract is changed.
This stage closes a resource-lifecycle leak and audits (without rewriting) the existing
lifecycle pre-validation.

---

## 1. C05.1 — `closeProject` must dispose the cached `WorldMapAppService`

### 1.1 Defect (confirmed by reading the source, not guessed)

`registerWorldMapHandlers()` (`apps/desktop/src/main/ipc/world-map-handlers.ts`) keeps a
**per-session cached `WorldMapAppService`**:

- it is created lazily on the first World Map call for an open session;
- it is disposed when a **different** session id appears (`appFor()`);
- `registerWorldMapHandlers()` returns a teardown that disposes the cached service.

Two gaps meant a closed project's runtime state was never released while the app kept
running:

1. The Project **CLOSE** handler (`project-handlers.ts`, `PROJECT_CHANNELS.CLOSE`) only
   ran `await ctx.sessionService.close()`. It never told the World Map layer to drop its
   cached service.
2. The composition root (`handlers.ts`) called `registerWorldMapHandlers()` and
   **discarded its returned teardown**, so there was no shutdown disposal either.

Consequence: after **Close project** (without opening another project), the cached
`WorldMapAppService` — edit-session registries, undo/redo stacks, staged imports, event
listeners, prepared statements — stayed alive until a later open happened to replace it.
A reopen of the **same** project/session id reused the stale instance instead of starting
from a clean service.

### 1.2 Fix (minimal, composition-root friendly — no global mutable service singleton)

New decoupled notification bus `apps/desktop/src/main/ipc/project-close-hooks.ts`:

- `registerProjectCloseHook(hook): () => void` — runtime owners subscribe; returns an
  unsubscribe function.
- `notifyProjectClosed()` — the Project CLOSE handler fans the notification out. Hooks
  run synchronously and are isolated: a throwing hook is logged via `console.error` but
  does not block the remaining hooks or the close response.

The Project handler does **not** import the World Map graph (dependency inversion):

- `world-map-handlers.ts` registers its cached-service teardown as a project-close hook at
  registration time; the returned teardown now both disposes the cache **and**
  unsubscribes the hook (idempotent — disposing a null cache is a no-op).
- `project-handlers.ts` CLOSE calls `notifyProjectClosed()` immediately after
  `sessionService.close()` resolves.
- `handlers.ts` captures the World Map teardown and registers it on Electron
  `app.on('before-quit', ...)` for shutdown disposal.

After Close, the cache is `null`; the next World Map call for a reopened project builds a
fresh `WorldMapAppService`. Persistence is untouched — only in-memory runtime state is
released.

### 1.3 RED → GREEN evidence

New test file `apps/desktop/src/main/ipc/project-close-lifecycle.test.ts` (4 tests):

1. `project:close` invokes every registered close hook exactly once (and still calls
   `sessionService.close()`).
2. A throwing hook neither fails the close response nor prevents the other hooks.
3. Closing the project disposes the cached `WorldMapAppService`.
4. Reopening after close builds a **clean** service (the stale cached instance is not
   reused).

- **RED (before wiring):** all 4 failed — `dispose` called 0 times; reopen reused the
  cached instance (`createApp` called once instead of twice). Log:
  `.tmp/m08-clean/c05/red.txt`.
- **GREEN (after wiring):** 4/4 pass. Log: `.tmp/m08-clean/c05/green.txt`.

Test harness updates (test-only, no production contract change):

- `world-map-handlers.test.ts`: added `afterEach(() => h.dispose())` so each per-test
  registration unsubscribes the close hook it added (no cross-test hook accumulation).
- `handlers.test.ts` and `project-session-ownership.test.ts`: the mocked Electron `app`
  gains `on: vi.fn()` to match the real `app.on('before-quit', ...)` surface now used by
  the composition root.

### 1.4 Renderer-side lifecycle (already correct — no change needed)

- The renderer `WorldMapPage` already calls the store's `dispose()` on unmount.
- `fileTransfer` already revokes its `ObjectURL`s.
  No renderer change was required.

---

## 2. C05.2 — clone / restore / import pre-validation audit (audit-only)

The instruction allows only lightweight **pre-transaction** checks and forbids building a
parallel validation system. Audit of the formal lifecycle paths found pre-validation and
atomicity **already present** (hardened during M08-F03); no code change is warranted, and
adding redundant checks would violate ZERO FUNCTIONAL CHANGE.

| Path                                             | Pre-write validation                                                                                            | Atomicity / rollback                                                                                                                 |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| World Map import (`world-map-import-service.ts`) | Two-phase `stage()`: size guard → `JSON.parse` → schema check → referential integrity, all **before any write** | `commit()` re-checks conflicts then applies inside **one** `db.transaction(...)`; staging is in-memory and discarded on cancel/throw |
| Project clone (`project-duplicate-service.ts`)   | Target-conflict check (`existsSync(targetRoot)`) and source checks **before** staging                           | Copies into `<target>.staging`, then atomic `renameSync`; staging copy is discarded on throw                                         |
| Project restore (`project-restore-service.ts`)   | Archive existence, extraction, and **validate/migrate the restored DB in staging** before swap                  | Optional pre-restore backup; staging validated first, target swapped only after success; staging removed in cleanup                  |
| Project import (`project-import-service.ts`)     | Package/metadata validation before applying                                                                     | Atomic staging→rename behaviour mirroring clone/restore                                                                              |

Conclusion: there is no case where obviously-invalid input (missing package, malformed
JSON, missing metadata, target conflict, unreadable source) is discovered only after half
the data is written. **No C05.2 code change.** Any future hardening belongs to a
functional milestone, not to CLEAN.

---

## 3. Files changed (production)

| File                                               | Change                                                                                 |
| -------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `apps/desktop/src/main/ipc/project-close-hooks.ts` | **New** — close-hook registry (`registerProjectCloseHook` / `notifyProjectClosed`)     |
| `apps/desktop/src/main/ipc/world-map-handlers.ts`  | Registers cached-service teardown as a close hook; returned teardown also unsubscribes |
| `apps/desktop/src/main/ipc/project-handlers.ts`    | CLOSE calls `notifyProjectClosed()` after `sessionService.close()`                     |
| `apps/desktop/src/main/ipc/handlers.ts`            | World Map teardown wired to `app.on('before-quit', ...)`                               |

Test files: `project-close-lifecycle.test.ts` (new, +4), `world-map-handlers.test.ts`,
`handlers.test.ts`, `project-session-ownership.test.ts` (harness-only).

No migration, schema, IPC channel, preload API, or persisted/wire field was changed.

---

## 4. Verification

- Desktop suite: **314/314 pass, 0 fail** across 16 files (C04 baseline 310 + 4 new
  lifecycle tests). Log: `.tmp/m08-clean/c05/desktop.txt` (exit 0).
- Focused IPC suite: **114/114 pass** across 7 files (`.tmp/m08-clean/c05/ipc2.txt`).
- Typecheck: **29/29 successful** (`turbo typecheck --force`, independent
  `.tmp/turbo-cache`; `.tmp/m08-clean/c05/typecheck.exit` = 0).
- ESLint on all changed files: **0 errors / 0 warnings**
  (`.tmp/m08-clean/c05/lint.txt`, exit 0).
- Prettier: all changed files formatted.

## 5. Functional-change assessment

User-visible behaviour is identical for every successful workflow. The only behavioural
difference is internal resource management: closing a project now releases the cached
World Map runtime instead of leaking it until the next open. This is the explicit,
permitted "behaviour-equivalent robustness / resource-lifecycle" cleanup named in C05.
