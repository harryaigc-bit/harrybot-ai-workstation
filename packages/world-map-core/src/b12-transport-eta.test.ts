/**
 * M08-B12 Transport speed defaults + ETA (pure logic)
 *
 * A. Default speed table: centrally defined, explicit m/s units, no CUSTOM default
 * B. Unit conversions (display helpers only)
 * C. Speed resolution: Project profile wins, default fallback, CUSTOM unset
 * D. ETA computation and rejection of unusable inputs
 */

import { describe, it, expect } from 'vitest';
import { TRANSPORT_MODES } from '@hairuibo/shared-types';
import {
  DEFAULT_TRANSPORT_SPEEDS_MPS,
  computeEtaSeconds,
  getDefaultTransportSpeed,
  kmhToMetersPerSecond,
  metersPerSecondToKmh,
  resolveTransportSpeed,
} from './index';

describe('B12 A. default speed table', () => {
  it('defines a positive finite m/s default for every mode except CUSTOM', () => {
    for (const mode of TRANSPORT_MODES) {
      const speed = getDefaultTransportSpeed(mode);
      if (mode === 'CUSTOM') {
        expect(speed).toBeNull();
      } else {
        expect(typeof speed).toBe('number');
        expect(Number.isFinite(speed)).toBe(true);
        expect(speed as number).toBeGreaterThan(0);
      }
    }
  });

  it('has no CUSTOM entry in the default table', () => {
    expect(Object.keys(DEFAULT_TRANSPORT_SPEEDS_MPS).sort()).toEqual(
      ['CAR', 'FLIGHT', 'HORSE', 'SHIP', 'TRAIN', 'WALK'].sort(),
    );
  });

  it('orders the defaults sensibly (walking is slowest, flight is fastest)', () => {
    const d = DEFAULT_TRANSPORT_SPEEDS_MPS;
    expect(d.WALK).toBeLessThan(d.HORSE);
    expect(d.HORSE).toBeLessThan(d.CAR);
    expect(d.CAR).toBeLessThan(d.TRAIN);
    expect(d.TRAIN).toBeLessThan(d.FLIGHT);
  });

  it('locks the documented default values (meters per second)', () => {
    expect(DEFAULT_TRANSPORT_SPEEDS_MPS).toEqual({
      WALK: 1.4,
      HORSE: 5.5,
      CAR: 13.9,
      TRAIN: 22.2,
      FLIGHT: 69.4,
      SHIP: 7.7,
    });
  });
});

describe('B12 B. unit conversion helpers', () => {
  it('converts km/h <-> m/s', () => {
    expect(kmhToMetersPerSecond(3.6)).toBeCloseTo(1, 12);
    expect(kmhToMetersPerSecond(36)).toBeCloseTo(10, 12);
    expect(metersPerSecondToKmh(10)).toBeCloseTo(36, 12);
  });

  it('round-trips', () => {
    for (const kmh of [1, 5, 50, 250]) {
      expect(metersPerSecondToKmh(kmhToMetersPerSecond(kmh))).toBeCloseTo(kmh, 9);
    }
  });
});

describe('B12 C. speed resolution', () => {
  it('Project speed wins over the default', () => {
    expect(resolveTransportSpeed('WALK', 2)).toEqual({
      speedMetersPerSecond: 2,
      source: 'PROJECT_PROFILE',
    });
  });

  it('falls back to the default when the Project has no speed', () => {
    expect(resolveTransportSpeed('CAR', null)).toEqual({
      speedMetersPerSecond: DEFAULT_TRANSPORT_SPEEDS_MPS.CAR,
      source: 'DEFAULT',
    });
  });

  it('CUSTOM without a Project speed does not resolve', () => {
    expect(resolveTransportSpeed('CUSTOM', null)).toBeNull();
  });

  it('CUSTOM with a Project speed resolves', () => {
    expect(resolveTransportSpeed('CUSTOM', 3.3)).toEqual({
      speedMetersPerSecond: 3.3,
      source: 'PROJECT_PROFILE',
    });
  });
});

describe('B12 D. ETA computation', () => {
  it('is distance / speed in seconds', () => {
    expect(computeEtaSeconds(1000, 10)).toBe(100);
    expect(computeEtaSeconds(5000, 1.4)).toBeCloseTo(5000 / 1.4, 9);
  });

  it('a zero-length route takes zero seconds', () => {
    expect(computeEtaSeconds(0, 5)).toBe(0);
  });

  it('is proportional: double the distance, double the time; double the speed, half the time', () => {
    const base = computeEtaSeconds(1000, 4) as number;
    expect(computeEtaSeconds(2000, 4)).toBeCloseTo(base * 2, 12);
    expect(computeEtaSeconds(1000, 8)).toBeCloseTo(base / 2, 12);
  });

  it('rejects unusable speeds', () => {
    for (const speed of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(computeEtaSeconds(100, speed)).toBeNull();
    }
  });

  it('rejects unusable distances', () => {
    for (const d of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(computeEtaSeconds(d, 5)).toBeNull();
    }
  });

  it('rejects results that overflow to Infinity', () => {
    expect(computeEtaSeconds(Number.MAX_VALUE, Number.MIN_VALUE)).toBeNull();
  });
});
