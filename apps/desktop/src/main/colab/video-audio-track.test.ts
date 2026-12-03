import { describe, expect, it } from 'vitest';
import { videoHasAudio } from './video-audio-track';

describe('reference video audio tracks', () => {
  function atom(type: string, payload: Buffer): Buffer {
    const header = Buffer.alloc(8);
    header.writeUInt32BE(payload.length + 8);
    header.write(type, 4);
    return Buffer.concat([header, payload]);
  }
  it('matches the media handler in MP4 and MOV while skipping unrelated media bytes', () => {
    for (const mime of ['video/mp4', 'video/quicktime']) {
      for (const track of ['vide', 'soun']) {
        const handler = atom('hdlr', Buffer.concat([Buffer.alloc(8), Buffer.from(track)]));
        const movie = atom('moov', atom('trak', atom('mdia', handler)));
        expect(videoHasAudio(Buffer.concat([atom('mdat', Buffer.from('soun')), movie]), mime)).toBe(track === 'soun');
        expect(videoHasAudio(movie.subarray(0, -1), mime)).toBe(false);
      }
    }
  });
  it('reads the WebM TrackType even when the Segment has unknown size', () => {
    const video = Buffer.from('18538067ff1654ae6b85ae83838101', 'hex');
    expect(videoHasAudio(video, 'video/webm')).toBe(false);
    video[video.length - 1] = 2;
    expect(videoHasAudio(video, 'video/webm')).toBe(true);
  });
});
