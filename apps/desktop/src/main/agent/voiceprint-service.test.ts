import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { CharacterAssetService, CharacterService } from '@hairuibo/character-core';
import { AssetImportService, AssetReferenceService, AssetService } from '@hairuibo/asset-core';
import { WorkEntryService, WorkLinkService } from '@hairuibo/portfolio-production';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';

const fixture = useWorkspaceFixture();
const sendMock = vi.fn();

vi.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: () => [{ isDestroyed: () => false, webContents: { send: sendMock } }],
  },
  nativeImage: {},
  net: {},
}));
vi.mock('../ipc/project-session-access', () => ({
  getActiveProjectRef: () => ({
    projectId: fixture.projectId,
    sessionId: 'voiceprint-session',
    projectRoot: fixture.root,
    readOnly: false,
  }),
  getSharedProjectSession: () => ({
    getDb: () => fixture.db,
  }),
}));
vi.mock('../ipc/general-library', () => ({
  getGeneralLibrary: vi.fn(),
  runInGeneralScope: (fn: () => unknown) => fn(),
}));
vi.mock('../ipc/reference-library-handlers', () => ({ getReferenceLibraryHost: vi.fn() }));
vi.mock('../ipc/prompt-service-factory', () => ({ getPromptWorkspaceService: vi.fn() }));
vi.mock('../ipc/prompt-source-options', () => ({ readPromptSourceOptions: vi.fn() }));

import { deriveVoiceAcousticProfile, synthesizeVoiceSampleWav } from './voiceprint-generator';
import { createDesktopAgentServices } from './desktop-services';
import type { AgentSettings } from './settings';

