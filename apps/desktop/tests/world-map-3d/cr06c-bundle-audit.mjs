// CR-06c: inspects the ACTUAL emitted renderer artifacts of the production build
// (apps/desktop/vite.config.renderer.ts, not the TEST_ONLY config) for the public read-only 3D preview.
//
// What must hold in EVERY production build (there is no flag any more once B6 landed):
//  * the 3D host is a lazy chunk that always exists and is imported with a dynamic import() only;
//  * the main renderer chunk contains NO Three.js / host engine code, only the page's own switch code
//    and the capability read (so a NOT_IMPLEMENTED Main costs nothing but an unloaded chunk);
//  * the switch is capability-driven: the main chunk reads `capabilities.view3d` and compares it with
//    'READY', and no URL / storage / shortcut / developer-flag bypass exists;
//  * CSP unchanged, no prohibited constructs beyond the documented bundled-library baseline.
//
// Usage: node cr06c-bundle-audit.mjs   -> .tmp/cr06c-complete/builds/default + bundle-audit.json
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../..');
const desktop = join(root, 'apps/desktop');
const out = join(root, '.tmp/cr06c-complete/builds');
mkdirSync(out, { recursive: true });

const outDir = join(out, 'default');
rmSync(outDir, { recursive: true, force: true });
// The audited build is exactly the default one: no environment flag of any kind is set.
delete process.env.VITE_HAIRUIBO_WM3D_PREVIEW;
await build({
  configFile: join(desktop, 'vite.config.renderer.ts'),
  logLevel: 'warn',
  build: { outDir, emptyOutDir: true },
});
const assets = join(outDir, 'assets');
const files = readdirSync(assets);
const js = files.filter((f) => f.endsWith('.js'));
const text = Object.fromEntries(js.map((f) => [f, readFileSync(join(assets, f), 'utf8')]));
const html = readFileSync(join(outDir, 'index.html'), 'utf8');

const hostChunks = js.filter((f) => /^index-/.test(f));
assert.equal(hostChunks.length, 1, 'exactly one lazy host chunk is emitted');
const hostChunk = hostChunks[0];
const hostText = text[hostChunk];
const mainFile = js.find((f) => /^main-/.test(f));
const mainText = text[mainFile];
assert.deepEqual(
  js.map((f) => f.replace(/-[\w-]{8}\.js$/, '')).sort(),
  ['comfy-overlay', 'index', 'main', 'modulepreload-polyfill'],
  'chunk set of the production build',
);

// ---- the host chunk carries the engine and the host ------------------------------------------
for (const marker of [
  'WebGLRenderer',
  'OrbitControls',
  'GLTFLoader',
  'webglcontextlost',
  'wm3d-preview',
  'MODEL_SOURCE_UNSUPPORTED',
])
  assert.ok(hostText.includes(marker), `host chunk lacks ${marker}`);

// ---- the main chunk carries none of it --------------------------------------------------------
const NEVER_IN_MAIN = [
  'WebGLRenderer',
  'OrbitControls',
  'GLTFLoader',
  'TerrainBindingController',
  'webglcontextlost',
  'MODEL_SOURCE_UNSUPPORTED',
  'wm3d-preview',
  'world-map-3d-host',
  'BufferGeometry',
  'MeshStandardMaterial',
];
for (const marker of NEVER_IN_MAIN)
  assert.ok(!mainText.includes(marker), `main renderer chunk contains ${marker}`);
// every OTHER chunk must be free of it too (comfy-overlay, polyfill)
for (const f of js.filter((f) => f !== hostChunk && f !== mainFile))
  for (const marker of NEVER_IN_MAIN)
    assert.ok(!text[f].includes(marker), `${f} contains ${marker}`);
