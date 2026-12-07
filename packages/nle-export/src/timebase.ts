import type { NleFrameRate } from './types';

export interface FcpRational {
  readonly num: number;
  readonly den: number;
}

const FRAME_DURATION_MAP: Readonly<Record<NleFrameRate, FcpRational>> = {
  24: { num: 100, den: 2400 },
  23.976: { num: 1001, den: 24000 },
  25: { num: 100, den: 2500 },
  30: { num: 100, den: 3000 },
};

export function exactFpsRate(fps: NleFrameRate): number {
  return fps === 23.976 ? 24000 / 1001 : fps;
}

export function otioRate(fps: NleFrameRate): number {
  return fps === 23.976 ? 24000 / 1001 : fps;
}

export function frameDurationRational(fps: NleFrameRate): FcpRational {
  return FRAME_DURATION_MAP[fps];
}

export function frameDurationFcpString(fps: NleFrameRate): string {
  const fd = frameDurationRational(fps);
  return `${fd.num}/${fd.den}s`;
}

export function msToFrameCount(ms: number, fps: NleFrameRate): number {
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.max(0, Math.round((ms / 1000) * exactFpsRate(fps)));
}

/**
 * Formats integer frame counts as exact multiples of FCPXML `frameDuration`
 * (e.g. at 24fps, 72 frames = `7200/2400s`), eliminating sub-frame drift warnings in Resolve.
 */
export function framesToFcpRational(frames: number, fps: NleFrameRate): string {
  const safeFrames = Math.max(0, Math.round(frames));
  if (safeFrames === 0) return '0s';
  const fd = frameDurationRational(fps);
  return `${safeFrames * fd.num}/${fd.den}s`;
}

export function msToFcpRational(ms: number, fps: NleFrameRate): string {
  return framesToFcpRational(msToFrameCount(ms, fps), fps);
}

export interface OtioRationalTime {
  readonly OTIO_SCHEMA: 'RationalTime.1';
  readonly value: number;
  readonly rate: number;
}

export function framesToOtioRationalTime(frames: number, fps: NleFrameRate): OtioRationalTime {
  return {
    OTIO_SCHEMA: 'RationalTime.1',
    value: Math.max(0, Math.round(frames)),
    rate: otioRate(fps),
  };
}

export function msToOtioRationalTime(ms: number, fps: NleFrameRate): OtioRationalTime {
  return framesToOtioRationalTime(msToFrameCount(ms, fps), fps);
}

export function formatTimecode(frames: number, fps: NleFrameRate): string {
  const safeFrames = Math.max(0, Math.round(frames));
  const nominalFps = fps === 23.976 ? 24 : fps;
  const ff = safeFrames % nominalFps;
  const totalSeconds = Math.floor(safeFrames / nominalFps);
  const ss = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const mm = totalMinutes % 60;
  const hh = Math.floor(totalMinutes / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}:${pad(ff)}`;
}
