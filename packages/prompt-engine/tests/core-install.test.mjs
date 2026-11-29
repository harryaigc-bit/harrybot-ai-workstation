import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const engineRequire = createRequire(path.join(root, 'packages/prompt-engine/package.json'));
const resolveCoreEntry = () =>
  fileURLToPath(import.meta.resolve('@prompt-skills/h3-prompt-director'));
const json = async (file) => JSON.parse(await readFile(file, 'utf8'));
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

test('A01 installs the exact Core2.1.1 sealed package with all runtime inventory assets', async () => {
  let entry;
  try {
    entry = resolveCoreEntry();
  } catch {
    entry = undefined;
  }
  assert.ok(entry, 'Core2.1.1 is not installed in prompt-engine');
  const packageRoot = path.resolve(path.dirname(entry), '..');
  const pkg = await json(path.join(packageRoot, 'package.json'));
  const manifest = await json(path.join(root, 'metadata/M09_CORE_DEPENDENCY.json'));
  const release = await json(path.join(packageRoot, 'metadata/V2_RELEASE_METADATA.json'));
  assert.equal(pkg.version, '2.1.1');
  assert.equal(manifest.packageName, pkg.name);
  assert.equal(manifest.version, pkg.version);
  assert.equal(
    manifest.baseline?.sourceCommit ?? manifest.sourceCommit,
    '16361fb78faae4bfc268e6d0315b44544ecc9f1b',
  );
  assert.equal(release.sourceCommit, manifest.sourceCommit);
  assert.equal(release.releaseStatus, 'FINAL');
  assert.deepEqual(Object.keys(pkg.exports), ['.']);
  assert.equal(
    digest(await readFile(path.join(root, manifest.npmArchive.path))),
    manifest.npmArchive.sha256,
  );
  const inventory = await json(path.join(packageRoot, 'metadata/PACKAGE_INVENTORY.json'));
  assert.equal(
    inventory.assets.length,
    manifest.workstationOverlay?.inventoryAssets ?? manifest.inventoryAssets,
  );
  if (manifest.workstationOverlay)
    assert.equal(
      digest(await readFile(path.join(root, manifest.workstationOverlay.path))),
      manifest.workstationOverlay.sha256,
    );
  for (const asset of inventory.assets) {
    const bytes = await readFile(path.join(packageRoot, asset.relativePath));
    assert.equal(bytes.length, asset.bytes, asset.relativePath);
    assert.equal(digest(bytes), asset.sha256, asset.relativePath);
  }
  const dependencies = (
    await json(path.join(packageRoot, 'metadata/FINAL_DEPENDENCY_MANIFEST.json'))
  ).dependencies;
  assert.equal(dependencies.length, 6);
  for (const dependency of dependencies) {
    assert.equal(dependency.sealed, true);
    assert.equal(dependency.required, true);
    assert.equal(
      digest(await readFile(path.join(packageRoot, dependency.relativePath))),
      dependency.sha256,
    );
  }
});

test('A01 public runtime preserves Skill/profile/provider/neutral/key2/execution contracts', async () => {
  let core;
  try {
    core = await import('@prompt-skills/h3-prompt-director');
  } catch {
    core = undefined;
  }
  assert.ok(core, 'Core public root runtime is unavailable');
  const manifest = await json(path.join(root, 'metadata/M09_CORE_DEPENDENCY.json'));
  assert.equal(Object.keys(core).length, manifest.runtimeExports);
  assert.equal(manifest.baseline?.runtimeExports ?? manifest.runtimeExports, 338);
  if (manifest.compatibility) assert.equal(typeof core.createGenerationPlanningContext, 'function');
  const exported = (
    await json(
      path.resolve(path.dirname(resolveCoreEntry()), '../metadata/PUBLIC_API_MANIFEST.json'),
    )
  ).runtimeExports;
  assert.deepEqual(Object.keys(core).sort(), exported);
  assert.deepEqual(
    core
      .createDefaultRegistry()
      .list()
      .map((skill) => skill.id)
      .sort(),
    ['director', 'precision', 'professional', 'quick'],
  );
  assert.deepEqual([...core.CREATIVE_PROFILES], ['MOVIE', 'SHORT_DRAMA']);
  assert.deepEqual(
    [...core.DIRECTOR_GENERATION_MODES],
    ['t2v', 'i2v', 'fl2v', 'r2v', 'v2v', 'rv2v'],
  );
  for (const key of [
    'generateDirectorPlan',
    'PromptSkillEngine',
    'ProviderRegistry',
    'CapabilityRegistry',
    'ProviderResolver',
    'CapabilityValidator',
    'ScreenplayParser',
    'understandDrama',
    'H3Adapter',
    'SeedanceAdapter',
    'KlingAdapter',
    'VeoAdapter',
    'OmniAdapter',
    'createGenerationExecutionPackage',
  ])
    assert.equal(typeof core[key], 'function', key);
  assert.equal(core.PROMPT_VARIANT_KEY_V2_VERSION, 'hairuibo-prompt-variant-key/2');
  assert.equal(core.DIRECTOR_PLANNING_RESULT_VERSION, 'hairuibo-director-planning-result/1');
  const pin = await json(path.join(root, 'metadata/M09_CORE_DEPENDENCY.json'));
  assert.equal(core.GENERATION_EXECUTION_PACKAGE_VERSION, pin.schemas.generationExecutionPackage);
  for (const internal of ['generateNeutralDirectorPlan', 'neutralPlanningPrompt'])
    assert.equal(core[internal], undefined);
  for (const privatePath of ['src/engine.js', 'internal/planning.js', 'private/engine.js'])
    assert.throws(() => engineRequire.resolve('@prompt-skills/h3-prompt-director/' + privatePath), {
      code: 'ERR_PACKAGE_PATH_NOT_EXPORTED',
    });
});

test('A01 workstation exposes one native root loader and the real packaged Skill registry', async () => {
  let bridge;
  try {
    bridge = await import(
      pathToFileURL(path.join(root, 'packages/prompt-engine/dist/index.js')).href
    );
  } catch {
    bridge = undefined;
  }
  assert.ok(bridge, 'Workstation Core bridge has not been built');
  assert.equal(bridge.CORE_RELEASE_PIN.version, '2.1.1');
  const pin = await json(path.join(root, 'metadata/M09_CORE_DEPENDENCY.json'));
  assert.equal(bridge.CORE_RELEASE_PIN.sourceCommit, pin.sourceCommit);
  assert.equal(bridge.CORE_RELEASE_PIN.workstationOverlaySha256, pin.workstationOverlay.sha256);
  assert.equal(
    pin.baseline?.sourceCommit ?? pin.sourceCommit,
    '16361fb78faae4bfc268e6d0315b44544ecc9f1b',
  );
  assert.equal(bridge.CORE_RELEASE_PIN.productName, 'Hairuibo Director Core');
  const core = await bridge.loadDirectorCore();
  assert.equal(typeof core.generateDirectorPlan, 'function');
  const skills = await bridge.loadDirectorCoreSkills();
  assert.deepEqual(skills.map((entry) => entry.id).sort(), [
    'director',
    'precision',
    'professional',
    'quick',
  ]);
  assert.ok(
    skills.every((entry) => entry.version === '1.16.0'),
    'Skill implementation provenance is not the product release version',
  );
});