assert.ok(
  mainText.includes(`import("./${hostChunk}")`),
  'main imports the host chunk with a dynamic import',
);
// no static reference to the host chunk from main or from the html entry
assert.ok(!new RegExp(`from"\\./${hostChunk}"`).test(mainText), 'main imports host statically');
assert.ok(!html.includes(hostChunk), 'index.html references the host chunk eagerly');
assert.ok(!/modulepreload[^>]*index-/.test(html), 'host chunk is preloaded by index.html');

// ---- capability-driven switch, no bypass -------------------------------------------------------
assert.ok(mainText.includes('loadWorldMapRendererView'), 'main reads the capability');
assert.ok(mainText.includes('"READY"') || mainText.includes("'READY'"), 'compares with READY');
assert.ok(mainText.includes('3D 预览（只读）') && mainText.includes('2D 地图'), 'switch labels');
const BYPASS = [
  /VITE_HAIRUIBO_WM3D_PREVIEW/,
  /HAIRUIBO_WM3D/,
  /location\.(search|hash)[^;]{0,80}(3d|preview|wm3d)/i,
  /(localStorage|sessionStorage)\.[a-z]+Item\([^)]*(3d|preview|wm3d)/i,
];
for (const re of BYPASS)
  for (const [f, t] of Object.entries(text))
    assert.ok(!re.test(t), `${f} contains a bypass: ${re}`);
// the host chunk's static imports must all be emitted
const imports = [...hostText.matchAll(/from"\.\/([^"]+\.js)"/g)].map((m) => m[1]);
for (const f of imports) assert.ok(js.includes(f), `missing imported chunk ${f}`);

// ---- CSP / prohibited constructs ----------------------------------------------------------------
const metaCsp = html.match(/<meta[^>]*Content-Security-Policy[^>]*>/)?.[0] ?? null;
assert.ok(metaCsp, 'CSP meta present');
const sourceHtml = readFileSync(join(desktop, 'src/renderer/index.html'), 'utf8');
const srcCsp =
  sourceHtml.match(/http-equiv="Content-Security-Policy"\s+content="([^"]*)"/)?.[1] ?? '';
assert.ok(srcCsp.includes("script-src 'self'") && !srcCsp.includes('unsafe-eval'));
assert.ok(metaCsp.includes(srcCsp), 'CSP unchanged from source');
const prohibited = {
  eval: /\beval\s*\(/,
  newFunction: /\bnew\s+Function\s*\(/,
  worker: /\bnew\s+(?:Shared)?Worker\s*\(|importScripts\s*\(/,
  fetch: /\bfetch\s*\(/,
  xhr: /XMLHttpRequest/,
  webSocket: /new\s+WebSocket\s*\(/,
  objectUrl: /createObjectURL/,
};
const scan = (t) =>
  Object.fromEntries(Object.entries(prohibited).map(([k, re]) => [k, re.test(t)]));
const hostScan = scan(hostText);
const mainScan = scan(mainText);
// The main chunk must stay free of eval / Function / worker / fetch / xhr / websocket (objectUrl is the
// 2D file-transfer helper, pre-existing). The lazy host chunk may carry bundled Three.js loader code.
for (const k of ['eval', 'newFunction', 'worker', 'fetch', 'xhr', 'webSocket'])
  assert.ok(!mainScan[k], `main chunk uses ${k}`);
for (const k of ['eval', 'newFunction', 'worker', 'xhr', 'webSocket'])
  assert.ok(!hostScan[k], `host chunk uses ${k}`);

const result = {
  files: files.map((f) => ({ f, bytes: readFileSync(join(assets, f)).length })),
  hostChunk,
  main: mainFile,
  lazyImportInMain: true,
  staticImportsResolved: imports,
  prohibitedInHostChunk: hostScan,
  prohibitedInMain: mainScan,
  note: 'host chunk contains Three.js loader code with fetch(/object-URL strings (unused by the app); main has none',
};
writeFileSync(join(root, '.tmp/cr06c-complete/bundle-audit.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
console.log('BUNDLE AUDIT PASS');
