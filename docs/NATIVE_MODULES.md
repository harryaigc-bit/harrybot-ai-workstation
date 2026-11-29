# Native modules & the dual-ABI workflow (better-sqlite3)

`better-sqlite3` is a native addon. A single compiled `better_sqlite3.node` matches exactly
one **ABI**, and this repository runs the addon in two runtimes:

| Runtime       | Used for                          | ABI (current versions)     |
| ------------- | --------------------------------- | -------------------------- |
| Node / Vitest | unit & integration tests, tooling | Node 22 → **127**          |
| Electron      | the desktop app (dev & packaged)  | Electron 33.4.11 → **130** |

One `node_modules` cannot hold both ABIs at once, so the active `.node` is switched
explicitly. The addon stays an **external runtime dependency** of the Electron host
(never bundled into the main chunk) — see
`apps/desktop/src/main/native-bundle-config.test.ts`.

## What `pnpm install` gives you

A normal `pnpm install` runs better-sqlite3's own install script, which downloads the
**Node** prebuild. That is the correct binary for the test suite. There is intentionally
**no postinstall** that rebuilds for Electron — doing so would silently break every
Node/Vitest run.

## Switching the ABI

From the workspace root:

```bash
pnpm native:electron   # provision the Electron ABI binary, then run/smoke the app
pnpm dev               #   ... Electron work ...

pnpm native:node       # restore the Node ABI binary, then run tests
pnpm test
```

Both commands call `scripts/native/switch-native-abi.cjs`, which:

1. resolves the real `better-sqlite3` package directory under `apps/desktop`
   (following the pnpm symlink);
2. resolves the Electron target version from the **installed** `electron` package (the two
   cannot drift);
3. runs `prebuild-install --force` for the chosen runtime/platform/arch, downloading the
   matching prebuilt binary (no local C++ toolchain required).

`--force` is required because after a switch a `.node` for the _other_ ABI already exists
and prebuild-install otherwise skips the download.

## Verification

- `apps/desktop/src/main/native-rebuild-toolchain.test.ts` statically guards the toolchain
  wiring (scripts, devDependency, helper contents, resolvable Electron version and native
  binary path). It never downloads a binary.
- The Electron-ABI binary is validated end-to-end by the Electron runtime smoke
  (`pageErrors/consoleErrors/fatalErrors = 0`), which runs outside Vitest.

## Troubleshooting

- **`NODE_MODULE_VERSION` mismatch / "was compiled against a different Node.js version"**:
  the active binary is for the other runtime. Run `pnpm native:node` for tests or
  `pnpm native:electron` for the app.
- A fresh clone/checkout defaults to the Node binary; run `pnpm native:electron` once before
  launching Electron.
