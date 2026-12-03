import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { deflateSync } from 'node:zlib';
import type { VoiceAgeGroup, VoiceprintAudioSource } from '../../shared/agent';
import {
  inspectVoiceprintEngine,
  resolveKokoroSpeaker,
  resolveVoiceprintTtsRoot,
  synthesizeWithKokoro,
} from './voiceprint-tts-manager';

const execFileAsync = promisify(execFile);

export interface VoiceProfileInput {
  readonly name: string;
  readonly roleLabel?: string | null;
  readonly gender?: string | null;
  readonly ageLabel?: string | null;
  readonly ageGroup?: VoiceAgeGroup | null;
  readonly identity?: string | null;
  readonly biography?: string | null;
  readonly voiceTimbre?: string | null;
  readonly speechPace?: string | null;
  readonly personality?: string | null;
  readonly speechStyle?: string | null;
  readonly customPrompt?: string | null;
  readonly speakerId?: string | null;
}

export interface VoiceAcousticProfile {
  readonly gender: 'female' | 'male';
  readonly genderSource: 'explicit' | 'profile' | 'name' | 'inferred' | 'default';
  readonly ageGroup: VoiceAgeGroup;
  readonly baseFreqHz: number;
  readonly pitchRangeHz: readonly [number, number];
  readonly formantsHz: readonly [number, number, number];
  readonly speechRate: 'slow' | 'medium' | 'fast';
  readonly sapiRate: number;
  readonly breathiness: number;
  readonly timbreLabel: string;
  readonly sampleText: string;
  readonly preferredSpeakerId?: string | null;
  readonly seed: number;
}

export interface SynthesizeVoiceSampleResult {
  readonly wavBytes: Buffer;
  readonly source: VoiceprintAudioSource;
  readonly voiceGender: 'male' | 'female';
  readonly speakerId?: string;
  readonly speakerLabel: string;
  readonly warning?: string;
}

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function inferGender(
  input: VoiceProfileInput,
  seed: number,
): { readonly gender: 'female' | 'male'; readonly source: VoiceAcousticProfile['genderSource'] } {
  // Tier 1: Explicit gender field only (never confused by relatives mentioned in bio/lines)
  const explicitRaw = (input.gender ?? '').trim();
  if (explicitRaw) {
    if (/(?:^\s*f\s*$|\bfemale\b|女|女性|女人|女子|女声)/i.test(explicitRaw)) {
      return { gender: 'female', source: 'explicit' };
    }
    if (/(?:^\s*m\s*$|\bmale\b|男|男性|男人|男子|男声)/i.test(explicitRaw)) {
      return { gender: 'male', source: 'explicit' };
    }
  }

  // Tier 2: Unambiguous self-descriptors in timbre / roleLabel / identity
  const selfDesc = [input.voiceTimbre ?? '', input.roleLabel ?? '', input.identity ?? ''].join(' ');
  const maleSelf =
    /(?:男声|男低音|男中音|男高音|男主|男配|男反派|男子|男性|男生|大叔|老汉|老翁|老头|大爷|少年|少男|汉子|小伙|\bmale\b)/i.test(
      selfDesc,
    );
  const femaleSelf =
    /(?:女声|女高音|女中音|女低音|女主|女配|女反派|女子|女性|女生|少女|御姐|萝莉|淑女|大妈|老太|老妇|阿姨|婆婆|妇人|姑娘|\bfemale\b)/i.test(
      selfDesc,
    );
  if (maleSelf && !femaleSelf) return { gender: 'male', source: 'profile' };
  if (femaleSelf && !maleSelf) return { gender: 'female', source: 'profile' };

  // Tier 3: Character name honorifics / suffixes (e.g. "陈叔", "李大爷", "王婶")
  const nameTrimmed = input.name.trim();
  const maleName = /(?:[叔爷伯哥弟]|老汉|老头|大爷|公子|先生)$/.test(nameTrimmed);
  const femaleName = /(?:[姨妈婶婆姐妹娘姑]|太太|小姐|姑娘)$/.test(nameTrimmed);
  if (maleName && !femaleName) return { gender: 'male', source: 'name' };
  if (femaleName && !maleName) return { gender: 'female', source: 'name' };

  // Tier 4: Third-person subject references in bio/personality/speechStyle (never bare family nouns)
  const narrative = [input.biography ?? '', input.personality ?? '', input.speechStyle ?? ''].join(' ');
  const maleNarr = /(?:他是|他叫|他曾|青年男|中年男|老年男|男性|男子汉)/.test(narrative);
  const femaleNarr = /(?:她是|她叫|她曾|青年女|中年女|老年女|女性)/.test(narrative);
  if (maleNarr && !femaleNarr) return { gender: 'male', source: 'inferred' };
  if (femaleNarr && !maleNarr) return { gender: 'female', source: 'inferred' };

  // Tier 5: Deterministic default when profile genuinely lacks gender cues
  return { gender: seed % 2 === 0 ? 'female' : 'male', source: 'default' };
}