describe('generateCharacterVoiceprint real SQLite integration', () => {
  it('generates PNG voiceprint + WAV audio, binds VOICEPRINT/VOICE_SAMPLE to state, updates metadata cards, and upserts SOUND work entry cleanly across repeated runs', async () => {
    const projectId = fixture.projectId;
    const work = new WorkLinkService(fixture.db).createWithCategory(projectId, '栖霞里19号', 'MOVIE');
    const charService = new CharacterService(fixture.db);
    const { character: char } = charService.createCharacter({
      projectId,
      collectionId: work.collectionId!,
      name: '周建国',
      roleLabel: '主角',
    });
    charService.updateState(projectId, char.defaultStateId, {
      corePersonalityOverride: '嘴硬心软，护短重情义',
      baseSpeechStyleOverride: '大嗓门，干脆利落',
      profileFields: {
        gender: '男',
        voiceTimbre: '低沉沙哑苍老男声',
        speechPace: '偏慢沉稳',
      },
    });

    const service = createDesktopAgentServices({
      imageConnection: () => null,
      nanoRefine: () => ({ autoAfterSheet: false, mode: 'sheet_and_closeup' }),
    } as unknown as AgentSettings);

    const first = await service.generateVoiceprint(
      { projectId, characterId: char.id, stateId: char.defaultStateId },
      new AbortController().signal,
    );

    expect(first.saved).toBe(true);
    expect(first.characterId).toBe(char.id);
    expect(first.stateId).toBe(char.defaultStateId);
    expect(first.voiceGender).toBe('male');
    expect(first.speakerLabel).toBeTruthy();
    expect(first.soundEntryName).toBe('周建国（声纹）');
    expect(first.soundWorkEntryId).toBeTruthy();

    const assets = new AssetService(fixture.db);
    expect(assets.get(projectId, first.voiceprintAssetId).type).toBe('IMAGE');
    expect(assets.get(projectId, first.audioAssetId).type).toBe('AUDIO');

    const charAssets = new CharacterAssetService(fixture.db, new AssetReferenceService(fixture.db));
    const vpRefs = charAssets.listStateReferences(projectId, char.defaultStateId, 'VOICEPRINT').references;
    const wavRefs = charAssets.listStateReferences(projectId, char.defaultStateId, 'VOICE_SAMPLE').references;
    expect(vpRefs).toHaveLength(1);
    expect(vpRefs[0]!.assetId).toBe(first.voiceprintAssetId);
    expect(wavRefs).toHaveLength(1);
    expect(wavRefs[0]!.assetId).toBe(first.audioAssetId);

    const updatedState = charService.getState(projectId, char.defaultStateId);
    const meta = JSON.parse(updatedState.metadata ?? '{}') as {
      relatedAssetCards?: Array<{ id: string; role: string; referenceId: string | null }>;
    };
    const vpCard = meta.relatedAssetCards?.find((c) => c.role === 'VOICEPRINT');
    const wavCard = meta.relatedAssetCards?.find((c) => c.role === 'VOICE_SAMPLE');
    expect(vpCard?.referenceId).toBe(first.voiceprintReferenceId);
    expect(wavCard?.referenceId).toBe(first.audioReferenceId);

    const workEntries = new WorkEntryService(fixture.db);
    const soundList = workEntries.list({ projectId, workId: work.storyId, libraryKey: 'SOUND' });
    expect(soundList.total).toBe(1);
    expect(soundList.entries[0]!.fields['characterId']).toBe(char.id);
    expect(soundList.entries[0]!.fields['voiceprintAssetId']).toBe(first.voiceprintAssetId);
    expect(soundList.entries[0]!.fields['audioAssetId']).toBe(first.audioAssetId);
    expect(soundList.entries[0]!.fields['voiceGender']).toBe('male');
    expect(soundList.entries[0]!.fields['speakerLabel']).toBe(first.speakerLabel);

    const entryRefs = new AssetReferenceService(fixture.db).list(
      projectId,
      undefined,
      'WORK_ENTRY',
      soundList.entries[0]!.id,
    ).references;
    expect(entryRefs.some((r) => r.assetId === first.voiceprintAssetId && r.role === 'COVER')).toBe(true);
    expect(entryRefs.some((r) => r.assetId === first.audioAssetId && r.role === 'REFERENCE')).toBe(true);

    // Second invocation (regeneration with custom sample line) updates idempotently without duplicating SOUND entry.
    const second = await service.generateVoiceprint(
      {
        projectId,
        characterId: char.id,
        stateId: char.defaultStateId,
        sampleText: '再贴门板都给你们糊成棺材板了！',
      },
      new AbortController().signal,
    );
    expect(second.saved).toBe(true);
    expect(second.soundWorkEntryId).toBe(first.soundWorkEntryId);
    expect(
      workEntries.list({ projectId, workId: work.storyId, libraryKey: 'SOUND' }).total,
    ).toBe(1);

    // Uploaded human audio sample reuses existing audioAssetId and regenerates spectrogram PNG cleanly.
    const uploadedProfile = deriveVoiceAcousticProfile({
      name: '周建国',
      gender: '男',
      customPrompt: '这是一段用户自己上传的试音参考音频。',
    });
    const customWav = (await synthesizeVoiceSampleWav(uploadedProfile, { allowSystemTts: false })).wavBytes;
    const importer = new AssetImportService(fixture.db, { projectRoot: fixture.root });
    const staged = await importer.stageBytes(customWav, 'human-sample.wav', {
      sizeBytes: customWav.length,
      sha256: createHash('sha256').update(customWav).digest('hex'),
    });
    const importedAudio = await importer.importStaged(projectId, staged, {
      name: '真人配音样本.wav',
      duplicateDecision: 'KEEP_BOTH',
    });
    await importer.discardStaged(staged);
    if (importedAudio.status !== 'IMPORTED') {
      throw new Error(`Expected IMPORTED, got ${importedAudio.status}`);
    }

    const third = await service.generateVoiceprint(
      {
        projectId,
        characterId: char.id,
        stateId: char.defaultStateId,
        audioAssetId: importedAudio.assetId,
      },
      new AbortController().signal,
    );
    expect(third.saved).toBe(true);
    expect(third.audioAssetId).toBe(importedAudio.assetId);
    expect(third.audioSource).toBe('uploaded-audio');
    expect(third.speakerLabel).toContain('用户上传真人音频');
    expect(
      charAssets.listStateReferences(projectId, char.defaultStateId, 'VOICE_SAMPLE').references[0]
        ?.assetId,
    ).toBe(importedAudio.assetId);
    expect(sendMock).toHaveBeenCalled();
  });
});
