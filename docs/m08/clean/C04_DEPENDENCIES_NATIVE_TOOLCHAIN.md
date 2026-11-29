# C04 — Dependencies / Module Identity / Native Toolchain

Stage: M08-CLEAN · C04
Branch: `feature/m08-clean-final`
Principle: **ZERO FUNCTIONAL CHANGE**.

## 1. React / runtime module identity (C04.1)

Audit result: **already correct — no change required.**

- The pnpm store contains exactly one React copy: `react@18.3.1` and
  `react-dom@18.3.1_react@18.3.1` (no duplicate React versions).
- `apps/desktop/vitest.config.ts` sets `resolve.dedupe: ['react', 'react-dom']` and React
  component tests use the jsdom environment per file — the B18 harness fix for the
  react-dom/server CJS vs Vitest ESM Proxy dual-instance issue.
- `apps/desktop/vite.config.renderer.ts` `resolve.alias` only redirects the three workspace
  packages (`shared-types`, `ipc-contracts`, `ui`) to source; it does not alias React.
- `pnpm why react` shows a single 18.x line consumed by desktop (dependency) and the
  blocking-preview / ui component packages (dev/peer).

The existing `WorldMapView.test.tsx` (39 tests) and desktop suite (305) remain the runtime
identity guard; no new duplicate-instance symptom was found.

## 2. better-sqlite3 dual-ABI rebuild workflow (C04.2)

### Problem

One compiled `better_sqlite3.node` matches one ABI, but the addon runs in two runtimes:

| Runtime          | ABI                                          |
| ---------------- | -------------------------------------------- |
| Node 22 / Vitest | 127 (provisioned by a normal `pnpm install`) |
| Electron 33.4.11 | 130 (needed to run/smoke the app)            |

Before C04 the Electron binary had to be provisioned with manual `prebuild-install`
commands (the F06 procedure). There was no declared rebuild tooling
(`@electron/rebuild`, `electron-builder`, and postinstall hooks were all absent).

### Solution — explicit, on-demand switch (no postinstall)

- Added `scripts/native/switch-native-abi.cjs`, exposed by two root scripts:
  - `pnpm native:node` → Node ABI (for tests)
  - `pnpm native:electron` → Electron ABI (for the app)
- The helper resolves the real `better-sqlite3` directory under `apps/desktop` (following
  the pnpm symlink), reads the Electron target from the **installed** `electron` package
  (no hard-coded version), and runs `prebuild-install --force` for the selected
  runtime/platform/arch. `--force` is required because after a switch a `.node` for the
  other ABI already exists and prebuild-install otherwise skips.
- Declared `prebuild-install@^7.1.3` as a root **devDependency** (the version already in the
  store; no new transitive-bin reliance, no compiler toolchain needed — prebuilt binaries
  are downloaded).
- There is intentionally **no postinstall** that rebuilds for Electron: a normal
  `pnpm install` keeps the Node ABI binary so the test suite always works.
- Added durable developer documentation: `docs/NATIVE_MODULES.md`.
- Retained the existing `native-bundle-config.test.ts` (externalization guard) and added
  `apps/desktop/src/main/native-rebuild-toolchain.test.ts` (5 static guards: scripts wired,
  prebuild-install declared & resolvable, helper covers both runtimes with `--force` and
  derives the Electron version, electron version resolvable, real native binary path
  exists). The guard never downloads a binary.

### Verified end-to-end

- `pnpm native:electron` → Node `require('better-sqlite3')` then **fails** with
  `NODE_MODULE_VERSION` mismatch, proving the Electron ABI (130) binary is active.
- `pnpm native:node` → Node `require` opens an in-memory DB successfully (ABI 127 restored).
- The working tree was left on the **Node ABI** (correct for the test suite); the C08
  Electron smoke runs `pnpm native:electron` first and restores `pnpm native:node` after.

## 3. Dependency audit (C04.3)

Every declared dependency was checked against source imports, dynamic imports, Electron
`require`, build configs, tests, and package scripts.

### Removed (zero references; verified by grep across the whole package incl. tests/configs)

