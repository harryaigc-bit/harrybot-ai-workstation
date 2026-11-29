/**
 * Health Controller Tests
 *
 * M01 Engineering Shell — verifies the health endpoint response shape.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  let controller: HealthController;

  beforeEach(() => {
    controller = new HealthController();
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('getHealth should return status ok', () => {
    const result = controller.getHealth();
    expect(result.status).toBe('ok');
  });

  it('getHealth should return a valid ISO timestamp', () => {
    const result = controller.getHealth();
    const parsed = Date.parse(result.timestamp);
    expect(parsed).not.toBeNaN();
  });

  it('getHealth should return a positive uptime', () => {
    const result = controller.getHealth();
    expect(result.uptime).toBeGreaterThan(0);
  });

  it('getHealth should return a version string', () => {
    const result = controller.getHealth();
    expect(typeof result.version).toBe('string');
  });
});
