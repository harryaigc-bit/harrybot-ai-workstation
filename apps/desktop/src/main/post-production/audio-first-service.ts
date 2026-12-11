import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import type Database from 'better-sqlite3';
import { AssetRepository } from '@hairuibo/asset-core';
import {
  AssemblyCutRepository,
  type AssemblyClipRow,
  type AssemblyCutRow,
  type ReplaceAssemblyClipInput,
} from '@hairuibo/database';
import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import { PortfolioProductionService, PortfolioStructureSync } from '@hairuibo/portfolio-production';
import { ScriptService } from '@hairuibo/screenplay-engine';
import { resolveKokoroSpeaker } from '../agent/voiceprint-tts-manager';
import { probeMediaFile } from './media-probe';
import { VoiceProviderRegistry } from '../voice-engine/registry';
import {
  readCharacterVoiceIdentity,
  type CharacterVoiceIdentity,
  type CharacterVoiceProvider,
  type VoiceEngineCredentials,
} from '../voice-engine/types';
export interface ScriptDialogueLine {
  readonly lineIndex: number;
  readonly speakerName: string;
  readonly text: string;
  readonly blockId: string;
  readonly emotionInstruction?: string | null;
  readonly characterId?: string | null;
}
export interface AudioFirstSynthesizeRequest {
  readonly projectId: string;
  readonly workId: string;
  readonly divisionId: string;
  readonly cutId?: string;
  readonly pauseMs?: number;
  readonly speechRate?: 'slow' | 'medium' | 'fast';
  readonly syncBeatDurations?: boolean;
}
export interface SynthesizedLineClipSummary {
  readonly lineIndex: number;
  readonly speakerName: string;
  readonly assetId: string;
  readonly durationMs: number;
  readonly timelineStartMs: number;
  readonly emotionInstruction?: string | null;
  readonly provider?: string;
  readonly speakerLabel?: string;
}
export interface BeatDurationShortfall {
  readonly segmentId: string;
  readonly order: number;
  readonly currentSeconds: number;
  readonly neededSeconds: number;
}
export interface AudioFirstSynthesizeResult {
  readonly cutId: string;
  readonly lineCount: number;
  readonly totalDialogueDurationMs: number;
  readonly clips: readonly SynthesizedLineClipSummary[];
  readonly updatedSegmentCount: number;
  readonly shortfallBeats: readonly BeatDurationShortfall[];
}
export interface SceneDialogueLineStatus {
  readonly lineIndex: number;
  readonly blockId: string;
  readonly speakerName: string;
  readonly text: string;
  readonly emotionInstruction: string | null;
  readonly characterId: string | null;
  readonly hasLockedVoice: boolean;
  readonly voiceProvider: CharacterVoiceProvider | null;
  readonly speakerLabel: string | null;
  readonly clipId: string | null;
  readonly assetId: string | null;
  readonly durationMs: number | null;
  readonly timelineStartMs: number | null;
}
export interface SceneDialogueInspectionResult {
  readonly sceneId: string;
  readonly cutId: string | null;
  readonly lineCount: number;
  readonly totalDurationMs: number;
  readonly recommendedShotCount: number;
  readonly lines: readonly SceneDialogueLineStatus[];
}
export interface ResynthesizeDialogueLineRequest {
  readonly projectId: string;
  readonly workId: string;
  readonly divisionId: string;
  readonly cutId: string;
  readonly clipId: string;
  readonly text?: string;
  readonly emotionInstruction?: string | null;
  readonly speedRatio?: number;
  readonly pitchShiftSemitones?: number;
  readonly pauseMs?: number;
}
export interface ResynthesizeDialogueLineResult {
  readonly cutId: string;
  readonly clipId: string;
  readonly assetId: string;
  readonly durationMs: number;
  readonly totalDialogueDurationMs: number;
  readonly provider: string;
  readonly speakerLabel: string;
}
export interface ReplaceDialogueLineAssetRequest {
  readonly projectId: string;
  readonly workId: string;
  readonly divisionId: string;
  readonly cutId: string;
  readonly clipId: string;
  readonly audioAssetId: string;
  readonly pauseMs?: number;
}
export interface ReplaceDialogueLineAssetResult {
  readonly cutId: string;
  readonly clipId: string;
  readonly assetId: string;
  readonly durationMs: number;
  readonly totalDialogueDurationMs: number;
}
export interface AudioFirstDeps {
  readonly ttsRoot?: string | null;
  readonly voiceCredentials?: VoiceEngineCredentials;
  readonly synthesize?: (params: {
    readonly ttsRoot: string;
    readonly text: string;
    readonly sid: number;
    readonly speechRate: 'slow' | 'medium' | 'fast';
  }) => Promise<Buffer>;
}
const DEFAULT_VOICE_CREDENTIALS: VoiceEngineCredentials = {
  preferredProvider: 'auto',
  volcengine: {
    enabled: false,
    appId: '',
    accessToken: null,
    cluster: 'volcano_tts',
    resourceId: 'volc.service_type.10029',
    endpoint: 'https://openspeech.bytedance.com/api/v1/tts',
  },
  openSource: {
    enabled: false,
    engine: 'cosyvoice2',
    baseUrl: '',
    apiMode: 'cosyvoice',
  },
  comfyEndpointUrl: null,
};
export function parseWavDurationMs(wavBuffer: Uint8Array): number {
  const buf = Buffer.from(wavBuffer.buffer, wavBuffer.byteOffset, wavBuffer.byteLength);
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('合成结果不是有效的 RIFF/WAVE 音频文件');
  }
  let pos = 12;
  let byteRate = 0;
  let dataSize = 0;
  while (pos + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', pos, pos + 4);
    const chunkSize = buf.readUInt32LE(pos + 4);
    if (chunkId === 'fmt ' && pos + 24 <= buf.length) {
      byteRate = buf.readUInt32LE(pos + 16);
    } else if (chunkId === 'data') {
      dataSize = chunkSize;
      break;
    }
    pos += 8 + chunkSize + (chunkSize % 2);
  }
  if (byteRate <= 0 || dataSize <= 0) {
    throw new Error('WAV 文件缺少有效 fmt/data 块');
  }
  return Math.max(100, Math.round((dataSize / byteRate) * 1000));
}
function stableHashSeed(name: string): number {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function parseGenderValue(raw: unknown): 'male' | 'female' | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^male$|男/i.test(trimmed)) return 'male';
  if (/^female$|女/i.test(trimmed)) return 'female';
  return null;
}
interface CharacterVoiceProfileEntry {
  readonly characterId: string;
  readonly name: string;
  readonly gender: 'male' | 'female';
  readonly explicitSpeaker: string | null;
  readonly designPrompt: string | null;
  readonly speechPaceRatio: number;
  readonly voiceIdentity: CharacterVoiceIdentity | null;
  readonly seedAudioPath: string | null;
}
function resolveStorageAbsPath(projectRoot: string, storagePath: string): string {
  return isAbsolute(storagePath) ? resolve(storagePath) : resolve(projectRoot, storagePath);
}
function findPreferredAudioFirstCut(
  cutRepo: AssemblyCutRepository,
  projectId: string,
  workId: string,
  divisionId: string,
): AssemblyCutRow | null {
  const candidates = cutRepo
    .listCutsByWork(projectId, workId)
    .filter((c) => c.divisionId === divisionId);
  if (candidates.length === 0) return null;
  for (const cut of candidates) {
    const full = cutRepo.getCutWithClips(projectId, cut.id);
    if (full?.clips.some((cl) => cl.trackId === 'A1')) return cut;
  }
  const namedAudioFirst = candidates.find((c) => c.name === '声音先行粗剪轨');
  if (namedAudioFirst) return namedAudioFirst;
  return candidates.find((c) => c.name !== '场景一键合成') ?? null;
}
function loadProjectCharacterVoiceMap(
  db: Database.Database,
  projectId: string,
  projectRoot?: string,
  workId?: string,
): Map<string, CharacterVoiceProfileEntry> {
  const result = new Map<string, CharacterVoiceProfileEntry>();
  let collectionId: string | null = null;
  let castIds: Set<string> | null = null;
  if (workId) {
    const workRow = db
      .prepare('SELECT collection_id AS collectionId FROM t_work_link WHERE project_id = ? AND story_id = ?')
      .get(projectId, workId) as { collectionId: string | null } | undefined;
    collectionId = workRow?.collectionId ?? null;
    if (!collectionId) {
      const castRows = db
        .prepare('SELECT character_id AS characterId FROM t_cast_member WHERE project_id = ? AND story_id = ?')
        .all(projectId, workId) as Array<{ characterId: string }>;
      if (castRows.length > 0) {
        castIds = new Set(castRows.map((r) => r.characterId));
      }
    }
  }
  const allChars = (
    collectionId
      ? db
          .prepare(
            `SELECT id, name, aliases, default_state_id AS defaultStateId
             FROM t_character
             WHERE project_id = ? AND collection_id = ? AND archive_status = 'ACTIVE'`,
          )
          .all(projectId, collectionId)
      : db
          .prepare(
            `SELECT id, name, aliases, default_state_id AS defaultStateId
             FROM t_character
             WHERE project_id = ? AND archive_status = 'ACTIVE'`,
          )
          .all(projectId)
  ) as Array<{
    id: string;
    name: string;
    aliases: string | null;
    defaultStateId: string | null;
  }>;
  const chars =
    castIds && castIds.size > 0
      ? (() => {
          const matched = allChars.filter((c) => castIds!.has(c.id));
          return matched.length > 0 ? matched : allChars;
        })()
      : allChars;
  if (chars.length === 0) return result;
  const states = db
    .prepare(
      `SELECT id, character_id AS characterId, aliases_override AS aliasesOverride, profile_fields AS profileFields, metadata
       FROM t_character_state
       WHERE project_id = ?`,
    )
    .all(projectId) as Array<{
      id: string;
      characterId: string;
      aliasesOverride: string | null;
      profileFields: string | null;
      metadata: string | null;
    }>;
  const statesByChar = new Map<string, typeof states>();
  for (const st of states) {
    const arr = statesByChar.get(st.characterId) ?? [];
    arr.push(st);
    statesByChar.set(st.characterId, arr);
  }
  const voiceSampleByStateId = new Map<string, string>();
  const assetPathById = new Map<string, string>();
  try {
    const refRows = db
      .prepare(
        `SELECT r.target_id AS stateId, r.asset_id AS assetId, COALESCE(av.storage_path, a.storage_path) AS storagePath
         FROM t_asset_reference r
         JOIN t_asset a ON a.id = r.asset_id AND a.deleted_at IS NULL
         LEFT JOIN t_asset_version av ON av.id = a.current_version_id
         WHERE r.project_id = ? AND r.target_type = 'CHARACTER_STATE' AND r.role = 'VOICE_SAMPLE'
         ORDER BY r.created_at DESC`,
      )
      .all(projectId) as Array<{ stateId: string; assetId: string; storagePath: string | null }>;
    for (const row of refRows) {
      if (row.storagePath && !voiceSampleByStateId.has(row.stateId)) {
        voiceSampleByStateId.set(row.stateId, row.storagePath);
      }
      if (row.storagePath) {
        assetPathById.set(row.assetId, row.storagePath);
      }
    }
  } catch {
    /* optional asset ref lookup */
  }
  for (const char of chars) {
    const charStates = statesByChar.get(char.id) ?? [];
    const orderedStates = [
      ...charStates.filter((s) => s.id === char.defaultStateId),
      ...charStates.filter((s) => s.id !== char.defaultStateId),
    ];
    let gender: 'male' | 'female' = 'female';
    let genderLocked = false;
    let explicitSpeaker: string | null = null;
    let designPrompt: string | null = null;
    let speechPaceRatio = 1.0;
    let voiceIdentity: CharacterVoiceIdentity | null = null;
    let seedStoragePath: string | null = null;
    for (const st of orderedStates) {
      let pf: Record<string, unknown> = {};
      if (st.profileFields) {
        try {
          const parsed = JSON.parse(st.profileFields) as unknown;
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            pf = parsed as Record<string, unknown>;
          }
        } catch {
          pf = {};
        }
      }
      let meta: Record<string, unknown> = {};
      if (st.metadata) {
        try {
          const parsed = JSON.parse(st.metadata) as unknown;
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            meta = parsed as Record<string, unknown>;
          }
        } catch {
          meta = {};
        }
      }
      if (!genderLocked) {
        const pfGender = parseGenderValue(pf['gender']);
        const metaGender = parseGenderValue(meta['gender']);
        if (pfGender) {
          gender = pfGender;
          genderLocked = true;
        } else if (metaGender) {
          gender = metaGender;
          genderLocked = true;
        }
      }
      if (!designPrompt && typeof pf['voiceTimbre'] === 'string' && pf['voiceTimbre'].trim()) {
        designPrompt = pf['voiceTimbre'].trim();
      }
      if (typeof pf['speechPace'] === 'string') {
        const pace = pf['speechPace'].trim();
        if (/慢|缓|低沉/.test(pace)) speechPaceRatio = 0.92;
        else if (/快|急|爽利/.test(pace)) speechPaceRatio = 1.1;
      }
      if (!explicitSpeaker && typeof meta['voiceprintSpeakerId'] === 'string' && meta['voiceprintSpeakerId'].trim()) {
        explicitSpeaker = meta['voiceprintSpeakerId'].trim();
      }
      const idObj = readCharacterVoiceIdentity(st.metadata);
      if (idObj && !voiceIdentity) {
        voiceIdentity = idObj;
        if (idObj.voiceGender && !genderLocked) {
          gender = idObj.voiceGender;
          genderLocked = true;
        }
        if (idObj.designPrompt) designPrompt = idObj.designPrompt;
        if (idObj.speedRatio) speechPaceRatio = idObj.speedRatio;
        let resolvedRel = assetPathById.get(idObj.seedAudioAssetId);
        if (!resolvedRel && idObj.seedAudioAssetId) {
          const aRow = db
            .prepare(
              `SELECT COALESCE(av.storage_path, a.storage_path) AS storagePath
               FROM t_asset a
               LEFT JOIN t_asset_version av ON av.id = a.current_version_id
               WHERE a.id = ? AND a.project_id = ? AND a.deleted_at IS NULL`,
            )
            .get(idObj.seedAudioAssetId, projectId) as { storagePath: string | null } | undefined;
          resolvedRel = aRow?.storagePath ?? undefined;
        }
        if (resolvedRel) seedStoragePath = resolvedRel;
      }
      if (!seedStoragePath && voiceSampleByStateId.has(st.id)) {
        seedStoragePath = voiceSampleByStateId.get(st.id)!;
      }
    }
    const absSeed =
      seedStoragePath && projectRoot
        ? resolveStorageAbsPath(projectRoot, seedStoragePath)
        : null;
    const entry: CharacterVoiceProfileEntry = {
      characterId: char.id,
      name: char.name.trim(),
      gender,
      explicitSpeaker,
      designPrompt,
      speechPaceRatio,
      voiceIdentity,
      seedAudioPath: absSeed && existsSync(absSeed) ? absSeed : null,
    };
    const keys = new Set<string>();
    keys.add(char.name.trim());
    const bareName = char.name.replace(/[（(].*?[)）]/g, '').trim();
    if (bareName) keys.add(bareName);
    const defaultState = charStates.find((s) => s.id === char.defaultStateId);
    for (const aliasSrc of [char.aliases, defaultState?.aliasesOverride]) {
      if (!aliasSrc) continue;
      for (const alias of aliasSrc.split(/[,，、;/|\s]+/)) {
        const cleaned = alias.trim();
        if (cleaned) keys.add(cleaned);
      }
    }
    for (const key of keys) {
      if (!result.has(key)) result.set(key, entry);
    }
  }
  return result;
}
export function extractSceneDialogueLines(
  db: Database.Database,
  projectId: string,
  workId: string,
  sceneId: string,
): ScriptDialogueLine[] {
  const scripts = new ScriptService(db);
  const docs = scripts.listDocumentsByStory(projectId, workId).filter((d) => d.status === 'ACTIVE');
  const mainDoc = docs.find((d) => d.documentType === 'MAIN') ?? docs[0];
  if (!mainDoc) return [];
  const { blocks } = scripts.getDocumentWithBlocks(mainDoc.id, projectId);
  const sorted = blocks.slice().sort((a, b) => a.index - b.index);
  const headingIdx = sorted.findIndex(
    (b) => b.type === 'SCENE_HEADING' && b.sceneId === sceneId,
  );
  let sceneBlocks: typeof sorted;
  if (headingIdx >= 0) {
    let endIdx = sorted.length;
    for (let i = headingIdx + 1; i < sorted.length; i += 1) {
      if (sorted[i]!.type === 'SCENE_HEADING') {
        endIdx = i;
        break;
      }
    }
    sceneBlocks = sorted.slice(headingIdx, endIdx);
  } else {
    sceneBlocks = sorted.filter((b) => b.sceneId === sceneId);
  }
  const lines: ScriptDialogueLine[] = [];
  let currentSpeaker = '旁白';
  let pendingEmotion: string | null = null;
  for (const block of sceneBlocks) {
    if (block.type === 'CHARACTER') {
      const parenMatch = block.text.match(/[（(]([^()（）]+)[)）]/);
      const inlineCue = parenMatch?.[1]?.trim() ?? null;
      const cleaned = block.text.replace(/[（(].*?[)）]/g, '').trim();
      if (cleaned) currentSpeaker = cleaned;
      pendingEmotion =
        inlineCue && !/^(V\.O\.|O\.S\.|旁白|画外音)$/i.test(inlineCue) ? inlineCue : null;
    } else if (block.type === 'PARENTHETICAL') {
      const cue = block.text.replace(/^[（(]|[)）]$/g, '').trim();
      if (cue) pendingEmotion = cue;
    } else if (block.type === 'DIALOGUE') {
      const text = block.text.trim();
      if (text) {
        lines.push({
          lineIndex: lines.length,
          speakerName: currentSpeaker,
          text,
          blockId: block.id,
          emotionInstruction: pendingEmotion,
        });
      }
      pendingEmotion = null;
    } else if (block.type === 'ACTION' || block.type === 'SCENE_HEADING') {
      pendingEmotion = null;
    }
  }
  return lines;
}
function toPreservedClipInput(c: AssemblyClipRow): ReplaceAssemblyClipInput {
  return {
    id: c.id,
    trackId: c.trackId,
    clipOrder: c.clipOrder,
    sourceTakeId: c.sourceTakeId,
    assetId: c.assetId,
    assetVersionId: c.assetVersionId,
    divisionId: c.divisionId,
    segmentId: c.segmentId,
    shotId: c.shotId,
    label: c.label,
    timelineStartMs: c.timelineStartMs,
    sourceInMs: c.sourceInMs,
    sourceOutMs: c.sourceOutMs,
    audioInMs: c.audioInMs,
    audioOutMs: c.audioOutMs,
    audioUnlinked: c.audioUnlinked,
    muted: c.muted,
    volumeDb: c.volumeDb,
    fadeInMs: c.fadeInMs,
    fadeOutMs: c.fadeOutMs,
    transitionIn: c.transitionIn,
    transitionMs: c.transitionMs,
    hasAudio: c.hasAudio,
    metadata: c.metadata,
  };
}
function speedMultiplierFromRate(rate: 'slow' | 'medium' | 'fast', base = 1): number {
  const rateFactor = rate === 'slow' ? 0.9 : rate === 'fast' ? 1.12 : 1.0;
  return Math.max(0.75, Math.min(1.35, base * rateFactor));
}
export function inspectSceneDialogue(
  db: Database.Database,
  projectId: string,
  workId: string,
  sceneId: string,
  projectRoot?: string,
): SceneDialogueInspectionResult {
  const lines = extractSceneDialogueLines(db, projectId, workId, sceneId);
  const charMap = loadProjectCharacterVoiceMap(db, projectId, projectRoot, workId);
  const cutRepo = new AssemblyCutRepository(db);
  const cut = findPreferredAudioFirstCut(cutRepo, projectId, workId, sceneId);
  const existingClips = cut
    ? (cutRepo.getCutWithClips(projectId, cut.id)?.clips ?? []).filter((c) => c.trackId === 'A1')
    : [];
  const byBlockId = new Map<string, AssemblyClipRow>();
  const byOrder = new Map<number, AssemblyClipRow>();
  for (const c of existingClips) {
    const blockId = typeof c.metadata?.['blockId'] === 'string' ? c.metadata['blockId'] : null;
    if (blockId) byBlockId.set(blockId, c);
    byOrder.set(c.clipOrder, c);
  }
  let totalDurationMs = 0;
  const statuses: SceneDialogueLineStatus[] = lines.map((line) => {
    const charMeta = charMap.get(line.speakerName);
    const clip = byBlockId.get(line.blockId) ?? byOrder.get(line.lineIndex) ?? null;
    const durationMs = clip ? Math.max(100, clip.sourceOutMs - clip.sourceInMs) : null;
    if (durationMs !== null) totalDurationMs += durationMs;
    const clipMetaProvider =
      typeof clip?.metadata?.['provider'] === 'string'
        ? (clip.metadata['provider'] as CharacterVoiceProvider)
        : null;
    return {
      lineIndex: line.lineIndex,
      blockId: line.blockId,
      speakerName: line.speakerName,
      text: line.text,
      emotionInstruction: line.emotionInstruction ?? null,
      characterId: charMeta?.characterId ?? null,
      hasLockedVoice: Boolean(charMeta?.voiceIdentity || charMeta?.seedAudioPath),
      voiceProvider: charMeta?.voiceIdentity?.provider ?? clipMetaProvider ?? null,
      speakerLabel:
        charMeta?.voiceIdentity?.speakerLabel ??
        charMeta?.explicitSpeaker ??
        (charMeta?.gender === 'male' ? '男声档案' : charMeta ? '女声档案' : null),
      clipId: clip?.id ?? null,
      assetId: clip?.assetId ?? null,
      durationMs,
      timelineStartMs: clip?.timelineStartMs ?? null,
    };
  });
  const approxSeconds =
    totalDurationMs > 0
      ? totalDurationMs / 1000
      : Math.max(6, lines.reduce((sum, l) => sum + Math.max(2.5, l.text.length / 4.2), 0));
  const recommendedShotCount = Math.max(1, Math.min(24, Math.ceil(approxSeconds / 7.5)));
  return {
    sceneId,
    cutId: cut?.id ?? null,
    lineCount: lines.length,
    totalDurationMs,
    recommendedShotCount,
    lines: statuses,
  };
}
export async function generateAudioFirstDialogueTrack(
  db: Database.Database,
  projectRoot: string,
  request: AudioFirstSynthesizeRequest,
  deps: AudioFirstDeps = {},
): Promise<AudioFirstSynthesizeResult> {
  const lines = extractSceneDialogueLines(
    db,
    request.projectId,
    request.workId,
    request.divisionId,
  );
  if (lines.length === 0) {
    throw new HairuiboError(
      DB_ERROR_CODES.RECORD_NOT_FOUND,
      '当前场次剧本中未检测到可配音的 DIALOGUE 对白块',
    );
  }
  const cutRepo = new AssemblyCutRepository(db);
  const cut = request.cutId
    ? cutRepo.findCutById(request.projectId, request.cutId)
    : findPreferredAudioFirstCut(cutRepo, request.projectId, request.workId, request.divisionId) ??
      cutRepo.createCut({
        projectId: request.projectId,
        workId: request.workId,
        divisionId: request.divisionId,
        name: '声音先行粗剪轨',
      });
  if (!cut) {
    throw new HairuiboError(DB_ERROR_CODES.RECORD_NOT_FOUND, `找不到目标粗剪序列：${request.cutId}`);
  }
  const charByName = loadProjectCharacterVoiceMap(db, request.projectId, projectRoot, request.workId);
  const registry = deps.synthesize
    ? null
    : new VoiceProviderRegistry(deps.voiceCredentials ?? DEFAULT_VOICE_CREDENTIALS, {
        ...(deps.ttsRoot !== undefined ? { ttsRoot: deps.ttsRoot } : {}),
      });
  const ttsRoot = deps.ttsRoot ?? '';
  const pauseMs = Math.max(0, Math.round(request.pauseMs ?? 350));
  const speechRate = request.speechRate ?? 'medium';
  const audioDir = join(projectRoot, 'assets', 'audio', 'audio-first');
  mkdirSync(audioDir, { recursive: true });
  const assetRepo = new AssetRepository(db);
  const existingState = cutRepo.getCutWithClips(request.projectId, cut.id)!;
  const preservedClips: ReplaceAssemblyClipInput[] = existingState.clips
    .filter((c) => c.trackId !== 'A1')
    .map(toPreservedClipInput);
  const newA1Clips: ReplaceAssemblyClipInput[] = [];
  const lineSummaries: SynthesizedLineClipSummary[] = [];
  let cursorMs = 0;
  const createdAssetIds: string[] = [];
  const createdFiles: string[] = [];
  try {
  for (const line of lines) {
    const charMeta = charByName.get(line.speakerName);
    const gender = charMeta?.gender ?? 'female';
    const explicitSpeaker = charMeta?.explicitSpeaker ?? undefined;
    const speaker = resolveKokoroSpeaker({
      gender,
      seed: stableHashSeed(line.speakerName),
      ...(explicitSpeaker ? { explicitSpeakerId: explicitSpeaker } : {}),
    });
    let wavBuf: Buffer;
    let usedProvider = 'kokoro_local';
    let usedSpeakerLabel = speaker.label;
    if (deps.synthesize) {
      wavBuf = await deps.synthesize({
        ttsRoot,
        text: line.text,
        sid: speaker.sid,
        speechRate,
      });
    } else {
      const vid = charMeta?.voiceIdentity;
      const synthRes = await registry!.synthesizeDialogueLine({
        text: line.text,
        speakerName: line.speakerName,
        gender,
        emotionInstruction: line.emotionInstruction ?? vid?.defaultEmotion ?? null,
        speedRatio: speedMultiplierFromRate(speechRate, vid?.speedRatio ?? charMeta?.speechPaceRatio ?? 1),
        pitchShiftSemitones: vid?.pitchShiftSemitones ?? 0,
        ...(vid?.designPrompt || charMeta?.designPrompt
          ? { designPrompt: vid?.designPrompt || charMeta?.designPrompt || '' }
          : {}),
        ...(charMeta?.seedAudioPath ? { seedAudioPath: charMeta.seedAudioPath } : {}),
        ...(vid?.sampleLine ? { seedSampleText: vid.sampleLine } : {}),
        ...(vid?.externalVoiceId ? { externalVoiceId: vid.externalVoiceId } : {}),
        ...(explicitSpeaker ? { speakerId: explicitSpeaker } : {}),
        ...(vid?.provider ? { preferredProvider: vid.provider } : {}),
        seed: stableHashSeed(line.speakerName),
      });
      wavBuf = synthRes.wavBytes;
      usedProvider = synthRes.provider;
      usedSpeakerLabel = synthRes.speakerLabel;
    }
    const durationMs = parseWavDurationMs(wavBuf);
    const sha = createHash('sha256').update(wavBuf).digest('hex');
    const fileName = `a1_${cut.id.slice(0, 8)}_${String(line.lineIndex + 1).padStart(3, '0')}_${sha.slice(0, 8)}_${randomUUID()}.wav`;
    const storageRel = `assets/audio/audio-first/${fileName}`;
    const filePath = join(projectRoot, storageRel);
    createdFiles.push(filePath);
    writeFileSync(filePath, wavBuf, { flag: 'wx' });
    const asset = assetRepo.create({
      projectId: request.projectId,
      type: 'AUDIO',
      name: `${line.speakerName}_L${line.lineIndex + 1}.wav`,
      mimeType: 'audio/wav',
      storagePath: storageRel,
      sizeBytes: wavBuf.length,
      hashSha256: sha,
      durationMs,
      metadata: JSON.stringify({
        role: 'DIALOGUE_TRACK',
        speaker: line.speakerName,
        text: line.text,
        emotionInstruction: line.emotionInstruction ?? null,
        characterId: charMeta?.characterId ?? null,
        blockId: line.blockId,
        provider: usedProvider,
      }),
    });
    createdAssetIds.push(asset.id);
    newA1Clips.push({
      trackId: 'A1',
      clipOrder: line.lineIndex,
      assetId: asset.id,
      divisionId: request.divisionId,
      label: `${line.speakerName}：${line.text.slice(0, 24)}`,
      timelineStartMs: cursorMs,
      sourceInMs: 0,
      sourceOutMs: durationMs,
      hasAudio: true,
      metadata: {
        role: 'DIALOGUE_TRACK',
        speaker: line.speakerName,
        text: line.text,
        emotionInstruction: line.emotionInstruction ?? null,
        characterId: charMeta?.characterId ?? null,
        blockId: line.blockId,
        provider: usedProvider,
        speakerLabel: usedSpeakerLabel,
      },
    });
    lineSummaries.push({
      lineIndex: line.lineIndex,
      speakerName: line.speakerName,
      assetId: asset.id,
      durationMs,
      timelineStartMs: cursorMs,
      emotionInstruction: line.emotionInstruction ?? null,
      provider: usedProvider,
      speakerLabel: usedSpeakerLabel,
    });
    cursorMs += durationMs + pauseMs;
  }
  cutRepo.replaceClips(request.projectId, cut.id, [...preservedClips, ...newA1Clips]);
  } catch (error) {
    // No transaction spans a network await; roll back only this batch's writes.
    try {
      db.transaction(() => {
        const remove = db.prepare('DELETE FROM t_asset WHERE id = ? AND project_id = ?');
        for (const id of createdAssetIds) remove.run(id, request.projectId);
      })();
    } finally {
      for (const path of createdFiles) rmSync(path, { force: true });
    }
    throw error;
  }
  const totalDialogueDurationMs = Math.max(0, cursorMs - pauseMs);
  const structure = new PortfolioStructureSync(db).view(request.projectId);
  const sceneSegments = (structure?.state.segments ?? [])
    .filter((s) => s.actOrEpisodeId === request.divisionId && s.state === 'ACTIVE')
    .slice()
    .sort((a, b) => a.order - b.order);
  const shortfallBeats: BeatDurationShortfall[] = [];
  let updatedSegmentCount = 0;
  if (sceneSegments.length > 0 && lineSummaries.length > 0) {
    const segBuckets: SynthesizedLineClipSummary[][] = sceneSegments.map(() => []);
    const totalSegSec = sceneSegments.reduce((s, seg) => s + Math.max(1, seg.durationSeconds), 0);
    const segEndFracs: number[] = [];
    let accSegSec = 0;
    for (const seg of sceneSegments) {
      accSegSec += Math.max(1, seg.durationSeconds);
      segEndFracs.push(accSegSec / totalSegSec);
    }
    const lineCharWeights = lines.map((l) => Math.max(1, Array.from(l.text.trim()).length));
    const totalChars = lineCharWeights.reduce((s, w) => s + w, 0);
    let accChars = 0;
    for (let j = 0; j < lineSummaries.length; j++) {
      const w = lineCharWeights[j] ?? 1;
      const midFrac = (accChars + w / 2) / totalChars;
      accChars += w;
      let bucketIdx = segEndFracs.findIndex((endFrac) => midFrac <= endFrac);
      if (bucketIdx < 0 || bucketIdx >= sceneSegments.length) {
        bucketIdx = sceneSegments.length - 1;
      }
      segBuckets[bucketIdx]!.push(lineSummaries[j]!);
    }
    const portfolioSvc = new PortfolioProductionService(db);
    let rev = structure!.revision;
    for (let i = 0; i < sceneSegments.length; i++) {
      const seg = sceneSegments[i]!;
      const segLines = segBuckets[i]!;
      if (segLines.length === 0) continue;
      const segNeededMs = segLines.reduce((sum, l) => sum + l.durationMs + pauseMs, -pauseMs);
      const neededSeconds = Math.ceil(Math.max(5, Math.min(30, segNeededMs / 1000)));
      if (neededSeconds > seg.durationSeconds) {
        shortfallBeats.push({
          segmentId: seg.id,
          order: seg.order,
          currentSeconds: seg.durationSeconds,
          neededSeconds,
        });
        if (request.syncBeatDurations) {
          const next = portfolioSvc.resizeSegment(
            request.projectId,
            rev,
            seg.id,
            neededSeconds,
          );
          rev = next.revision;
          updatedSegmentCount += 1;
        }
      }
    }
  }
  return {
    cutId: cut.id,
    lineCount: lines.length,
    totalDialogueDurationMs,
    clips: lineSummaries,
    updatedSegmentCount,
    shortfallBeats,
  };
}
function reflowA1ClipsAndSave(
  cutRepo: AssemblyCutRepository,
  projectId: string,
  cutId: string,
  allClips: readonly AssemblyClipRow[],
  updatedClipId: string,
  patch: {
    readonly assetId: string;
    readonly durationMs: number;
    readonly label?: string;
    readonly metadata?: Record<string, unknown>;
  },
  pauseMs: number,
): number {
  const nonA1 = allClips.filter((c) => c.trackId !== 'A1').map(toPreservedClipInput);
  const a1Sorted = allClips
    .filter((c) => c.trackId === 'A1')
    .slice()
    .sort((a, b) => a.clipOrder - b.clipOrder);
  let cursorMs = 0;
  const nextA1: ReplaceAssemblyClipInput[] = [];
  for (let i = 0; i < a1Sorted.length; i += 1) {
    const c = a1Sorted[i]!;
    const isTarget = c.id === updatedClipId;
    const dur = isTarget ? patch.durationMs : Math.max(100, c.sourceOutMs - c.sourceInMs);
    nextA1.push({
      ...toPreservedClipInput(c),
      clipOrder: i,
      ...(isTarget ? { assetId: patch.assetId, assetVersionId: null } : {}),
      ...(isTarget && patch.label ? { label: patch.label } : {}),
      ...(isTarget && patch.metadata ? { metadata: patch.metadata } : {}),
      timelineStartMs: cursorMs,
      sourceInMs: 0,
      sourceOutMs: dur,
      hasAudio: true,
    });
    cursorMs += dur + pauseMs;
  }
  cutRepo.replaceClips(projectId, cutId, [...nonA1, ...nextA1]);
  return Math.max(0, cursorMs - pauseMs);
}
export async function resynthesizeSingleDialogueLine(
  db: Database.Database,
  projectRoot: string,
  request: ResynthesizeDialogueLineRequest,
  deps: AudioFirstDeps = {},
): Promise<ResynthesizeDialogueLineResult> {
  const cutRepo = new AssemblyCutRepository(db);
  const full = cutRepo.getCutWithClips(request.projectId, request.cutId);
  if (!full) {
    throw new HairuiboError(DB_ERROR_CODES.RECORD_NOT_FOUND, `找不到目标粗剪序列：${request.cutId}`);
  }
  const target = full.clips.find((c) => c.id === request.clipId && c.trackId === 'A1');
  if (!target) {
    throw new HairuiboError(DB_ERROR_CODES.RECORD_NOT_FOUND, `找不到目标台词片段：${request.clipId}`);
  }
  const metaSpeaker = typeof target.metadata?.['speaker'] === 'string' ? target.metadata['speaker'] : '旁白';
  const metaBlockId = typeof target.metadata?.['blockId'] === 'string' ? target.metadata['blockId'] : null;
  const fallbackText =
    request.text?.trim() ||
    (typeof target.metadata?.['text'] === 'string' ? target.metadata['text'].trim() : '') ||
    target.label.replace(/^[^：:]+[：:]/, '').trim() ||
    '请继续。';
  const emotionInstruction =
    request.emotionInstruction !== undefined
      ? request.emotionInstruction
      : typeof target.metadata?.['emotionInstruction'] === 'string'
        ? target.metadata['emotionInstruction']
        : null;
  const charMap = loadProjectCharacterVoiceMap(db, request.projectId, projectRoot, request.workId);
  const charMeta = charMap.get(metaSpeaker);
  const gender = charMeta?.gender ?? 'female';
  const explicitSpeaker = charMeta?.explicitSpeaker ?? undefined;
  const speaker = resolveKokoroSpeaker({
    gender,
    seed: stableHashSeed(metaSpeaker),
    ...(explicitSpeaker ? { explicitSpeakerId: explicitSpeaker } : {}),
  });
  let wavBuf: Buffer;
  let usedProvider = 'kokoro_local';
  let usedSpeakerLabel = speaker.label;
  if (deps.synthesize) {
    wavBuf = await deps.synthesize({
      ttsRoot: deps.ttsRoot ?? '',
      text: fallbackText,
      sid: speaker.sid,
      speechRate: 'medium',
    });
  } else {
    const registry = new VoiceProviderRegistry(deps.voiceCredentials ?? DEFAULT_VOICE_CREDENTIALS, {
      ...(deps.ttsRoot !== undefined ? { ttsRoot: deps.ttsRoot } : {}),
    });
    const vid = charMeta?.voiceIdentity;
    const synthRes = await registry.synthesizeDialogueLine({
      text: fallbackText,
      speakerName: metaSpeaker,
      gender,
      emotionInstruction: emotionInstruction ?? vid?.defaultEmotion ?? null,
      speedRatio: request.speedRatio ?? vid?.speedRatio ?? charMeta?.speechPaceRatio ?? 1.0,
      pitchShiftSemitones: request.pitchShiftSemitones ?? vid?.pitchShiftSemitones ?? 0,
      ...(vid?.designPrompt || charMeta?.designPrompt
        ? { designPrompt: vid?.designPrompt || charMeta?.designPrompt || '' }
        : {}),
      ...(charMeta?.seedAudioPath ? { seedAudioPath: charMeta.seedAudioPath } : {}),
      ...(vid?.sampleLine ? { seedSampleText: vid.sampleLine } : {}),
      ...(vid?.externalVoiceId ? { externalVoiceId: vid.externalVoiceId } : {}),
      ...(explicitSpeaker ? { speakerId: explicitSpeaker } : {}),
      ...(vid?.provider ? { preferredProvider: vid.provider } : {}),
      seed: stableHashSeed(metaSpeaker),
    });
    wavBuf = synthRes.wavBytes;
    usedProvider = synthRes.provider;
    usedSpeakerLabel = synthRes.speakerLabel;
  }
  const durationMs = parseWavDurationMs(wavBuf);
  const sha = createHash('sha256').update(wavBuf).digest('hex');
  const audioDir = join(projectRoot, 'assets', 'audio', 'audio-first');
  mkdirSync(audioDir, { recursive: true });
  const fileName = `a1_${request.cutId.slice(0, 8)}_${Date.now()}_${sha.slice(0, 8)}_${randomUUID().slice(0, 8)}.wav`;
  const storageRel = `assets/audio/audio-first/${fileName}`;
  const absPath = join(projectRoot, storageRel);
  writeFileSync(absPath, wavBuf, { flag: 'wx' });
  const assetRepo = new AssetRepository(db);
  const pauseMs = Math.max(0, Math.round(request.pauseMs ?? 350));
  let assetId = '';
  let totalDialogueDurationMs = 0;
  try {
    db.transaction(() => {
      const asset = assetRepo.create({
        projectId: request.projectId,
        type: 'AUDIO',
        name: `${metaSpeaker}_重配_${sha.slice(0, 6)}.wav`,
        mimeType: 'audio/wav',
        storagePath: storageRel,
        sizeBytes: wavBuf.length,
        hashSha256: sha,
        durationMs,
        metadata: JSON.stringify({
          role: 'DIALOGUE_TRACK',
          speaker: metaSpeaker,
          text: fallbackText,
          emotionInstruction,
          characterId: charMeta?.characterId ?? null,
          blockId: metaBlockId,
          provider: usedProvider,
        }),
      });
      assetId = asset.id;
      totalDialogueDurationMs = reflowA1ClipsAndSave(
        cutRepo,
        request.projectId,
        request.cutId,
        full.clips,
        target.id,
        {
          assetId: asset.id,
          durationMs,
          label: `${metaSpeaker}：${fallbackText.slice(0, 24)}`,
          metadata: {
            ...(target.metadata ?? {}),
            role: 'DIALOGUE_TRACK',
            speaker: metaSpeaker,
            text: fallbackText,
            emotionInstruction,
            characterId: charMeta?.characterId ?? null,
            blockId: metaBlockId,
            provider: usedProvider,
            speakerLabel: usedSpeakerLabel,
          },
        },
        pauseMs,
      );
    })();
  } catch (err) {
    rmSync(absPath, { force: true });
    throw err;
  }
  return {
    cutId: request.cutId,
    clipId: target.id,
    assetId,
    durationMs,
    totalDialogueDurationMs,
    provider: usedProvider,
    speakerLabel: usedSpeakerLabel,
  };
}
export async function replaceDialogueLineAsset(
  db: Database.Database,
  projectRoot: string,
  request: ReplaceDialogueLineAssetRequest,
): Promise<ReplaceDialogueLineAssetResult> {
  const cutRepo = new AssemblyCutRepository(db);
  const full = cutRepo.getCutWithClips(request.projectId, request.cutId);
  if (!full) {
    throw new HairuiboError(DB_ERROR_CODES.RECORD_NOT_FOUND, `找不到目标粗剪序列：${request.cutId}`);
  }
  const target = full.clips.find((c) => c.id === request.clipId && c.trackId === 'A1');
  if (!target) {
    throw new HairuiboError(DB_ERROR_CODES.RECORD_NOT_FOUND, `找不到目标台词片段：${request.clipId}`);
  }
  const assetRow = db
    .prepare(
      `SELECT a.id, a.name, a.duration_ms AS durationMs, COALESCE(av.storage_path, a.storage_path) AS storagePath
       FROM t_asset a
       LEFT JOIN t_asset_version av ON av.id = a.current_version_id
       WHERE a.id = ? AND a.project_id = ? AND a.deleted_at IS NULL`,
    )
    .get(request.audioAssetId, request.projectId) as
    | { id: string; name: string; durationMs: number | null; storagePath: string }
    | undefined;
  if (!assetRow) {
    throw new HairuiboError(DB_ERROR_CODES.RECORD_NOT_FOUND, `找不到替换音频资产：${request.audioAssetId}`);
  }
  let durationMs = assetRow.durationMs ?? 0;
  if (durationMs <= 0 && assetRow.storagePath) {
    const absPath = resolveStorageAbsPath(projectRoot, assetRow.storagePath);
    if (existsSync(absPath)) {
      try {
        const probed = await probeMediaFile(absPath);
        if (typeof probed.durationMs === 'number' && probed.durationMs > 0) {
          durationMs = Math.round(probed.durationMs);
        }
      } catch {
        /* Fall back to RIFF/WAVE header parser if probe fails */
      }
      if (durationMs <= 0) {
        try {
          durationMs = parseWavDurationMs(readFileSync(absPath));
        } catch {
          durationMs = 0;
        }
      }
    }
  }
  if (durationMs <= 0) {
    throw new HairuiboError(
      DB_ERROR_CODES.INVALID_QUERY_PARAMS,
      `无法读取替换音频「${assetRow.name}」的真实时长，请检查音频文件完整性或安装本地 FFmpeg/ffprobe 组件`,
    );
  }
  const pauseMs = Math.max(0, Math.round(request.pauseMs ?? 350));
  const totalDialogueDurationMs = reflowA1ClipsAndSave(
    cutRepo,
    request.projectId,
    request.cutId,
    full.clips,
    target.id,
    {
      assetId: assetRow.id,
      durationMs,
      metadata: {
        ...(target.metadata ?? {}),
        provider: 'uploaded_seed',
        replacedAssetName: assetRow.name,
      },
    },
    pauseMs,
  );
  return {
    cutId: request.cutId,
    clipId: target.id,
    assetId: assetRow.id,
    durationMs,
    totalDialogueDurationMs,
  };
}
