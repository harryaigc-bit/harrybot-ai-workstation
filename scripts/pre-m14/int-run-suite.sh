#!/usr/bin/env bash
# Pre-M14 integration acceptance — runs every real-Electron runtime check on the BUILT candidate.
# Three phases keep the native better-sqlite3 ABI consistent:
#   1. Node ABI      : prepare isolated runtime projects (real ProjectService / migrations)
#   2. Electron ABI  : drive the built app (real Main, Preload, sandboxed Renderer)
#   3. Node ABI      : verify what the app persisted
# Evidence: .tmp/pre-m14-integration/suite/<step>.log and suite/summary.tsv
# Usage (repository root, after `pnpm turbo run build --filter=@hairuibo/desktop...`):
#   bash scripts/pre-m14/int-run-suite.sh
set -u
cd "$(dirname "$0")/../.."
OUT=.tmp/pre-m14-integration/suite
mkdir -p "$OUT" .tmp/m09/artifacts .tmp/m10/artifacts .tmp/m13/artifacts
: > "$OUT/summary.tsv"
TSX="pnpm --filter @hairuibo/execution-production exec node --import tsx"
LOADER=./packages/portfolio-production/node_modules/tsx/dist/loader.mjs

record() { printf '%s\t%s\t%s\n' "$1" "$2" "$3" | tee -a "$OUT/summary.tsv"; }
step() { # name timeoutSeconds command...
  local name=$1 limit=$2; shift 2
  timeout "$limit" "$@" > "$OUT/$name.log" 2>&1
  local code=$?
  record "$name" "$code" "$(tail -n 1 "$OUT/$name.log" | cut -c1-160)"
}

echo "== phase 1: Node ABI, prepare"
pnpm native:node > "$OUT/native-node-1.log" 2>&1
step prep-impl     300 $TSX ../../scripts/pre-m14/prepare-runtime-project.mjs
step prep-g05      300 $TSX ../../scripts/pre-m14/g05-prepare-runtime.mjs
step prep-bridge   300 $TSX ../../scripts/pre-m14/bridge-prepare-runtime.mjs
step prep-g0102    300 node scripts/pre-m14/g0102-prepare-runtime.mjs
step prep-complete 300 node scripts/pre-m14/complete-prepare-runtime.mjs
step prep-wd       300 node scripts/pre-m14/wd-prepare-runtime.mjs
step prep-int      300 node scripts/pre-m14/int-prepare-runtime.mjs
step prep-m09      300 node --import $LOADER scripts/m09/runtime-seed.mjs
step prep-m10      300 node --import $LOADER scripts/m10/prepare-runtime.mjs
step prep-m13      300 bash -c 'cd packages/execution-production && node --import tsx tests/prepare-electron-runtime.mjs'

echo "== phase 2: Electron ABI, drive the built app"
pnpm native:electron > "$OUT/native-electron.log" 2>&1
step run-impl      600 node scripts/pre-m14/runtime-smoke.mjs
step run-g05       600 node scripts/pre-m14/g05-runtime-smoke.mjs
step run-bridge    600 node scripts/pre-m14/bridge-runtime-smoke.mjs
step run-g0102     600 node scripts/pre-m14/g0102-runtime-smoke.mjs
step run-complete  600 node scripts/pre-m14/complete-runtime-smoke.mjs
step run-wd        600 node scripts/pre-m14/wd-runtime-smoke.mjs
step run-int       600 node scripts/pre-m14/int-runtime-smoke.mjs
step run-m13       900 node scripts/m13/runtime-driver.mjs
step run-m09       900 node scripts/m09/runtime-driver.mjs
step run-m10       900 node scripts/m10/runtime-driver.mjs

echo "== phase 3: Node ABI, verify persisted data"
pnpm native:node > "$OUT/native-node-2.log" 2>&1
step ver-g05       300 $TSX ../../scripts/pre-m14/g05-verify-runtime.mjs
step ver-bridge    300 $TSX ../../scripts/pre-m14/bridge-verify-runtime.mjs
step ver-g0102     300 $TSX ../../scripts/pre-m14/g0102-verify-runtime.mjs
step ver-complete  300 $TSX ../../scripts/pre-m14/complete-verify-runtime.mjs
step ver-wd        300 $TSX ../../scripts/pre-m14/wd-verify-runtime.mjs
step ver-int       300 $TSX ../../scripts/pre-m14/int-verify-runtime.mjs
step ver-m09       300 node --import $LOADER scripts/m09/runtime-native-check.mjs
step ver-m10       300 node --import $LOADER scripts/m10/runtime-native-check.mjs
echo "== done"
awk -F'\t' '{ if ($2 != 0) bad++ } END { print (bad ? bad " step(s) with non-zero exit" : "all steps exit 0") }' "$OUT/summary.tsv"
# NOTE: the sealed M09 / M10 drivers assert UI strings that changed at M11-A09; they are run by
# scripts/pre-m14/int-run-m09-m10.sh (patched COPIES under .tmp, sealed files untouched).
