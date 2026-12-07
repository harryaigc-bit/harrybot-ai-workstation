// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VoiceDesignWorkshopDialog } from './VoiceDesignWorkshopDialog';

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 25));
}

describe('VoiceDesignDialog / VoiceDesignWorkshopDialog', () => {
  let host: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => {
      root?.unmount();
    });
    host.remove();
    vi.unstubAllGlobals();
  });

  it('renders clean Apple-minimalist 500px voice design flow, shows placeholder notice when flagged, and locks selected seed', async () => {
    const voiceDesignPreview = vi.fn().mockResolvedValue({
      previewToken: 'preview-tok-1',
      designPrompt: '冷静女法医',
      sampleLine: '检验结果出来了。',
      voiceGender: 'female',
      candidates: [
        {
          candidateId: 'cand-A',
          label: '候选 A · 清冷御姐',
          directionHint: '主匹配音色',
          provider: 'minimax_voice_design',
          audioSource: 'minimax-voice-design',
          audioBase64: 'UklGRg==',
          mimeType: 'audio/wav',
          durationMs: 2400,
          baseFreqHz: 215,
          speakerLabel: 'MiniMax 捏声',
          externalVoiceId: 'mm-voice-01',
          isPlaceholder: false,
          speedRatio: 1,
          pitchShiftSemitones: 0,
          voiceGender: 'female',
        },
        {
          candidateId: 'cand-B',
          label: '候选 B · 低沉微哑',
          directionHint: '质感变体',
          provider: 'kokoro_local',
          audioSource: 'kokoro-onnx',
          audioBase64: 'UklGRg==',
          mimeType: 'audio/wav',
          durationMs: 2500,
          baseFreqHz: 198,
          speakerLabel: '女声 B',
          isPlaceholder: true,
          speedRatio: 0.95,
          pitchShiftSemitones: -1,
          voiceGender: 'female',
        },
      ],
    });
    const voiceLockCharacterSeed = vi.fn().mockResolvedValue({
      voiceprintAssetId: 'img-1',
      audioAssetId: 'aud-1',
      speakerLabel: 'MiniMax 捏声',
      audioSource: 'minimax-voice-design',
      durationMs: 2400,
      baseFreqHz: 215,
      voiceGender: 'female',
      soundEntryName: '沈知微（声纹）',
      voiceIdentity: {
        provider: 'minimax_voice_design',
        designPrompt: '冷静女法医',
        seedAudioAssetId: 'aud-1',
        voiceprintImageAssetId: 'img-1',
        speedRatio: 1,
        pitchShiftSemitones: 0,
        sampleLine: '检验结果出来了。',
        baseFreqHz: 215,
        speakerLabel: 'MiniMax 捏声',
        voiceGender: 'female',
        isPlaceholder: false,
      },
    });

    vi.stubGlobal('hairuiboAgent', { voiceDesignPreview, voiceLockCharacterSeed });
    vi.stubGlobal('hairuiboAPI', { listAssets: vi.fn().mockResolvedValue({ assets: [] }) });

    const onLocked = vi.fn();
    const onClose = vi.fn();

    await act(async () => {
      root?.render(
        <VoiceDesignWorkshopDialog
          projectId="proj-1"
          characterId="char-1"
          characterName="沈知微"
          initialAgeGroup="young"
          onLocked={onLocked}
          onClose={onClose}
        />,
      );
    });
    await settle();

    expect(document.querySelector('[data-od-id="voice-workshop-tab-ai"]')?.textContent).toContain(
      'AI 按人设捏音色',
    );
    expect(document.querySelector('[data-od-id="voice-workshop-tab-upload"]')?.textContent).toContain(
      '导入参考音频',
    );

    const chip = Array.from(document.querySelectorAll<HTMLButtonElement>('.voice-modifier-chip')).find((b) =>
      b.textContent?.includes('清冷疏离'),
    );
    await act(async () => {
      chip?.click();
    });

    const previewBtn = document.querySelector<HTMLButtonElement>('[data-od-id="voice-workshop-preview-btn"]')!;
    await act(async () => {
      previewBtn.click();
    });
    await settle();

    expect(voiceDesignPreview).toHaveBeenCalledWith(
      expect.objectContaining({
        ageGroup: 'young',
        designPrompt: expect.stringContaining('清冷疏离'),
      }),
    );
    const candidatesBox = document.querySelector('[data-od-id="voice-workshop-candidates"]')!;
    expect(candidatesBox.textContent).toContain('候选 A · 清冷御姐');
    expect(candidatesBox.textContent).toContain('F0 215Hz');
    expect(document.querySelector('[data-od-id="voice-placeholder-banner"]')?.textContent).toContain(
      '基础朗读占位',
    );

    const lockBtn = document.querySelector<HTMLButtonElement>('[data-od-id="voice-workshop-lock-btn"]')!;
    await act(async () => {
      lockBtn.click();
    });
    await settle();

    expect(voiceLockCharacterSeed).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'proj-1',
        characterId: 'char-1',
        previewToken: 'preview-tok-1',
        candidateId: 'cand-A',
      }),
    );
    expect(onLocked).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