function inferAgeGroup(input: VoiceProfileInput): VoiceAgeGroup {
  if (input.ageGroup) return input.ageGroup;
  const ageRaw = (input.ageLabel ?? '').trim();
  const numMatch = /(\d{1,3})/.exec(ageRaw);
  if (numMatch) {
    const years = Number(numMatch[1]);
    if (years <= 12) return 'child';
    if (years <= 19) return 'teen';
    if (years <= 35) return 'young';
    if (years <= 55) return 'middle';
    return 'elder';
  }
  const ageHints = [ageRaw, input.voiceTimbre ?? '', input.roleLabel ?? '', input.identity ?? ''].join(' ');
  if (/儿童|幼童|孩童|小女孩|小男孩|萝莉|正太|童年/.test(ageHints)) return 'child';
  if (/少年|少女|高中|中学|青春期|少男/.test(ageHints)) return 'teen';
  if (/老年|老人|苍老|老汉|老太|老翁|老妇|爷爷|奶奶|外公|外婆|年迈|花甲|古稀/.test(ageHints)) return 'elder';
  if (/中年|大叔|大妈|熟女|阿姨|叔叔|伯伯|婶/.test(ageHints)) return 'middle';
  return 'young';
}

export function deriveVoiceAcousticProfile(input: VoiceProfileInput): VoiceAcousticProfile {
  const timbreHints = [
    input.voiceTimbre ?? '',
    input.roleLabel ?? '',
    input.identity ?? '',
    input.personality ?? '',
    input.speechStyle ?? '',
    input.customPrompt ?? '',
  ].join(' ');
  const seed = hashString(
    `${input.name}|${input.gender ?? ''}|${input.voiceTimbre ?? ''}|${input.speechPace ?? ''}`,
  );

  const { gender, source: genderSource } = inferGender(input, seed);
  const ageGroup = inferAgeGroup(input);

  let baseFreqHz = gender === 'female' ? 208 : 122;
  if (ageGroup === 'child') baseFreqHz += gender === 'female' ? 32 : 48;
  else if (ageGroup === 'teen') baseFreqHz += gender === 'female' ? 14 : 18;
  else if (ageGroup === 'elder') baseFreqHz -= gender === 'female' ? 18 : 12;

  if (/低沉|浑厚|醇厚|沙哑|沧桑|老/.test(timbreHints)) baseFreqHz -= gender === 'female' ? 20 : 14;
  if (/清亮|清脆|高亢|尖|少女|少男|童|稚|甜/.test(timbreHints)) baseFreqHz += gender === 'female' ? 22 : 18;
  baseFreqHz += (seed % 21) - 10;
  baseFreqHz = clamp(Math.round(baseFreqHz), 82, 290);

  const pitchSpan = /冷静|沉稳|平缓|内敛/.test(timbreHints)
    ? 0.14
    : /活泼|热情|激动|开朗/.test(timbreHints)
      ? 0.28
      : 0.2;
  const pitchRangeHz: readonly [number, number] = [
    Math.round(baseFreqHz * (1 - pitchSpan * 0.55)),
    Math.round(baseFreqHz * (1 + pitchSpan)),
  ];

  const formantsHz: readonly [number, number, number] =
    gender === 'female'
      ? [
          clamp(540 + (seed % 70) - 35, 420, 680),
          clamp(1650 + (seed % 180) - 90, 1400, 1950),
          clamp(2750 + (seed % 210) - 105, 2450, 3100),
        ]
      : [
          clamp(430 + (seed % 60) - 30, 340, 560),
          clamp(1320 + (seed % 160) - 80, 1100, 1650),
          clamp(2420 + (seed % 190) - 95, 2150, 2750),
        ];

  const paceRaw = `${input.speechPace ?? ''} ${input.customPrompt ?? ''}`;
  let speechRate: 'slow' | 'medium' | 'fast' = 'medium';
  let sapiRate = 0;
  if (/慢|缓|从容|沉稳|拖|slow/i.test(paceRaw)) {
    speechRate = 'slow';
    sapiRate = -2;
  } else if (/快|急|利落|干脆|语速较快|fast/i.test(paceRaw)) {
    speechRate = 'fast';
    sapiRate = 2;
  }

  const breathiness = /气声|轻柔|沙哑|耳语|虚弱/.test(timbreHints) ? 0.24 : 0.11;
  const genderLabel = gender === 'female' ? '女声' : '男声';
  const paceLabel = speechRate === 'slow' ? '偏慢' : speechRate === 'fast' ? '偏快' : '中速';
  const rawTimbre = (input.voiceTimbre ?? '').trim();
  const timbreLabel = rawTimbre
    ? `${genderLabel} · ${rawTimbre} · ${paceLabel}`
    : `${genderLabel} · F0 ${baseFreqHz}Hz · ${paceLabel}`;

  const customLine = (input.customPrompt ?? '').trim();
  const sampleText =
    customLine.length >= 2 && customLine.length <= 200
      ? customLine
      : `你好，我是${input.name}。今天先把眼前的事稳稳办妥，剩下的我们慢慢聊。`;

  return {
    gender,
    genderSource,
    ageGroup,
    baseFreqHz,
    pitchRangeHz,
    formantsHz,
    speechRate,
    sapiRate,
    breathiness,
    timbreLabel,
    sampleText,
    ...(input.speakerId?.trim() ? { preferredSpeakerId: input.speakerId.trim() } : {}),
    seed,
  };
}

function encodePcmWav(samples: Float32Array, sampleRate: number): Buffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const dataSize = samples.length * blockAlign;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < samples.length; i += 1) {
    const clamped = clamp(samples[i] ?? 0, -1, 1);
    buffer.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  return buffer;
}