| Package          | Removed                 | Kind          | Evidence                                                                                  |
| ---------------- | ----------------------- | ------------- | ----------------------------------------------------------------------------------------- |
| `world-map-core` | `@hairuibo/logger`      | dependency    | no `logger`/`Logger` reference anywhere in `src` or tests                                 |
| `world-map-core` | `sql.js`                | devDependency | no `sql.js`/`initSqlJs`/wasm reference; tests are pure domain logic (local fixtures only) |
| `world-map-core` | `@types/better-sqlite3` | devDependency | package never imports `better-sqlite3`                                                    |
| `location-core`  | `@hairuibo/error-codes` | dependency    | no error-codes import/type reference (only the manifest line)                             |

After removal: `pnpm install` (exit 0, lockfile updated), both packages `tsc --noEmit`
exit 0 and their Vitest suites pass (world-map-core, location-core 103/103), and the full
workspace typecheck is **29/29**.

### Investigated and deliberately KEPT

| Package             | Dep(s)                              | Why kept                                                                                                                                                                                                                                 |
| ------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `screenplay-engine` | `happy-dom` (dev)                   | Required at runtime by two tests via the docblock `@vitest-environment happy-dom` (`screenplay-editor.test.ts`, `codec/codec.test.ts`) — not an import, so the static scanner false-flagged it.                                          |
| `ui`                | `react`, `react-dom` (peer + dev)   | The package is the explicit M01 React component-library boundary (currently an `export {}` placeholder) with React correctly declared as peerDependencies + devDependencies for the future shared UI (M14). Removing now would be churn. |
| `server` (NestJS)   | `@nestjs/platform-express`          | Default HTTP adapter loaded implicitly by `NestFactory.create(AppModule)`; required at runtime despite no static import.                                                                                                                 |
| `server`            | `reflect-metadata`, `rxjs`          | Required Nest runtime peers (decorator/DI metadata and reactive framework).                                                                                                                                                              |
| `server`            | `@nestjs/cli`, `@nestjs/schematics` | Invoked by the `nest` CLI in `dev`/`build`/`start` scripts.                                                                                                                                                                              |
| all packages        | `typescript` (dev)                  | Provides the `tsc` binary used by every `build`/`typecheck` script (scanner looks for imports, not the CLI).                                                                                                                             |

No test-only dependency was found misplaced in `dependencies` (the WASM test driver
`sql.js` is already a devDependency; `better-sqlite3` is correctly a runtime dependency of
both `database` and the Electron host). No duplicate runtime library versions were found
beyond the single React line above.

## 4. Deferred — legacy Prisma scaffold (NOT removed here)

`packages/database` declares `@prisma/client` (dependency) and `prisma` (devDependency),
with three `prisma/{registry,global,project}/schema.prisma` files and
`prisma:generate` / `prisma:validate` scripts. No runtime/test source imports
`@prisma/client` or `PrismaClient` — the live data layer is hand-rolled `better-sqlite3`
repositories + `builtin-migrations.ts`. This is dormant early scaffolding.

It was **not** removed in C04 because doing so is a coherent toolchain/schema decision
(removing the generated-client dependency together with the three schema files and two
package scripts), which is larger than a zero-functional-change dependency prune and could
be intended as a schema reference. It is registered for a dedicated follow-up decision
(cross-listed in C06 dead-code and the final CLEAN handoff).

## 5. Verification

| Check                                                | Result                                                     |
| ---------------------------------------------------- | ---------------------------------------------------------- |
| New toolchain guard tests                            | 5/5 pass                                                   |
| `@hairuibo/desktop` full suite incl. new guard       | 310/310 pass (305 baseline + 5)                            |
| `world-map-core` / `location-core` after dep removal | tsc exit 0; Vitest exit 0 (location 103/103)               |
| Full workspace typecheck                             | 29/29, exit 0                                              |
| ESLint desktop                                       | 0 errors / 0 warnings                                      |
| Prettier (changed files)                             | pass                                                       |
| Dual-ABI switch both directions                      | verified (electron → Node load fails; node → Node load OK) |
| `pnpm install`                                       | exit 0; no `--force`; shared pnpm store untouched          |

## 6. Result

A reproducible, documented dual-ABI native workflow replaces the manual F06 steps; React
identity is confirmed single-copy; four genuinely unused dependency entries were removed
with full green verification; framework/peer/future-stage dependencies were preserved; the
dormant Prisma scaffold is explicitly deferred rather than silently deleted.
