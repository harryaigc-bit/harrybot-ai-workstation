import { describe, expect, it } from 'vitest';
import {
  checkK16KeyPropContinuity,
  initCutFromDailies,
  splitClipAt,
  suggestArtifactCutaways,
  switchSetupOnClip,
  trimClipEdge,
  type DailiesSeedTake,
} from './index';

function makeIdGen() {
  let n = 0;
  return () => `id-${++n}`;
}

describe('@hairuibo/assembly-domain', () => {
  it('initializes V1 from Master Circle Takes and supports J/L-Cut + blade split', () => {
    const idGen = makeIdGen();
    const takes: DailiesSeedTake[] = [
      {
        takeId: 't-ots',
        assetId: 'a-ots',
        assetVersionId: null,
        divisionId: 'sc-1',
        segmentId: 'seg-1',
        shotId: 'sh-ots',
        coverageRole: 'OTS',
        label: 'B机 OTS',
        takeNumber: 1,
        isCircleTake: true,
        durationMs: 5000,
        hasAudio: true,
      },
      {
        takeId: 't-master',
        assetId: 'a-master',
        assetVersionId: null,
        divisionId: 'sc-1',
        segmentId: 'seg-1',
        shotId: 'sh-master',
        coverageRole: 'MASTER',
        label: 'A机 Master',
        takeNumber: 2,
        isCircleTake: true,
        durationMs: 6000,
        hasAudio: true,
      },
    ];

    const v1 = initCutFromDailies({
      segments: [
        {
          segmentId: 'seg-1',
          divisionId: 'sc-1',
          order: 0,
          defaultDurationMs: 5000,
          preferredMasterShotId: 'sh-master',
        },
      ],
      takes,
      idFactory: idGen,
    });
    expect(v1).toHaveLength(1);
    expect(v1[0]?.sourceTakeId).toBe('t-master');
    expect(v1[0]?.audioUnlinked).toBe(false);

    // L-Cut: trim OUT audio +800ms past visual sourceOutMs? Keep within sourceDuration or extend within 6000 after visual trim
    const trimmedOut = trimClipEdge(v1, v1[0]!.id, {
      edge: 'OUT',
      deltaMs: -1500,
    });
    expect(trimmedOut[0]?.sourceOutMs).toBe(4500);

    const lCut = trimClipEdge(trimmedOut, v1[0]!.id, {
      edge: 'OUT',
      deltaMs: 1000,
      unlinkAudio: true,
    });
    expect(lCut[0]?.audioUnlinked).toBe(true);
    expect(lCut[0]?.audioOutMs).toBe(5500);
    expect(lCut[0]?.sourceOutMs).toBe(4500);

    // Blade split at 2000ms
    const split = splitClipAt(lCut, v1[0]!.id, 2000, idGen);
    expect(split).toHaveLength(2);
    expect(split[0]?.sourceOutMs).toBe(2000);
    expect(split[1]?.timelineStartMs).toBe(2000);
    expect(split[1]?.sourceInMs).toBe(2000);
  });

  it('recommends CU/INSERT artifact cutaway overlays with +-400ms padding and warns on K16 props', () => {
    const idGen = makeIdGen();
    const takes: DailiesSeedTake[] = [
      {
        takeId: 't-master',
        assetId: 'a-master',
        assetVersionId: null,
        divisionId: 'sc-1',
        segmentId: 'seg-1',
        shotId: 'sh-master',
        coverageRole: 'MASTER',
        label: 'A机 Master',
        takeNumber: 1,
        isCircleTake: true,
        durationMs: 6000,
        hasAudio: true,
        issueMarkers: [
          {
            id: 'mk-1',
            timeMs: 2200,
            endMs: 2800,
            severity: 'ARTIFACT',
            category: 'HAND',
            note: '手部六指穿帮',
          },
        ],
      },
      {
        takeId: 't-cu',
        assetId: 'a-cu',
        assetVersionId: null,
        divisionId: 'sc-1',
        segmentId: 'seg-1',
        shotId: 'sh-cu',
        coverageRole: 'CU',
        label: 'C机 手部特写',
        takeNumber: 1,
        isCircleTake: true,
        durationMs: 4000,
        hasAudio: false,
      },
    ];

    const v1 = initCutFromDailies({
      segments: [{ segmentId: 'seg-1', divisionId: 'sc-1', order: 0, defaultDurationMs: 6000 }],
      takes,
      idFactory: idGen,
    });
    const suggestions = suggestArtifactCutaways(v1, takes);
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]?.patchTimelineStartMs).toBe(1800);
    expect(suggestions[0]?.patchDurationMs).toBe(1400);
    expect(suggestions[0]?.candidateTake.takeId).toBe('t-cu');

    const withOverlay = switchSetupOnClip(
      v1,
      v1[0]!.id,
      suggestions[0]!.candidateTake,
      'OVERLAY_V2',
      idGen,
      {
        timelineStartMs: suggestions[0]!.patchTimelineStartMs,
        durationMs: suggestions[0]!.patchDurationMs,
      },
    );
    expect(withOverlay).toHaveLength(2);
    expect(withOverlay[1]?.trackId).toBe('V2');
    expect(withOverlay[1]?.muted).toBe(true);

    const k16Warn = checkK16KeyPropContinuity(v1[0]!, [
      { segmentId: 'seg-1', propNames: ['青铜钥匙'] },
    ]);
    expect(k16Warn?.message).toContain('青铜钥匙');
  });
});