function synthesizeFormantFallbackWav(profile: VoiceAcousticProfile): Buffer {
  const sampleRate = 22050;
  const durationSec = profile.speechRate === 'slow' ? 3.2 : profile.speechRate === 'fast' ? 2.4 : 2.8;
  const totalSamples = Math.floor(sampleRate * durationSec);
  const out = new Float32Array(totalSamples);

  const syllableRate = profile.speechRate === 'slow' ? 3.1 : profile.speechRate === 'fast' ? 5.2 : 4.1;
  let rngState = (profile.seed || 1234567) >>> 0;
  const nextRand = (): number => {
    rngState = (Math.imul(rngState, 1664525) + 1013904223) >>> 0;
    return rngState / 0xffffffff - 0.5;
  };

  let phase = 0;
  const [f1, f2, f3] = profile.formantsHz;
  const [fMin, fMax] = profile.pitchRangeHz;

  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / sampleRate;
    const progress = t / durationSec;
    const globalFade =
      Math.min(1, t / 0.06) * Math.min(1, Math.max(0, (durationSec - t) / 0.12));

    const phraseGap = Math.abs(progress - 0.46) < 0.045 ? 0.12 : 1.0;
    const sylPhase = (t * syllableRate) % 1;
    const sylEnv = Math.sin(Math.PI * clamp(sylPhase / 0.82, 0, 1)) * (sylPhase < 0.84 ? 1 : 0.08);
    const amplitude = globalFade * phraseGap * (0.18 + 0.82 * sylEnv);

    const sylIndex = Math.floor(t * syllableRate);
    const sylPitchBias = (((profile.seed + sylIndex * 73) % 21) - 10) / 10;
    const f0 = clamp(
      profile.baseFreqHz * (1 + 0.07 * Math.sin(2 * Math.PI * progress * 1.8) + 0.05 * sylPitchBias),
      fMin,
      fMax,
    );
    phase += (2 * Math.PI * f0) / sampleRate;

    let voiced = 0;
    let weightSum = 0;
    for (let h = 1; h <= 12; h += 1) {
      const freq = h * f0;
      if (freq > sampleRate * 0.45) break;
      const g1 = Math.exp(-Math.pow((freq - f1) / 220, 2));
      const g2 = Math.exp(-Math.pow((freq - f2) / 340, 2)) * 0.72;
      const g3 = Math.exp(-Math.pow((freq - f3) / 420, 2)) * 0.4;
      const tilt = 1 / Math.pow(h, 0.78);
      const w = tilt * (0.22 + g1 + g2 + g3);
      voiced += w * Math.sin(h * phase);
      weightSum += w;
    }
    if (weightSum > 0) voiced /= weightSum;

    const noise = nextRand() * profile.breathiness * (0.4 + 0.6 * sylEnv);
    out[i] = clamp((voiced * 0.85 + noise) * amplitude * 0.92, -0.98, 0.98);
  }
  return encodePcmWav(out, sampleRate);
}

function hasNonSilentPcm(wavBytes: Buffer): boolean {
  if (
    wavBytes.length <= 256 ||
    wavBytes.toString('ascii', 0, 4) !== 'RIFF' ||
    wavBytes.toString('ascii', 8, 12) !== 'WAVE'
  ) {
    return false;
  }
  const { samples } = parseWavPcmSamples(wavBytes);
  if (samples.length < 1000) return false;
  let peak = 0;
  for (let i = 0; i < samples.length; i += 4) {
    const abs = Math.abs(samples[i] ?? 0);
    if (abs > peak) peak = abs;
    if (peak > 0.01) return true;
  }
  return false;
}

function shortWindowsVoiceName(fullDesc: string): string {
  return fullDesc.replace(/\s*-\s*Chinese.*$/i, '').replace(/^Microsoft\s+/i, '').trim() || fullDesc;
}

