import { execFile } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { open, stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { promisify } from 'node:util';
import { getConfiguredUserDataPath } from '../storage-location';
import { resolveMediaBinary } from './binary-probe';
import { managedFfprobeBinaryPath } from './ffmpeg-runtime';
const execFileAsync = promisify(execFile);
export interface ProbedMediaInfo {
  readonly durationMs: number | null;
  readonly fps: number | null;
  readonly width: number | null;
  readonly height: number | null;
  readonly hasAudio: boolean;
  readonly audioChannels: number | null;
  readonly audioSampleRate: number | null;
  readonly probeSource: 'ffprobe' | 'mp4-header' | 'webm-header' | 'unknown';
}
export interface ProbeMediaOptions {
  readonly ffprobePath?: string | null;
  readonly userDataPath?: string | null;
  readonly runFfprobe?: (
    binPath: string,
    filePath: string,
  ) => Promise<{ readonly stdout: string }>;
}
const UNKNOWN_MEDIA_INFO: ProbedMediaInfo = {
  durationMs: null,
  fps: null,
  width: null,
  height: null,
  hasAudio: false,
  audioChannels: null,
  audioSampleRate: null,
  probeSource: 'unknown',
};
function parseFpsFraction(raw: unknown): number | null {
  if (typeof raw !== 'string') return null;
  const parts = raw.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0 && num > 0) {
      return Number((num / den).toFixed(3));
    }
    return null;
  }
  const single = Number(raw);
  return Number.isFinite(single) && single > 0 ? Number(single.toFixed(3)) : null;
}
export function parseFfprobeJsonOutput(rawJson: string): ProbedMediaInfo | null {
  try {
    const parsed = JSON.parse(rawJson) as {
      format?: { duration?: unknown };
      streams?: Array<{
        codec_type?: unknown;
        width?: unknown;
        height?: unknown;
        avg_frame_rate?: unknown;
        r_frame_rate?: unknown;
        duration?: unknown;
        channels?: unknown;
        sample_rate?: unknown;
      }>;
    };
    const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
    const video = streams.find((s) => s.codec_type === 'video');
    const audio = streams.find((s) => s.codec_type === 'audio');
    const rawDur =
      typeof parsed.format?.duration === 'string' || typeof parsed.format?.duration === 'number'
        ? Number(parsed.format.duration)
        : typeof video?.duration === 'string' || typeof video?.duration === 'number'
          ? Number(video.duration)
          : NaN;
    const durationMs =
      Number.isFinite(rawDur) && rawDur > 0 ? Math.round(rawDur * 1000) : null;
    const width =
      typeof video?.width === 'number' && video.width > 0 ? Math.round(video.width) : null;
    const height =
      typeof video?.height === 'number' && video.height > 0 ? Math.round(video.height) : null;
    const fps = parseFpsFraction(video?.avg_frame_rate) ?? parseFpsFraction(video?.r_frame_rate);
    const audioChannels =
      typeof audio?.channels === 'number' && audio.channels > 0 ? Math.round(audio.channels) : null;
    const rawSampleRate =
      typeof audio?.sample_rate === 'string' || typeof audio?.sample_rate === 'number'
        ? Number(audio.sample_rate)
        : NaN;
    const audioSampleRate =
      Number.isFinite(rawSampleRate) && rawSampleRate > 0 ? Math.round(rawSampleRate) : null;
    return {
      durationMs,
      fps,
      width,
      height,
      hasAudio: Boolean(audio),
      audioChannels,
      audioSampleRate,
      probeSource: 'ffprobe',
    };
  } catch {
    return null;
  }
}
export function parseMp4ContainerMetadata(data: Uint8Array): ProbedMediaInfo {
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const state: {
    durationMs: number | null;
    fps: number | null;
    width: number | null;
    height: number | null;
    hasAudio: boolean;
    audioChannels: number | null;
    audioSampleRate: number | null;
  } = {
    durationMs: null,
    fps: null,
    width: null,
    height: null,
    hasAudio: false,
    audioChannels: null,
    audioSampleRate: null,
  };
  let budget = 50_000;
  const readBoxes = (
    start: number,
    end: number,
    onBox: (type: string, bodyStart: number, bodyEnd: number) => void,
  ): void => {
    let pos = start;
    while (pos + 8 <= end && --budget > 0) {
      let size = bytes.readUInt32BE(pos);
      const type = bytes.toString('latin1', pos + 4, pos + 8);
      let header = 8;
      if (size === 1) {
        if (pos + 16 > end) break;
        size = Number(bytes.readBigUInt64BE(pos + 8));
        header = 16;
      } else if (size === 0) {
        size = end - pos;
      }
      if (!Number.isSafeInteger(size) || size < header || pos + size > end) break;
      onBox(type, pos + header, pos + size);
      pos += size;
    }
  };
  const inspectTrak = (start: number, end: number): void => {
    const trak: {
      trackKind: 'vide' | 'soun' | null;
      trakW: number | null;
      trakH: number | null;
      mdTimescale: number | null;
      mdDuration: number | null;
      sttsTotalSamples: number;
      sttsTotalDelta: number;
      sttsFirstDelta: number | null;
      stsdChannels: number | null;
      stsdSampleRate: number | null;
    } = {
      trackKind: null,
      trakW: null,
      trakH: null,
      mdTimescale: null,
      mdDuration: null,
      sttsTotalSamples: 0,
      sttsTotalDelta: 0,
      sttsFirstDelta: null,
      stsdChannels: null,
      stsdSampleRate: null,
    };
    const inspectMinf = (minfStart: number, minfEnd: number): void => {
      readBoxes(minfStart, minfEnd, (type, bStart, bEnd) => {
        if (type === 'stbl') {
          readBoxes(bStart, bEnd, (stType, sbStart, sbEnd) => {
            if (stType === 'stts' && sbStart + 8 <= sbEnd) {
              const entryCount = Math.min(100_000, bytes.readUInt32BE(sbStart + 4));
              let pos = sbStart + 8;
              for (let i = 0; i < entryCount && pos + 8 <= sbEnd; i += 1, pos += 8) {
                const count = bytes.readUInt32BE(pos);
                const delta = bytes.readUInt32BE(pos + 4);
                if (count > 0 && delta > 0) {
                  trak.sttsTotalSamples += count;
                  trak.sttsTotalDelta += count * delta;
                  if (trak.sttsFirstDelta === null) trak.sttsFirstDelta = delta;
                }
              }
            } else if (stType === 'stsd' && sbStart + 16 <= sbEnd) {
              const entryCount = bytes.readUInt32BE(sbStart + 4);
              const entryPos = sbStart + 8;
              if (entryCount >= 1 && entryPos + 8 <= sbEnd) {
                const entrySize = bytes.readUInt32BE(entryPos);
                const entryEnd = Math.min(sbEnd, entryPos + entrySize);
                const ebStart = entryPos + 8;
                if (entrySize >= 16 && ebStart + 28 <= entryEnd) {
                  const qtVer = bytes.readUInt16BE(ebStart + 8);
                  if (qtVer === 2 && ebStart + 44 <= entryEnd) {
                    const rate = Math.round(bytes.readDoubleBE(ebStart + 32));
                    const ch = bytes.readUInt32BE(ebStart + 40);
                    if (ch >= 1 && ch <= 64) trak.stsdChannels = ch;
                    if (rate > 0) trak.stsdSampleRate = rate;
                  } else {
                    const ch = bytes.readUInt16BE(ebStart + 16);
                    const rate = bytes.readUInt32BE(ebStart + 24) >>> 16;
                    if (ch >= 1 && ch <= 64) trak.stsdChannels = ch;
                    if (rate > 0) trak.stsdSampleRate = rate;
                  }
                }
              }
            }
          });
        }
      });
    };
    readBoxes(start, end, (type, bStart, bEnd) => {
      if (type === 'tkhd' && bStart + 84 <= bEnd) {
        const version = bytes[bStart]!;
        const dimOffset = version === 1 ? bStart + 88 : bStart + 76;
        if (dimOffset + 8 <= bEnd) {
          const w = bytes.readUInt32BE(dimOffset) >>> 16;
          const h = bytes.readUInt32BE(dimOffset + 4) >>> 16;
          if (w > 0 && h > 0) {
            trak.trakW = w;
            trak.trakH = h;
          }
        }
      } else if (type === 'mdia') {
        readBoxes(bStart, bEnd, (mType, mbStart, mbEnd) => {
          if (mType === 'mdhd' && mbStart + 24 <= mbEnd) {
            const version = bytes[mbStart]!;
            if (version === 0 && mbStart + 20 <= mbEnd) {
              const scale = bytes.readUInt32BE(mbStart + 12);
              const dur = bytes.readUInt32BE(mbStart + 16);
              if (scale > 0) trak.mdTimescale = scale;
              if (dur > 0) trak.mdDuration = dur;
            } else if (version === 1 && mbStart + 32 <= mbEnd) {
              const scale = bytes.readUInt32BE(mbStart + 20);
              const dur = Number(bytes.readBigUInt64BE(mbStart + 24));
              if (scale > 0) trak.mdTimescale = scale;
              if (dur > 0) trak.mdDuration = dur;
            }
          } else if (mType === 'hdlr' && mbStart + 12 <= mbEnd) {
            const hType = bytes.toString('latin1', mbStart + 8, mbStart + 12);
            if (hType === 'vide') trak.trackKind = 'vide';
            else if (hType === 'soun') trak.trackKind = 'soun';
          } else if (mType === 'minf') {
            inspectMinf(mbStart, mbEnd);
          }
        });
      }
    });
    if (trak.trackKind === 'vide') {
      if (state.width === null && trak.trakW !== null && trak.trakH !== null) {
        state.width = trak.trakW;
        state.height = trak.trakH;
      }
      if (state.durationMs === null && trak.mdTimescale && trak.mdDuration) {
        state.durationMs = Math.round((trak.mdDuration / trak.mdTimescale) * 1000);
      }
      if (state.fps === null && trak.mdTimescale && trak.mdTimescale > 0) {
        const effectiveDuration =
          trak.mdDuration && trak.mdDuration > 0 ? trak.mdDuration : trak.sttsTotalDelta;
        if (trak.sttsTotalSamples > 0 && effectiveDuration > 0) {
          state.fps = Number(
            ((trak.sttsTotalSamples * trak.mdTimescale) / effectiveDuration).toFixed(3),
          );
        } else if (trak.sttsFirstDelta && trak.sttsFirstDelta > 0) {
          state.fps = Number((trak.mdTimescale / trak.sttsFirstDelta).toFixed(3));
        }
      }
    } else if (trak.trackKind === 'soun') {
      state.hasAudio = true;
      if (state.audioSampleRate === null) {
        state.audioSampleRate = trak.mdTimescale ?? trak.stsdSampleRate ?? null;
      }
      if (state.audioChannels === null) {
        state.audioChannels = trak.stsdChannels ?? 2;
      }
    }
  };
  readBoxes(0, bytes.length, (type, bStart, bEnd) => {
    if (type === 'moov') {
      readBoxes(bStart, bEnd, (mType, mbStart, mbEnd) => {
        if (mType === 'mvhd' && mbStart + 24 <= mbEnd) {
          const version = bytes[mbStart]!;
          if (version === 0 && mbStart + 20 <= mbEnd) {
            const timescale = bytes.readUInt32BE(mbStart + 12);
            const dur = bytes.readUInt32BE(mbStart + 16);
            if (timescale > 0 && dur > 0) {
              state.durationMs = Math.round((dur / timescale) * 1000);
            }
          } else if (version === 1 && mbStart + 32 <= mbEnd) {
            const timescale = bytes.readUInt32BE(mbStart + 20);
            const dur = Number(bytes.readBigUInt64BE(mbStart + 24));
            if (timescale > 0 && dur > 0) {
              state.durationMs = Math.round((dur / timescale) * 1000);
            }
          }
        } else if (mType === 'trak') {
          inspectTrak(mbStart, mbEnd);
        }
      });
    }
  });
  if (state.durationMs === null && state.width === null && !state.hasAudio) {
    return UNKNOWN_MEDIA_INFO;
  }
  return {
    durationMs: state.durationMs,
    fps: state.fps,
    width: state.width,
    height: state.height,
    hasAudio: state.hasAudio,
    audioChannels: state.audioChannels,
    audioSampleRate: state.audioSampleRate,
    probeSource: 'mp4-header',
  };
}
export function parseWebmContainerMetadata(data: Uint8Array): ProbedMediaInfo {
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const state: {
    hasAudio: boolean;
    width: number | null;
    height: number | null;
    timecodeScaleNs: number;
    durationUnits: number | null;
    audioChannels: number | null;
    audioSampleRate: number | null;
  } = {
    hasAudio: false,
    width: null,
    height: null,
    timecodeScaleNs: 1_000_000,
    durationUnits: null,
    audioChannels: null,
    audioSampleRate: null,
  };
  let budget = 50_000;
  const walk = (start: number, end: number): void => {
    let pos = start;
    while (pos < end && --budget > 0) {
      const firstId = bytes[pos]!;
      if (firstId === 0) break;
      const idLen = Math.clz32(firstId) - 23;
      if (idLen < 1 || idLen > 4 || pos + idLen >= end) break;
      const id = bytes.readUIntBE(pos, idLen);
      pos += idLen;
      const firstSize = bytes[pos]!;
      const sizeLen = Math.clz32(firstSize) - 23;
      if (sizeLen < 1 || sizeLen > 8 || pos + sizeLen > end) break;
      const mask = 0xff >> sizeLen;
      let size = firstSize & mask;
      let unknown = size === mask;
      for (let i = 1; i < sizeLen; i++) {
        size = size * 256 + bytes[pos + i]!;
        unknown = unknown && bytes[pos + i] === 0xff;
      }
      pos += sizeLen;
      const rawSize = unknown ? -1 : size;
      const isMaster =
        id === 0x18538067 ||
        id === 0x1549a966 ||
        id === 0x1654ae6b ||
        id === 0xae ||
        id === 0xe0 ||
        id === 0xe1;
      if (isMaster) {
        if (!unknown && (!Number.isSafeInteger(rawSize) || rawSize < 0)) break;
        const childEnd = rawSize < 0 ? end : Math.min(end, pos + rawSize);
        walk(pos, childEnd);
        pos = childEnd;
        continue;
      }
      if (rawSize < 0 || !Number.isSafeInteger(rawSize) || pos + rawSize > end) break;
      if (id === 0x2ad7b1 && rawSize >= 1 && rawSize <= 8) {
        state.timecodeScaleNs = Number(bytes.readUIntBE(pos, rawSize));
      } else if (id === 0x4489 && (rawSize === 4 || rawSize === 8)) {
        state.durationUnits = rawSize === 4 ? bytes.readFloatBE(pos) : bytes.readDoubleBE(pos);
      } else if (id === 0x83 && rawSize >= 1 && rawSize <= 4) {
        const trackType = bytes.readUIntBE(pos, rawSize);
        if (trackType === 2) state.hasAudio = true;
      } else if (id === 0xb0 && rawSize >= 1 && rawSize <= 4) {
        state.width = bytes.readUIntBE(pos, rawSize);
      } else if (id === 0xba && rawSize >= 1 && rawSize <= 4) {
        state.height = bytes.readUIntBE(pos, rawSize);
      } else if (id === 0x9f && rawSize >= 1 && rawSize <= 4) {
        state.audioChannels = bytes.readUIntBE(pos, rawSize);
      } else if (id === 0xb5 && (rawSize === 4 || rawSize === 8)) {
        state.audioSampleRate = Math.round(
          rawSize === 4 ? bytes.readFloatBE(pos) : bytes.readDoubleBE(pos),
        );
      }
      pos += rawSize;
    }
  };
  walk(0, bytes.length);
  const durationMs =
    state.durationUnits !== null && Number.isFinite(state.durationUnits) && state.durationUnits > 0
      ? Math.round((state.durationUnits * state.timecodeScaleNs) / 1_000_000)
      : null;
  if (durationMs === null && state.width === null && !state.hasAudio) {
    return UNKNOWN_MEDIA_INFO;
  }
  return {
    durationMs,
    fps: null,
    width: state.width,
    height: state.height,
    hasAudio: state.hasAudio,
    audioChannels: state.audioChannels,
    audioSampleRate: state.audioSampleRate,
    probeSource: 'webm-header',
  };
}
async function readBoundedHeaderBytes(absPath: string): Promise<Uint8Array | null> {
  try {
    const fileStat = await stat(absPath);
    if (!fileStat.isFile() || fileStat.size === 0) return null;
    const handle = await open(absPath, 'r');
    try {
      const cap = 4 * 1024 * 1024;
      const toRead = Math.min(fileStat.size, cap);
      if (fileStat.size <= cap) {
        const buf = Buffer.alloc(toRead);
        await handle.read(buf, 0, toRead, 0);
        return buf;
      }
      if (!['.webm', '.mkv'].includes(extname(absPath).toLowerCase())) {
        // Follow actual top-level offsets instead of concatenating disjoint head/tail bytes.
        // Skip mdat without reading it; bound both metadata allocation and box traversal.
        const header = Buffer.alloc(16);
        let pos = 0;
        const deadline = Date.now() + 2000;
        for (let count = 0; count < 50_000 && pos + 8 <= fileStat.size && Date.now() < deadline; count += 1) {
          const { bytesRead } = await handle.read(header, 0, 16, pos);
          if (bytesRead < 8) break;
          let size = header.readUInt32BE(0);
          let headerSize = 8;
          if (size === 1) {
            if (bytesRead < 16) break;
            size = Number(header.readBigUInt64BE(8));
            headerSize = 16;
          } else if (size === 0) size = fileStat.size - pos;
          if (!Number.isSafeInteger(size) || size < headerSize || pos + size > fileStat.size) break;
          if (header.toString('latin1', 4, 8) === 'moov') {
            if (size > cap) return null;
            const metadata = Buffer.alloc(size);
            const read = await handle.read(metadata, 0, size, pos);
            return read.bytesRead === size ? metadata : null;
          }
          pos += size;
        }
        // Unrecognized containers still get a contiguous bounded header slice.
      }
      const buf = Buffer.alloc(toRead);
      const { bytesRead } = await handle.read(buf, 0, toRead, 0);
      return bytesRead > 0 ? buf.subarray(0, bytesRead) : null;
    } finally {
      await handle.close();
    }
  } catch {
    return null;
  }
}
export async function probeMediaFile(
  absPath: string,
  options: ProbeMediaOptions = {},
): Promise<ProbedMediaInfo> {
  const ffprobeBin = (() => {
    if (options.ffprobePath !== undefined) return options.ffprobePath;
    const direct = resolveMediaBinary('ffprobe');
    if (direct.source === 'custom' || direct.source === 'env') return direct.path;
    const userData = options.userDataPath ?? getConfiguredUserDataPath();
    if (userData) {
      const managedProbe = managedFfprobeBinaryPath(userData);
      try {
        if (existsSync(managedProbe) && statSync(managedProbe).isFile()) return managedProbe;
      } catch {
        /* ignore stat error */
      }
    }
    return direct.path;
  })();
  if (ffprobeBin) {
    try {
      const runner =
        options.runFfprobe ??
        ((bin: string, target: string) =>
          execFileAsync(
            bin,
            [
              '-v',
              'quiet',
              '-print_format',
              'json',
              '-show_format',
              '-show_streams',
              target,
            ],
            { timeout: 10_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
          ));
      const { stdout } = await runner(ffprobeBin, absPath);
      const parsed = parseFfprobeJsonOutput(stdout);
      if (parsed) return parsed;
    } catch {
      /* Fall back cleanly to pure container parser */
    }
  }
  const headerBytes = await readBoundedHeaderBytes(absPath);
  if (!headerBytes) return UNKNOWN_MEDIA_INFO;
  const ext = extname(absPath).toLowerCase();
  if (ext === '.webm' || ext === '.mkv') {
    return parseWebmContainerMetadata(headerBytes);
  }
  const mp4 = parseMp4ContainerMetadata(headerBytes);
  if (mp4.probeSource !== 'unknown') return mp4;
  return parseWebmContainerMetadata(headerBytes);
}
