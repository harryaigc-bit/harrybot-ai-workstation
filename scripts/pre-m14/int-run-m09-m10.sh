#!/usr/bin/env bash
# Pre-M14 integration acceptance — the sealed M09 and M10 Electron drivers against the BUILT
# candidate. The sealed scripts assert two UI strings that changed at M11-A09 (before the M13 seal):
# the h1 'Hairuibo AI Workstation' (now 哈睿波特 AI 工作站) and the nav button 'Database Entries'
# (now 资料库). The sealed files are NOT edited: the drivers are copied under .tmp with exactly those
# two strings replaced (plus one repo-relative import turned into a file URL), and run through int-firstwindow-shim.mjs (main Renderer, not the overlay).
# Per driver: Node ABI prepare -> Electron ABI drive -> Node ABI native check.
# Usage (repository root, after the desktop build): bash scripts/pre-m14/int-run-m09-m10.sh
set -u
cd "$(dirname "$0")/../.."
OUT=.tmp/pre-m14-integration/suite
COPIES=.tmp/pre-m14-integration/sealed-driver-copies
mkdir -p "$OUT" "$COPIES" .tmp/m09/artifacts .tmp/m10/artifacts
LOADER=./packages/portfolio-production/node_modules/tsx/dist/loader.mjs
SHIM=./scripts/pre-m14/int-firstwindow-shim.mjs
: > "$OUT/summary-m09-m10.tsv"
record() { printf '%s\t%s\t%s\n' "$1" "$2" "$3" | tee -a "$OUT/summary-m09-m10.tsv"; }
step() { local name=$1 limit=$2; shift 2; timeout "$limit" "$@" > "$OUT/$name.log" 2>&1; local code=$?; record "$name" "$code" "$(tail -n 1 "$OUT/$name.log" | cut -c1-160)"; }

rm -rf "$COPIES/m09" "$COPIES/m10"
cp -r scripts/m09 "$COPIES/m09"
cp -r scripts/m10 "$COPIES/m10"
sed -i "s/'Hairuibo AI Workstation'/'哈睿波特 AI 工作站'/" "$COPIES/m09/runtime-driver.mjs"
sed -i "s/name: 'Database Entries'/name: '资料库'/" "$COPIES"/m10/*.mjs
# the transport imports a fixture by a repo-relative path that does not exist from the copy
REPO_URL="file:///$(pwd -W)"
sed -i "s#'../../docs/m09/#'$REPO_URL/docs/m09/#" "$COPIES/m09/runtime-transport.mjs"
diff -ru scripts/m09 "$COPIES/m09" > "$OUT/copy-diff-m09.txt"
diff -ru scripts/m10 "$COPIES/m10" > "$OUT/copy-diff-m10.txt"

pnpm native:node > "$OUT/n1.log" 2>&1
step prep2-m09 300 node --import $LOADER scripts/m09/runtime-seed.mjs
pnpm native:electron > "$OUT/n2.log" 2>&1
step run2-m09 900 node --import $SHIM "$COPIES/m09/runtime-driver.mjs"
pnpm native:node > "$OUT/n3.log" 2>&1
step ver2-m09 300 node --import $LOADER scripts/m09/runtime-native-check.mjs

# M10 base folder: the shared seed writes under .tmp/m09/electron-runtime; the sealed M10 bootstrap
# requires .tmp/m10/electron-runtime, so it is a junction to the same folder.
if [ ! -e .tmp/m10/electron-runtime ]; then
  mkdir -p .tmp/m10
  cmd //c "mklink /J $(cygpath -w "$PWD/.tmp/m10/electron-runtime") $(cygpath -w "$PWD/.tmp/m09/electron-runtime")" > "$OUT/junction.log" 2>&1
fi
step prep2-m10 300 node --import $LOADER scripts/m10/prepare-runtime.mjs
pnpm native:electron > "$OUT/n4.log" 2>&1
step run2-m10 900 node --import $SHIM "$COPIES/m10/runtime-driver.mjs"
pnpm native:node > "$OUT/n5.log" 2>&1
step ver2-m10 300 node --import $LOADER scripts/m10/runtime-native-check.mjs
echo "== done"