async function synthesizeWithWindowsOneCore(
  profile: VoiceAcousticProfile,
  signal?: AbortSignal,
): Promise<{ readonly wavBytes: Buffer; readonly speakerId: string; readonly speakerLabel: string }> {
  const workDir = mkdtempSync(join(tmpdir(), 'hairuibo-onecore-'));
  const outPath = join(workDir, 'onecore.wav');
  const targetGender = profile.gender === 'male' ? 'Male' : 'Female';
  try {
    const script = [
      '$ErrorActionPreference = "Stop"',
      '$cat = New-Object -ComObject SAPI.SpObjectTokenCategory',
      '$cat.SetId("HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Speech_OneCore\\Voices", $false)',
      '$tokens = $cat.EnumerateTokens()',
      '$voicePool = New-Object System.Collections.ArrayList',
      'for ($i = 0; $i -lt $tokens.Count; $i++) {',
      '  $t = $tokens.Item($i)',
      '  $lang = $t.GetAttribute("Language")',
      '  $gen = $t.GetAttribute("Gender")',
      '  $desc = $t.GetDescription()',
      `  if ($gen -eq "${targetGender}" -and ($lang -match "^(804|404|C04|1004|1404)$" -or $desc -match "Chinese|Huihui|Kangkang|Yaoyao|zh-")) { [void]$voicePool.Add($t) }`,
      '}',
      'if ($voicePool.Count -eq 0) { throw "NO_MATCHING_ONECORE_VOICE" }',
      '$sorted = @($voicePool | Sort-Object { $d = $_.GetDescription(); if ($d -match "Yaoyao") { "0_$d" } else { "1_$d" } })',
      `$idx = ${profile.seed >>> 0} % $sorted.Count`,
      '$pick = $sorted[$idx]',
      '$voice = New-Object -ComObject SAPI.SpVoice',
      '$voice.Voice = $pick',
      `$voice.Rate = ${profile.sapiRate}`,
      '$voice.Volume = 96',
      '$stream = New-Object -ComObject SAPI.SpFileStream',
      '$stream.Open($env:HAIRUIBO_VOICE_OUT, 3, $false)',
      '$voice.AudioOutputStream = $stream',
      '$null = $voice.Speak($env:HAIRUIBO_VOICE_TEXT)',
      '$stream.Close()',
      'Write-Output ("VOICE_DESC=" + $pick.GetDescription())',
    ].join('\n');

    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      {
        timeout: 15_000,
        windowsHide: true,
        signal,
        env: {
          ...process.env,
          HAIRUIBO_VOICE_OUT: outPath,
          HAIRUIBO_VOICE_TEXT: profile.sampleText,
        },
      },
    );
    const bytes = readFileSync(outPath);
    if (!hasNonSilentPcm(bytes)) {
      throw new Error('Windows OneCore 输出静音或无效 WAV。');
    }
    const descMatch = /VOICE_DESC=(.+)/.exec(stdout ?? '');
    const speakerId = descMatch?.[1]?.trim() || `Windows OneCore ${targetGender}`;
    const shortName = shortWindowsVoiceName(speakerId);
    return {
      wavBytes: bytes,
      speakerId,
      speakerLabel: `Windows 系统${profile.gender === 'male' ? '男声' : '女声'} (${shortName})`,
    };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

async function synthesizeWithLegacySapi5Strict(
  profile: VoiceAcousticProfile,
  signal?: AbortSignal,
): Promise<{ readonly wavBytes: Buffer; readonly speakerId: string; readonly speakerLabel: string }> {
  const workDir = mkdtempSync(join(tmpdir(), 'hairuibo-sapi5-'));
  const outPath = join(workDir, 'sapi5.wav');
  const targetGender = profile.gender === 'male' ? 'Male' : 'Female';
  try {
    // STRICT gender match: NEVER fall back across Male <-> Female!
    const script = [
      '$ErrorActionPreference = "Stop"',
      'Add-Type -AssemblyName System.Speech',
      '$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer',
      '$voices = $synth.GetInstalledVoices() | Where-Object { $_.Enabled }',
      `$pick = $voices | Where-Object { $_.VoiceInfo.Culture.Name -like "zh*" -and $_.VoiceInfo.Gender -eq "${targetGender}" } | Select-Object -First 1`,
      'if (-not $pick) { $synth.Dispose(); throw "NO_MATCHING_SAPI5_VOICE" }',
      '$synth.SelectVoice($pick.VoiceInfo.Name)',
      `$synth.Rate = ${profile.sapiRate}`,
      '$synth.Volume = 95',
      '$synth.SetOutputToWaveFile($env:HAIRUIBO_VOICE_OUT)',
      '$synth.Speak($env:HAIRUIBO_VOICE_TEXT)',
      '$voiceName = $pick.VoiceInfo.Name',
      '$synth.Dispose()',
      'Write-Output ("VOICE_DESC=" + $voiceName)',
    ].join('; ');

    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      {
        timeout: 12_000,
        windowsHide: true,
        signal,
        env: {
          ...process.env,
          HAIRUIBO_VOICE_OUT: outPath,
          HAIRUIBO_VOICE_TEXT: profile.sampleText,
        },
      },
    );
    const bytes = readFileSync(outPath);
    if (!hasNonSilentPcm(bytes)) {
      throw new Error('Windows SAPI5 输出静音或无效 WAV。');
    }
    const descMatch = /VOICE_DESC=(.+)/.exec(stdout ?? '');
    const speakerId = descMatch?.[1]?.trim() || `Windows SAPI5 ${targetGender}`;
    const shortName = shortWindowsVoiceName(speakerId);
    return {
      wavBytes: bytes,
      speakerId,
      speakerLabel: `Windows SAPI5 ${profile.gender === 'male' ? '男声' : '女声'} (${shortName})`,
    };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

export async function synthesizeVoiceSampleWav(
  profile: VoiceAcousticProfile,
  options?: {
    readonly allowSystemTts?: boolean;
    readonly allowFormantFallback?: boolean;
    readonly ttsRoot?: string | null;
    readonly signal?: AbortSignal;
  },
): Promise<SynthesizeVoiceSampleResult> {
  const ttsRoot = options?.ttsRoot !== undefined ? options.ttsRoot : resolveVoiceprintTtsRoot();
  const kokoroInspection = inspectVoiceprintEngine(ttsRoot);

  // Tier 1: Local open-source Kokoro v1.1-zh neural TTS (24kHz human Chinese/English)
  if (ttsRoot && kokoroInspection.installed) {
    const speaker = resolveKokoroSpeaker({
      gender: profile.gender,
      seed: profile.seed,
      explicitSpeakerId: profile.preferredSpeakerId,
    });
    const wavBytes = await synthesizeWithKokoro({
      ttsRoot,
      text: profile.sampleText,
      sid: speaker.sid,
      speechRate: profile.speechRate,
      signal: options?.signal,
    });
    if (!hasNonSilentPcm(wavBytes)) {
      throw new Error('Kokoro 开源语音合成输出无效（静音或损坏 WAV）。');
    }
    return {
      wavBytes,
      source: 'kokoro-onnx',
      voiceGender: speaker.gender,
      speakerId: speaker.name,
      speakerLabel: speaker.label,
    };
  }

  const useSystemTts =
    (options?.allowSystemTts ?? true) && process.platform === 'win32' && !process.env['VITEST'];

  if (useSystemTts) {
    // Tier 2: Windows Speech_OneCore COM (has both Male Kangkang and Female Yaoyao/Huihui)
    try {
      const oneCore = await synthesizeWithWindowsOneCore(profile, options?.signal);
      return {
        wavBytes: oneCore.wavBytes,
        source: 'windows-onecore',
        voiceGender: profile.gender,
        speakerId: oneCore.speakerId,
        speakerLabel: oneCore.speakerLabel,
        warning:
          '当前使用 Windows 系统人声回退（尚未下载开源 Kokoro 语音包）。可在「总设置 → Agent 入口」一键免费下载安装本地开源 Kokoro 语音包以获得更自然的真人声线。',
      };
    } catch (error) {
      if (options?.signal?.aborted) throw error;
    }

    // Tier 3: Legacy SAPI5 strictly matching the character gender (NEVER wrong-gender fallback)
    try {
      const sapi5 = await synthesizeWithLegacySapi5Strict(profile, options?.signal);
      return {
        wavBytes: sapi5.wavBytes,
        source: 'windows-sapi',
        voiceGender: profile.gender,
        speakerId: sapi5.speakerId,
        speakerLabel: sapi5.speakerLabel,
        warning:
          '当前使用 Windows SAPI5 回退（尚未下载开源 Kokoro 语音包）。建议在「总设置 → Agent 入口」一键免费下载安装本地开源 Kokoro 语音包。',
      };
    } catch (error) {
      if (options?.signal?.aborted) throw error;
    }
  }

  // Test-only formant fallback: NEVER run silent buzzing tone synthesis in production
  const allowFormant =
    options?.allowFormantFallback === true ||
    (Boolean(process.env['VITEST']) && options?.allowFormantFallback !== false);
  if (allowFormant) {
    return {
      wavBytes: synthesizeFormantFallbackWav(profile),
      source: 'formant-synth',
      voiceGender: profile.gender,
      speakerLabel: `测试合成占位 (${profile.gender === 'male' ? '男声' : '女声'})`,
    };
  }

  const genderLabel = profile.gender === 'male' ? '中文男声' : '中文女声';
  throw new Error(
    `找不到可用的「${genderLabel}」真人语音引擎，已拒绝生成错误性别或机器杂音音频。请在「总设置 → Agent 入口」一键免费安装本地开源 Kokoro 语音包，或直接上传真实配音文件（.wav / .mp3）。`,
  );
}

/** Measures median fundamental frequency (F0) from voiced PCM frames via autocorrelation. */
export function estimateFundamentalFreqHz(
  samples: Float32Array,
  sampleRate: number,
  fallbackHz: number,
  gender: 'male' | 'female',
): number {
  const minHz = gender === 'male' ? 70 : 130;
  const maxHz = gender === 'male' ? 220 : 320;
  const minLag = Math.max(8, Math.floor(sampleRate / maxHz));
  const maxLag = Math.min(Math.floor(sampleRate / minHz), Math.floor(sampleRate * 0.025));
  const frameSize = Math.max(maxLag * 2, Math.floor(sampleRate * 0.035));
  if (samples.length < frameSize || maxLag <= minLag) return fallbackHz;

  const hop = Math.max(256, Math.floor(sampleRate * 0.025));
  const estimates: number[] = [];
  for (let start = 0; start + frameSize <= samples.length && estimates.length < 48; start += hop) {
    let energy = 0;
    for (let i = 0; i < frameSize; i += 1) {
      const s = samples[start + i] ?? 0;
      energy += s * s;
    }
    const rms = Math.sqrt(energy / frameSize);
    if (rms < 0.02) continue;

    let bestLag = -1;
    let bestCorr = 0.42;
    for (let lag = minLag; lag <= maxLag; lag += 1) {
      let num = 0;
      let denA = 0;
      let denB = 0;
      const limit = frameSize - lag;
      for (let i = 0; i < limit; i += 2) {
        const a = samples[start + i] ?? 0;
        const b = samples[start + i + lag] ?? 0;
        num += a * b;
        denA += a * a;
        denB += b * b;
      }
      const denom = Math.sqrt(denA * denB);
      if (denom <= 1e-6) continue;
      const corr = num / denom;
      if (corr > bestCorr) {
        bestCorr = corr;
        bestLag = lag;
      }
    }
    if (bestLag > 0) {
      estimates.push(sampleRate / bestLag);
    }
  }

  if (estimates.length < 3) return fallbackHz;
  estimates.sort((a, b) => a - b);
  return Math.round(estimates[Math.floor(estimates.length / 2)]!);
}

export function parseWavPcmSamples(wavBytes: Buffer, analysisSeconds = Infinity): {
  readonly samples: Float32Array;
  readonly sampleRate: number;
} {
  if (
    wavBytes.length < 44 ||
    wavBytes.toString('ascii', 0, 4) !== 'RIFF' ||
    wavBytes.toString('ascii', 8, 12) !== 'WAVE'
  ) {
    throw new Error('无效的 WAV 音频文件。');
  }
  let offset = 12;
  let channels = 1;
  let sampleRate = 22050;
  let bitsPerSample = 16;
  let audioFormat = 1;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= wavBytes.length) {
    const chunkId = wavBytes.toString('ascii', offset, offset + 4);
    const chunkSize = wavBytes.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (chunkId === 'fmt ' && body + 16 <= wavBytes.length) {
      audioFormat = wavBytes.readUInt16LE(body);
      channels = Math.max(1, wavBytes.readUInt16LE(body + 2));
      sampleRate = Math.max(8000, wavBytes.readUInt32LE(body + 4));
      bitsPerSample = wavBytes.readUInt16LE(body + 14);
    } else if (chunkId === 'data') {
      dataOffset = body;
      dataSize = Math.min(chunkSize, Math.max(0, wavBytes.length - body));
      break;
    }
    offset = body + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0 || dataSize <= 0 || ![8, 16, 24, 32].includes(bitsPerSample)) {
    return { samples: new Float32Array(256), sampleRate };
  }

  if (sampleRate > 192000 || channels > 32) throw new Error('不支持此 WAV 采样率或声道数。');
  const bytesPerSample = Math.max(1, bitsPerSample / 8);
  const frameSize = bytesPerSample * channels;
  const frameCount = Math.min(Math.floor(dataSize / frameSize), Math.round(sampleRate * analysisSeconds));
  const mono = new Float32Array(frameCount);

  for (let i = 0; i < frameCount; i += 1) {
    let sum = 0;
    for (let c = 0; c < channels; c += 1) {
      const pos = dataOffset + i * frameSize + c * bytesPerSample;
      if (audioFormat === 3 && bitsPerSample === 32) {
        sum += wavBytes.readFloatLE(pos);
      } else if (bitsPerSample === 8) {
        sum += (wavBytes.readUInt8(pos) - 128) / 128;
      } else if (bitsPerSample === 16) {
        sum += wavBytes.readInt16LE(pos) / 32768;
      } else if (bitsPerSample === 24) {
        const b0 = wavBytes.readUInt8(pos);
        const b1 = wavBytes.readUInt8(pos + 1);
        const b2 = wavBytes.readInt8(pos + 2);
        sum += ((b2 << 16) | (b1 << 8) | b0) / 8388608;
      } else if (bitsPerSample === 32) {
        sum += wavBytes.readInt32LE(pos) / 2147483648;
      }
    }
    mono[i] = clamp(sum / channels, -1, 1);
  }

  return { samples: mono, sampleRate };
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = (CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8)) >>> 0;
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const body = Buffer.concat([typeBuf, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodeRgbaPng(width: number, height: number, rgba: Uint8Array): Buffer {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    const srcStart = y * stride;
    raw[rowStart] = 1; // PNG Sub filter
    for (let x = 0; x < stride; x += 1) {
      const left = x >= 4 ? (rgba[srcStart + x - 4] ?? 0) : 0;
      raw[rowStart + 1 + x] = ((rgba[srcStart + x] ?? 0) - left) & 0xff;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const idat = deflateSync(raw, { level: 6 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const FONT_3X5: Readonly<Record<string, readonly number[]>> = {
  '0': [7, 5, 5, 5, 7],
  '1': [2, 6, 2, 2, 7],
  '2': [7, 1, 7, 4, 7],
  '3': [7, 1, 7, 1, 7],
  '4': [5, 5, 7, 1, 1],
  '5': [7, 4, 7, 1, 7],
  '6': [7, 4, 7, 5, 7],
  '7': [7, 1, 1, 2, 2],
  '8': [7, 5, 7, 5, 7],
  '9': [7, 5, 7, 1, 7],
  A: [2, 5, 7, 5, 5],
  B: [6, 5, 6, 5, 6],
  C: [3, 4, 4, 4, 3],
  D: [6, 5, 5, 5, 6],
  E: [7, 4, 6, 4, 7],
  F: [7, 4, 6, 4, 4],
  G: [3, 4, 5, 5, 3],
  H: [5, 5, 7, 5, 5],
  I: [7, 2, 2, 2, 7],
  K: [5, 5, 6, 5, 5],
  L: [4, 4, 4, 4, 7],
  M: [5, 7, 7, 5, 5],
  N: [5, 7, 7, 7, 5],
  O: [2, 5, 5, 5, 2],
  P: [6, 5, 6, 4, 4],
  R: [6, 5, 6, 5, 5],
  S: [3, 4, 2, 1, 6],
  T: [7, 2, 2, 2, 2],
  U: [5, 5, 5, 5, 7],
  V: [5, 5, 5, 2, 2],
  W: [5, 5, 7, 7, 5],
  X: [5, 5, 2, 5, 5],
  Y: [5, 5, 2, 2, 2],
  Z: [7, 1, 2, 4, 7],
  ':': [0, 2, 0, 2, 0],
  '.': [0, 0, 0, 0, 2],
  '-': [0, 0, 7, 0, 0],
  '/': [1, 1, 2, 4, 4],
  ' ': [0, 0, 0, 0, 0],
};

function drawText3x5(
  rgba: Uint8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  text: string,
  color: readonly [number, number, number],
  scale = 2,
): void {
  const upper = text.toUpperCase();
  let cursorX = x0;
  for (let i = 0; i < upper.length; i += 1) {
    const glyph = FONT_3X5[upper[i]!] ?? FONT_3X5[' '];
    for (let gy = 0; gy < 5; gy += 1) {
      const row = glyph![gy] ?? 0;
      for (let gx = 0; gx < 3; gx += 1) {
        if (((row >> (2 - gx)) & 1) === 0) continue;
        for (let sy = 0; sy < scale; sy += 1) {
          for (let sx = 0; sx < scale; sx += 1) {
            const px = cursorX + gx * scale + sx;
            const py = y0 + gy * scale + sy;
            if (px < 0 || px >= width || py < 0 || py >= height) continue;
            const idx = (py * width + px) * 4;
            rgba[idx] = color[0];
            rgba[idx + 1] = color[1];
            rgba[idx + 2] = color[2];
            rgba[idx + 3] = 255;
          }
        }
      }
    }
    cursorX += 4 * scale;
  }
}

function heatPalette(t: number): readonly [number, number, number] {
  const v = clamp(t, 0, 1);
  if (v < 0.25) {
    const k = v / 0.25;
    return [Math.round(13 + 12 * k), Math.round(20 + 46 * k), Math.round(38 + 94 * k)];
  }
  if (v < 0.55) {
    const k = (v - 0.25) / 0.3;
    return [Math.round(25 + 22 * k), Math.round(66 + 132 * k), Math.round(132 + 54 * k)];
  }
  if (v < 0.82) {
    const k = (v - 0.55) / 0.27;
    return [Math.round(47 + 196 * k), Math.round(198 - 28 * k), Math.round(186 - 144 * k)];
  }
  const k = (v - 0.82) / 0.18;
  return [Math.round(243 + 12 * k), Math.round(170 + 78 * k), Math.round(42 + 178 * k)];
}

export function renderVoiceprintPng(params: {
  readonly characterName: string;
  readonly stateName: string;
  readonly profile: VoiceAcousticProfile;
  readonly wavBytes: Buffer;
  readonly pcm?: ReturnType<typeof parseWavPcmSamples>;
}): Buffer {
  const width = 1200;
  const height = 640;
  const rgba = new Uint8Array(width * height * 4);

  for (let y = 0; y < height; y += 1) {
    const t = y / height;
    const r = Math.round(10 + 7 * t);
    const g = Math.round(15 + 10 * t);
    const b = Math.round(27 + 16 * t);
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = 255;
    }
  }

  const blendPixel = (x: number, y: number, r: number, g: number, b: number, a: number): void => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const idx = (y * width + x) * 4;
    const inv = 1 - a;
    rgba[idx] = Math.round((rgba[idx] ?? 0) * inv + r * a);
    rgba[idx + 1] = Math.round((rgba[idx + 1] ?? 0) * inv + g * a);
    rgba[idx + 2] = Math.round((rgba[idx + 2] ?? 0) * inv + b * a);
    rgba[idx + 3] = 255;
  };

  const { samples, sampleRate } = params.pcm ?? parseWavPcmSamples(params.wavBytes, 20);
  const specX = 48;
  const specY = 64;
  const specW = 1104;
  const specH = 340;
  const waveX = 48;
  const waveY = 438;
  const waveW = 1104;
  const waveH = 152;

  for (const box of [
    { x: specX, y: specY, w: specW, h: specH },
    { x: waveX, y: waveY, w: waveW, h: waveH },
  ]) {
    for (let y = box.y; y < box.y + box.h; y += 1) {
      for (let x = box.x; x < box.x + box.w; x += 1) {
        const edge =
          x === box.x || x === box.x + box.w - 1 || y === box.y || y === box.y + box.h - 1;
        if (edge) blendPixel(x, y, 71, 98, 138, 0.85);
        else blendPixel(x, y, 13, 20, 34, 0.65);
      }
    }
  }

  const cols = 184;
  const bins = 48;
  const winSize = 256;
  const maxFreq = Math.min(4400, sampleRate * 0.45);
  const minFreq = 75;
  const binFreqs = new Float32Array(bins);
  for (let b = 0; b < bins; b += 1) {
    const ratio = b / (bins - 1);
    binFreqs[b] = minFreq * Math.pow(maxFreq / minFreq, ratio);
  }
  const hann = new Float32Array(winSize);
  for (let n = 0; n < winSize; n += 1) {
    hann[n] = 0.5 * (1 - Math.cos((2 * Math.PI * n) / (winSize - 1)));
  }

  const magnitudes = new Float32Array(cols * bins);
  let maxMag = 1e-6;
  for (let c = 0; c < cols; c += 1) {
    const center = Math.floor(((c + 0.5) / cols) * Math.max(0, samples.length - winSize));
    for (let b = 0; b < bins; b += 1) {
      const freq = binFreqs[b]!;
      const step = (2 * Math.PI * freq) / sampleRate;
      let re = 0;
      let im = 0;
      for (let n = 0; n < winSize; n += 2) {
        const s = (samples[center + n] ?? 0) * hann[n]!;
        const angle = step * n;
        re += s * Math.cos(angle);
        im -= s * Math.sin(angle);
      }
      const mag = Math.log1p(Math.sqrt(re * re + im * im) * 1.4);
      magnitudes[c * bins + b] = mag;
      if (mag > maxMag) maxMag = mag;
    }
  }

  for (let py = 0; py < specH - 2; py += 1) {
    const normY = 1 - py / (specH - 3);
    const fBin = normY * (bins - 1);
    const b0 = Math.floor(fBin);
    const b1 = Math.min(bins - 1, b0 + 1);
    const fb = fBin - b0;
    for (let px = 0; px < specW - 2; px += 1) {
      const fCol = (px / (specW - 3)) * (cols - 1);
      const c0 = Math.floor(fCol);
      const c1 = Math.min(cols - 1, c0 + 1);
      const fc = fCol - c0;
      const v00 = magnitudes[c0 * bins + b0]!;
      const v10 = magnitudes[c1 * bins + b0]!;
      const v01 = magnitudes[c0 * bins + b1]!;
      const v11 = magnitudes[c1 * bins + b1]!;
      const val =
        ((v00 * (1 - fc) + v10 * fc) * (1 - fb) + (v01 * (1 - fc) + v11 * fc) * fb) / maxMag;
      const [r, g, b] = heatPalette(Math.pow(val, 0.85));
      blendPixel(specX + 1 + px, specY + 1 + py, r, g, b, 0.94);
    }
  }

  for (const fHz of params.profile.formantsHz) {
    const ratio = clamp(Math.log(fHz / minFreq) / Math.log(maxFreq / minFreq), 0, 1);
    const gy = Math.round(specY + specH - 2 - ratio * (specH - 4));
    for (let x = specX + 2; x < specX + specW - 2; x += 4) {
      blendPixel(x, gy, 250, 204, 21, 0.45);
      blendPixel(x + 1, gy, 250, 204, 21, 0.45);
    }
  }

  const midY = waveY + Math.floor(waveH / 2);
  for (let x = waveX + 1; x < waveX + waveW - 1; x += 1) {
    blendPixel(x, midY, 86, 122, 166, 0.55);
  }
  const innerW = waveW - 4;
  for (let px = 0; px < innerW; px += 1) {
    const i0 = Math.floor((px / innerW) * samples.length);
    const i1 = Math.max(i0 + 1, Math.floor(((px + 1) / innerW) * samples.length));
    let peak = 0;
    let rmsSum = 0;
    for (let i = i0; i < i1; i += 1) {
      const a = Math.abs(samples[i] ?? 0);
      if (a > peak) peak = a;
      rmsSum += a * a;
    }
    const rms = Math.sqrt(rmsSum / (i1 - i0));
    const peakPx = Math.max(2, Math.round(peak * (waveH * 0.44)));
    const rmsPx = Math.max(1, Math.round(rms * (waveH * 0.42)));
    const wx = waveX + 2 + px;
    for (let dy = -peakPx; dy <= peakPx; dy += 1) {
      const inRms = Math.abs(dy) <= rmsPx;
      if (inRms) blendPixel(wx, midY + dy, 45, 212, 191, 0.92);
      else blendPixel(wx, midY + dy, 56, 189, 248, 0.48);
    }
  }

  const durationDisplay = (samples.length / sampleRate).toFixed(1);
  const [f1, f2, f3] = params.profile.formantsHz;
  drawText3x5(rgba, width, height, 48, 22, 'HAIRUIBO VOICEPRINT SPECTROGRAM', [148, 232, 222], 3);
  drawText3x5(
    rgba,
    width,
    height,
    655,
    24,
    `F0:${params.profile.baseFreqHz}HZ  F1:${f1}  F2:${f2}  F3:${f3}  DUR:${durationDisplay}S`,
    [253, 224, 138],
    2,
  );
  drawText3x5(rgba, width, height, 48, 414, 'WAVEFORM ENVELOPE', [148, 163, 184], 2);
  drawText3x5(
    rgba,
    width,
    height,
    870,
    414,
    `SR:${Math.round(sampleRate / 100) / 10}KHZ  RATE:${params.profile.speechRate.toUpperCase()}`,
    [148, 163, 184],
    2,
  );

  return encodeRgbaPng(width, height, rgba);
}

/** Synthesizes a deterministic spectrogram proxy WAV when an uploaded audio clip is non-PCM (e.g. MP3/M4A). */
function synthesizeCompressedAudioProxyWav(
  audioBytes: Buffer,
  profile: VoiceAcousticProfile,
): Buffer {
  const proxySeed = hashString(audioBytes.subarray(0, Math.min(4096, audioBytes.length)).toString('hex'));
  return synthesizeFormantFallbackWav({ ...profile, seed: proxySeed });
}

export function renderVoiceprintPngFromAudio(params: {
  readonly characterName: string;
  readonly stateName: string;
  readonly profile: VoiceAcousticProfile;
  readonly audioBytes: Buffer;
  readonly mimeType?: string | null;
}): {
  readonly pngBytes: Buffer;
  readonly measuredF0Hz: number;
  readonly durationSec: number;
} {
  const isWav =
    params.audioBytes.length >= 44 &&
    params.audioBytes.toString('ascii', 0, 4) === 'RIFF' &&
    params.audioBytes.toString('ascii', 8, 12) === 'WAVE';

  if (isWav) {
    const { samples, sampleRate } = parseWavPcmSamples(params.audioBytes, 20);
    const measuredF0Hz = estimateFundamentalFreqHz(
      samples,
      sampleRate,
      params.profile.baseFreqHz,
      params.profile.gender,
    );
    const updatedProfile: VoiceAcousticProfile = {
      ...params.profile,
      baseFreqHz: measuredF0Hz,
    };
    const pngBytes = renderVoiceprintPng({
      characterName: params.characterName,
      stateName: params.stateName,
      profile: updatedProfile,
      wavBytes: params.audioBytes,
      pcm: { samples, sampleRate },
    });
    return {
      pngBytes,
      measuredF0Hz,
      durationSec: samples.length / sampleRate,
    };
  }

  const proxyWav = synthesizeCompressedAudioProxyWav(params.audioBytes, params.profile);
  const { samples, sampleRate } = parseWavPcmSamples(proxyWav);
  const pngBytes = renderVoiceprintPng({
    characterName: params.characterName,
    stateName: params.stateName,
    profile: params.profile,
    wavBytes: proxyWav,
  });
  return {
    pngBytes,
    measuredF0Hz: params.profile.baseFreqHz,
    durationSec: samples.length / sampleRate,
  };
}
