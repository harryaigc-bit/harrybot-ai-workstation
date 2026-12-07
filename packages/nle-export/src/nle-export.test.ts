import { describe, expect, it } from 'vitest';
import {
  buildFcpxml,
  buildOtio,
  buildOtioObject,
  filePathToRfc3986Uri,
  frameDurationFcpString,
  framesToFcpRational,
  msToFrameCount,
  resolveAspectRatioDimensions,
  sanitizeExportSegmentName,
  type NleExportProject,
} from './index';

describe('@hairuibo/nle-export', () => {
  it('computes exact integer-frame FCPXML rational timebases', () => {
    expect(frameDurationFcpString(24)).toBe('100/2400s');
    expect(msToFrameCount(3000, 24)).toBe(72);
    expect(framesToFcpRational(72, 24)).toBe('7200/2400s');
    expect(framesToFcpRational(0, 24)).toBe('0s');

    expect(frameDurationFcpString(23.976)).toBe('1001/24000s');
    expect(framesToFcpRational(24, 23.976)).toBe('24024/24000s');

    expect(frameDurationFcpString(25)).toBe('100/2500s');
    expect(framesToFcpRational(50, 25)).toBe('5000/2500s');

    expect(frameDurationFcpString(30)).toBe('100/3000s');
    expect(framesToFcpRational(90, 30)).toBe('9000/3000s');
  });

  it('[FIX-7c] encodes Windows & POSIX Unicode/space paths to strict RFC 3986 file:// URIs', () => {
    expect(filePathToRfc3986Uri('C:\\Dir\\第1场 夜市\\Master.mp4')).toBe(
      'file:///C:/Dir/%E7%AC%AC1%E5%9C%BA%20%E5%A4%9C%E5%B8%82/Master.mp4',
    );
    expect(filePathToRfc3986Uri('/Users/director/第1场 夜市/Shot (A)!.mov')).toBe(
      'file:///Users/director/%E7%AC%AC1%E5%9C%BA%20%E5%A4%9C%E5%B8%82/Shot%20%28A%29%21.mov',
    );
    expect(filePathToRfc3986Uri('\\\\fileserver\\share\\第1场\\clip.mp4')).toBe(
      'file://fileserver/share/%E7%AC%AC1%E5%9C%BA/clip.mp4',
    );
    expect(() => filePathToRfc3986Uri('relative/clip.mp4')).toThrow();

    expect(sanitizeExportSegmentName('第1场: 夜市/雨夜?  ')).toBe('第1场_ 夜市_雨夜_');
    expect(sanitizeExportSegmentName('CON')).toBe('_CON');
    expect(sanitizeExportSegmentName('...')).toBe('untitled');
  });

  it('[FIX-5] maps film and short-drama aspect ratios accurately', () => {
    expect(resolveAspectRatioDimensions('21:9')).toEqual({
      aspectRatio: '21:9',
      width: 2560,
      height: 1080,
    });
    expect(resolveAspectRatioDimensions('2.39:1')).toEqual({
      aspectRatio: '2.39:1',
      width: 2048,
      height: 858,
    });
    expect(resolveAspectRatioDimensions('1.85:1')).toEqual({
      aspectRatio: '1.85:1',
      width: 1998,
      height: 1080,
    });
    expect(resolveAspectRatioDimensions('9:16')).toEqual({
      aspectRatio: '9:16',
      width: 1080,
      height: 1920,
    });
  });

  it('builds FCPXML v1.10 and OTIO Timeline.1 with connected coverage lanes and markers', () => {
    const project: NleExportProject = {
      projectId: 'proj-1',
      projectName: '茶室夜谈',
      sequenceName: '茶室夜谈_粗剪',
      fps: 24,
      aspectRatio: '2.39:1',
      width: 2048,
      height: 858,
      media: [
        {
          id: 'm-master',
          name: 'Master_T1.mp4',
          absPath: 'C:\\Projects\\茶室 夜市\\Media\\Master_T1.mp4',
          durationMs: 3000,
          hasVideo: true,
          hasAudio: true,
        },
        {
          id: 'm-ots',
          name: 'OTS_T2.mp4',
          absPath: 'C:\\Projects\\茶室 夜市\\Media\\OTS_T2.mp4',
          durationMs: 3000,
          hasVideo: true,
          hasAudio: false,
        },
      ],
      clips: [
        {
          id: 'clip-1',
          mediaId: 'm-master',
          name: 'S1_B1_Master',
          lane: 0,
          timelineOffsetMs: 1000,
          sourceStartMs: 0,
          durationMs: 3000,
          coverageRole: 'MASTER',
          cameraSlot: 'A机',
          lensMm: 35,
          isCircleTake: true,
          markers: [
            {
              id: 'mk-1',
              timeMs: 1000,
              severity: 'ARTIFACT',
              category: 'HAND',
              note: '第24帧右手多余手指',
            },
          ],
        },
        {
          id: 'clip-2',
          mediaId: 'm-ots',
          name: 'S1_B1_OTS',
          lane: 1,
          timelineOffsetMs: 1500,
          sourceStartMs: 0,
          durationMs: 2500,
          coverageRole: 'OTS',
          cameraSlot: 'B机',
          lensMm: 50,
          isCircleTake: true,
        },
      ],
      sceneMarkers: [{ timeMs: 1000, name: '第1场 茶室' }],
    };

    const xml = buildFcpxml(project);
    expect(xml).toContain('<fcpxml version="1.10">');
    expect(xml).toContain('width="2048" height="858"');
    expect(xml).toContain('frameDuration="100/2400s"');
    expect(xml).toContain(
      'src="file:///C:/Projects/%E8%8C%B6%E5%AE%A4%20%E5%A4%9C%E5%B8%82/Media/Master_T1.mp4"',
    );
    expect(xml).not.toContain('\\');
    expect(xml).toContain('<gap name="Gap" offset="0s" start="0s" duration="2400/2400s"/>');
    expect(xml).toContain('lane="1"');
    // OTS starts 500ms (12 frames) into the parent clip whose sourceStart is 0 -> offset="1200/2400s"
    expect(xml).toContain('offset="1200/2400s" name="S1_B1_OTS"');
    expect(xml).toContain('<marker start="2400/2400s" duration="100/2400s" value="[ARTIFACT/HAND] 第24帧右手多余手指" completed="0"/>');
    expect(xml).toContain('<chapter-marker start="0s" duration="100/2400s" value="第1场 茶室"/>');

    const otioObj = buildOtioObject(project) as {
      OTIO_SCHEMA: string;
      tracks: { children: Array<{ kind: string; name: string; children: Array<Record<string, unknown>> }> };
    };
    expect(otioObj.OTIO_SCHEMA).toBe('Timeline.1');
    expect(otioObj.tracks.children).toHaveLength(2);
    expect(otioObj.tracks.children[1]?.name).toBe('V2 (Coverage Lane 1)');
    expect(otioObj.tracks.children[1]?.children[0]?.['OTIO_SCHEMA']).toBe('Gap.1');
    const serialized = buildOtio(project);
    expect(() => JSON.parse(serialized)).not.toThrow();
  });
});
