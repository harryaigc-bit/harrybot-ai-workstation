import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { AssetRepository } from '@hairuibo/asset-core';
import {
  AssemblyCutRepository,
  type ReplaceAssemblyClipInput,
} from '@hairuibo/database';
import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import { PortfolioProductionService, PortfolioStructureSync } from '@hairuibo/portfolio-production';
import { ScriptService } from '@hairuibo/screenplay-engine';
import { resolveKokoroSpeaker, synthesizeWithKokoro } from '../agent/voiceprint-tts-manager';

export interface ScriptDialogueLine {
  readonly lineIndex: number;
  readonly speakerName: string;
  readonly text: string;
  readonly blockId: string;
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

export interface AudioFirstDeps {
  readonly ttsRoot?: string | null;
  readonly synthesize?: (params: {
    readonly ttsRoot: string;
    readonly text: string;
    readonly sid: number;
    readonly speechRate: 'slow' | 'medium' | 'fast';
  }) => Promise<Buffer>;
}

/** Parses PCM WAV buffer byte rate + data chunk size to compute exact millisecond duration. */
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
  const sceneBlocks = blocks
    .filter((b) => b.sceneId === sceneId)
    .slice()
    .sort((a, b) => a.index - b.index);

  const lines: ScriptDialogueLine[] = [];
  let currentSpeaker = '旁白';

  for (const block of sceneBlocks) {
    if (block.type === 'CHARACTER') {
      const cleaned = block.text.replace(/[（(].*?[)）]/g, '').trim();
      if (cleaned) currentSpeaker = cleaned;
    } else if (block.type === 'DIALOGUE') {
      const text = block.text.trim();
      if (text) {
        lines.push({
          lineIndex: lines.length,
          speakerName: currentSpeaker,
          text,
          blockId: block.id,
        });
      }
    }
  }
  return lines;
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
    : cutRepo.listCutsByWork(request.projectId, request.workId).find(
        (c) => c.divisionId === request.divisionId,
      ) ??
      cutRepo.createCut({
        projectId: request.projectId,
        workId: request.workId,
        divisionId: request.divisionId,
        name: '声音先行粗剪轨',
      });

  if (!cut) {
    throw new HairuiboError(DB_ERROR_CODES.RECORD_NOT_FOUND, `找不到目标粗剪序列：${request.cutId}`);
  }

  // Load project characters to pick matching gender/speaker metadata when available
  const charRows = db
    .prepare(
      `SELECT c.name, ds.metadata
       FROM t_character c
       LEFT JOIN t_character_state ds ON ds.id = c.default_state_id
       WHERE c.project_id = ? AND c.archive_status = 'ACTIVE'`,
    )
    .all(request.projectId) as Array<{ name: string; metadata: string | null }>;
  const charByName = new Map<string, { gender: 'male' | 'female'; explicitSpeaker?: string | null }>();
  for (const row of charRows) {
    let gender: 'male' | 'female' = 'female';
    let explicitSpeaker: string | null = null;
    if (row.metadata) {
      try {
        const meta = JSON.parse(row.metadata) as Record<string, unknown>;
        if (meta['gender'] === 'male' || meta['gender'] === '男') gender = 'male';
        if (typeof meta['voiceprintSpeakerId'] === 'string') {
          explicitSpeaker = meta['voiceprintSpeakerId'];
        }
      } catch {
        /* ignore invalid char metadata */
      }
    }
    charByName.set(row.name.trim(), { gender, explicitSpeaker });
  }

  const synthFn = deps.synthesize ?? synthesizeWithKokoro;
  const ttsRoot = deps.ttsRoot ?? '';
  const pauseMs = Math.max(0, Math.round(request.pauseMs ?? 350));
  const speechRate = request.speechRate ?? 'medium';

  const audioDir = join(projectRoot, 'assets', 'audio', 'audio-first');
  mkdirSync(audioDir, { recursive: true });
  const assetRepo = new AssetRepository(db);

  const existingState = cutRepo.getCutWithClips(request.projectId, cut.id)!;
  const preservedClips: ReplaceAssemblyClipInput[] = existingState.clips
    .filter((c) => c.trackId !== 'A1')
    .map((c) => ({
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
    }));

  const newA1Clips: ReplaceAssemblyClipInput[] = [];
  const lineSummaries: SynthesizedLineClipSummary[] = [];
  let cursorMs = 0;

  for (const line of lines) {
    const charMeta = charByName.get(line.speakerName);
    const speaker = resolveKokoroSpeaker({
      gender: charMeta?.gender ?? 'female',
      seed: stableHashSeed(line.speakerName),
      ...(charMeta?.explicitSpeaker ? { explicitSpeakerId: charMeta.explicitSpeaker } : {}),
    });

    const wavBuf = await synthFn({
      ttsRoot,
      text: line.text,
      sid: speaker.sid,
      speechRate,
    });

    const durationMs = parseWavDurationMs(wavBuf);
    const sha = createHash('sha256').update(wavBuf).digest('hex');
    const fileName = `a1_${cut.id.slice(0, 8)}_${String(line.lineIndex + 1).padStart(3, '0')}_${sha.slice(0, 8)}.wav`;
    const storageRel = `assets/audio/audio-first/${fileName}`;
    writeFileSync(join(projectRoot, storageRel), wavBuf);

    const asset = assetRepo.create({
      projectId: request.projectId,
      type: 'AUDIO',
      name: `${line.speakerName}_L${line.lineIndex + 1}.wav`,
      mimeType: 'audio/wav',
      storagePath: storageRel,
      sizeBytes: wavBuf.length,
      hashSha256: sha,
      durationMs,
      metadata: JSON.stringify({ role: 'DIALOGUE_TRACK', speaker: line.speakerName, blockId: line.blockId }),
    });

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
      metadata: { role: 'DIALOGUE_TRACK', speaker: line.speakerName, blockId: line.blockId },
    });

    lineSummaries.push({
      lineIndex: line.lineIndex,
      speakerName: line.speakerName,
      assetId: asset.id,
      durationMs,
      timelineStartMs: cursorMs,
    });

    cursorMs += durationMs + pauseMs;
  }

  cutRepo.replaceClips(request.projectId, cut.id, [...preservedClips, ...newA1Clips]);

  // Analyze segment / beat durations against spoken dialogue span
  const totalDialogueDurationMs = Math.max(0, cursorMs - pauseMs);
  const structure = new PortfolioStructureSync(db).view(request.projectId);
  const sceneSegments = (structure?.state.segments ?? [])
    .filter((s) => s.actOrEpisodeId === request.divisionId && s.state === 'ACTIVE')
    .slice()
    .sort((a, b) => a.order - b.order);

  const shortfallBeats: BeatDurationShortfall[] = [];
  let updatedSegmentCount = 0;

  if (sceneSegments.length > 0 && lineSummaries.length > 0) {
    // Distribute lines sequentially across active scene segments proportional to order
    const perSegCount = Math.ceil(lineSummaries.length / sceneSegments.length);
    const portfolioSvc = new PortfolioProductionService(db);
    let rev = structure!.revision;

    for (let i = 0; i < sceneSegments.length; i++) {
      const seg = sceneSegments[i]!;
      const segLines = lineSummaries.slice(i * perSegCount, (i + 1) * perSegCount);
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
