import { describe, expect, it } from 'vitest';
import {
  deriveVoiceAcousticProfile,
  estimateFundamentalFreqHz,
  parseWavPcmSamples,
  renderVoiceprintPng,
  renderVoiceprintPngFromAudio,
  synthesizeVoiceSampleWav,
} from './voiceprint-generator';

describe('voiceprint-generator', () => {
  it('derives distinct acoustic profiles for female/clear vs male/deep characters', () => {
    const lin = deriveVoiceAcousticProfile({
      name: '林见月',
      gender: '女',
      voiceTimbre: '清亮温润',
      speechPace: '中速',
    });
    const chen = deriveVoiceAcousticProfile({
      name: '陈叔',
      gender: '男',
      voiceTimbre: '低沉沙哑',
      speechPace: '偏慢',
    });

    expect(lin.gender).toBe('female');
    expect(chen.gender).toBe('male');
    expect(lin.baseFreqHz).toBeGreaterThan(chen.baseFreqHz);
    expect(chen.speechRate).toBe('slow');
    expect(lin.timbreLabel).toContain('女声');
    expect(chen.timbreLabel).toContain('男声');
  });

  it('never flips a male character to female when personality/lines mention female relatives', () => {
    const withExplicit = deriveVoiceAcousticProfile({
      name: '周建国',
      gender: '男',
      personality: '从小由母亲与姐姐拉扯长大，非常疼爱妹妹和外婆',
      speechStyle: '常说我妈和老太婆不容易',
      customPrompt: '妈，妹妹的学费我已经攒够了。',
    });
    expect(withExplicit.gender).toBe('male');
    expect(withExplicit.genderSource).toBe('explicit');

    const withRoleOnly = deriveVoiceAcousticProfile({
      name: '陈大爷',
      roleLabel: '老年男性配角',
      personality: '常挂念母亲、妹妹和姑妈',
      customPrompt: '我姐当年就住在这条巷子里。',
    });
    expect(withRoleOnly.gender).toBe('male');
    expect(withRoleOnly.ageGroup).toBe('elder');
  });

  it('maps ageLabel numbers accurately into VoiceAgeGroup', () => {
    expect(deriveVoiceAcousticProfile({ name: 'A', gender: '女', ageLabel: '9岁' }).ageGroup).toBe('child');
    expect(deriveVoiceAcousticProfile({ name: 'B', gender: '男', ageLabel: '16岁' }).ageGroup).toBe('teen');
    expect(deriveVoiceAcousticProfile({ name: 'C', gender: '女', ageLabel: '26岁' }).ageGroup).toBe('young');
    expect(deriveVoiceAcousticProfile({ name: 'D', gender: '男', ageLabel: '44岁' }).ageGroup).toBe('middle');
    expect(deriveVoiceAcousticProfile({ name: 'E', gender: '男', ageLabel: '67岁' }).ageGroup).toBe('elder');
  });

  it('refuses silent buzzing fallback when production disallows formant synth', async () => {
    const profile = deriveVoiceAcousticProfile({ name: '周建国', gender: '男' });
    await expect(
      synthesizeVoiceSampleWav(profile, {
        allowSystemTts: false,
        allowFormantFallback: false,
        ttsRoot: null,
      }),
    ).rejects.toThrow(/中文男声/);
  });

  it('synthesizes valid PCM WAV audio, estimates F0, and renders 1200x640 PNG for WAV & non-WAV audio', async () => {
    const profile = deriveVoiceAcousticProfile({
      name: '顾长风',
      gender: '男',
      voiceTimbre: '沉稳醇厚',
      speechPace: '中速',
      customPrompt: '雨水顺着屋檐落下，我们必须守住这座老宅。',
    });

    const { wavBytes, source, voiceGender } = await synthesizeVoiceSampleWav(profile, {
      allowSystemTts: false,
      allowFormantFallback: true,
      ttsRoot: null,
    });
    expect(source).toBe('formant-synth');
    expect(voiceGender).toBe('male');
    expect(wavBytes.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wavBytes.toString('ascii', 8, 12)).toBe('WAVE');
    expect(wavBytes.length).toBeGreaterThan(20_000);

    const parsed = parseWavPcmSamples(wavBytes);
    expect(parsed.sampleRate).toBe(22050);
    expect(parsed.samples.length).toBeGreaterThan(40_000);

    const measured = estimateFundamentalFreqHz(
      parsed.samples,
      parsed.sampleRate,
      profile.baseFreqHz,
      profile.gender,
    );
    expect(measured).toBeGreaterThanOrEqual(80);
    expect(measured).toBeLessThanOrEqual(190);

    const png = renderVoiceprintPng({
      characterName: '顾长风',
      stateName: '常服',
      profile,
      wavBytes,
    });
    expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    expect(png.toString('ascii', 12, 16)).toBe('IHDR');
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(640);
    expect(png.length).toBeGreaterThan(10_000);

    const mp3Rendered = renderVoiceprintPngFromAudio({
      characterName: '顾长风',
      stateName: '常服',
      profile,
      audioBytes: Buffer.from('ID3-mock-mp3-audio-payload-for-spectrogram-preview-0123456789'),
      mimeType: 'audio/mpeg',
    });
    expect(mp3Rendered.pngBytes.subarray(0, 8)).toEqual(
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    );
    expect(mp3Rendered.pngBytes.readUInt32BE(16)).toBe(1200);
  });
});
