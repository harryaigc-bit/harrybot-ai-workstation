import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  KOKORO_V1_1_ZH_SPEAKERS,
  getVoiceprintEngineStatus,
  inspectVoiceprintEngine,
  resolveKokoroSpeaker,
  resolveVoiceprintTtsRoot,
} from './voiceprint-tts-manager';

describe('voiceprint-tts-manager', () => {
  const dirs: string[] = [];

  afterEach(() => {
    delete process.env['HAIRUIBO_VOICEPRINT_TTS_DIR'];
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('maintains exact 103-speaker Kokoro v1.1-zh catalog partitioned strictly by gender', () => {
    expect(KOKORO_V1_1_ZH_SPEAKERS).toHaveLength(103);
    const femalePool = KOKORO_V1_1_ZH_SPEAKERS.slice(3, 58);
    const malePool = KOKORO_V1_1_ZH_SPEAKERS.slice(58, 103);
    expect(femalePool).toHaveLength(55);
    expect(malePool).toHaveLength(45);
    expect(femalePool.every((name) => name.startsWith('zf_'))).toBe(true);
    expect(malePool.every((name) => name.startsWith('zm_'))).toBe(true);
  });

  it('locks speaker selection strictly to requested gender across 200 seeds and supports explicit speakerId', () => {
    for (let seed = 0; seed < 200; seed += 1) {
      const m = resolveKokoroSpeaker({ gender: 'male', seed });
      expect(m.gender).toBe('male');
      expect(m.sid).toBeGreaterThanOrEqual(58);
      expect(m.sid).toBeLessThanOrEqual(102);
      expect(m.name.startsWith('zm_')).toBe(true);
      expect(m.label).toContain('男声');

      const f = resolveKokoroSpeaker({ gender: 'female', seed });
      expect(f.gender).toBe('female');
      expect(f.sid).toBeGreaterThanOrEqual(3);
      expect(f.sid).toBeLessThanOrEqual(57);
      expect(f.name.startsWith('zf_')).toBe(true);
      expect(f.label).toContain('女声');
    }

    const explicitByName = resolveKokoroSpeaker({
      gender: 'female',
      seed: 0,
      explicitSpeakerId: 'ZM_009',
    });
    expect(explicitByName.sid).toBe(58);
    expect(explicitByName.name).toBe('zm_009');
    expect(explicitByName.gender).toBe('male');

    const explicitBySid = resolveKokoroSpeaker({
      gender: 'male',
      seed: 0,
      explicitSpeakerId: '3',
    });
    expect(explicitBySid.sid).toBe(3);
    expect(explicitBySid.name).toBe('zf_001');
    expect(explicitBySid.gender).toBe('female');
  });

  it('inspects runtime and Kokoro model files accurately and honors env override', () => {
    const root = mkdtempSync(join(tmpdir(), 'hairuibo-tts-test-'));
    dirs.push(root);
    process.env['HAIRUIBO_VOICEPRINT_TTS_DIR'] = root;
    expect(resolveVoiceprintTtsRoot('C:\\ignored')).toBe(root);

    const empty = inspectVoiceprintEngine(root);
    expect(empty.installed).toBe(false);
    expect(empty.missing).toContain('runtime/sherpa-onnx-node');
    expect(empty.missing).toContain('model.int8.onnx');

    const plat = process.platform === 'win32' ? 'win' : process.platform;
    const binPkg = `sherpa-onnx-${plat}-${process.arch}`;
    const runtimeNodeDir = join(root, 'runtime', 'node_modules', 'sherpa-onnx-node');
    const runtimeBinDir = join(root, 'runtime', 'node_modules', binPkg);
    const modelDir = join(root, 'models', 'kokoro-v1_1-zh');
    mkdirSync(runtimeNodeDir, { recursive: true });
    mkdirSync(runtimeBinDir, { recursive: true });
    mkdirSync(modelDir, { recursive: true });

    writeFileSync(join(runtimeNodeDir, 'sherpa-onnx.js'), 'module.exports = {};');
    writeFileSync(join(runtimeBinDir, 'sherpa-onnx.node'), 'stub');
    for (const file of [
      'model.int8.onnx',
      'voices.bin',
      'tokens.txt',
      'lexicon-zh.txt',
      'lexicon-us-en.txt',
      'phone-zh.fst',
      'date-zh.fst',
      'number-zh.fst',
    ]) {
      writeFileSync(join(modelDir, file), 'ok');
    }

    const ready = inspectVoiceprintEngine(root);
    expect(ready.installed).toBe(true);
    expect(ready.missing).toEqual([]);
    const status = getVoiceprintEngineStatus(root);
    expect(status.installed).toBe(true);
    expect(status.speakerCounts).toEqual({ male: 45, female: 55 });
  });
});
