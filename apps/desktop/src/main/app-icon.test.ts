import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_USER_MODEL_ID, appIconPath } from './app-icon';

describe('application icon (the approved H emblem)', () => {
  it('the Windows icon file exists and holds every size Windows asks for', () => {
    const file = appIconPath('win32');
    expect(file && existsSync(file)).toBe(true);
    const data = readFileSync(file as string);
    expect(data.readUInt16LE(0)).toBe(0); // reserved
    expect(data.readUInt16LE(2)).toBe(1); // icon resource
    const count = data.readUInt16LE(4);
    const sizes = Array.from(
      { length: count },
      (_, index) => data.readUInt8(6 + index * 16) || 256,
    );
    for (const size of [16, 24, 32, 48, 64, 128, 256]) expect(sizes).toContain(size);
    // every frame is a complete PNG inside the file
    for (let index = 0; index < count; index += 1) {
      const length = data.readUInt32LE(6 + index * 16 + 8);
      const offset = data.readUInt32LE(6 + index * 16 + 12);
      expect(data.subarray(offset, offset + 8).toString('hex')).toBe('89504e470d0a1a0a');
      expect(offset + length).toBeLessThanOrEqual(data.length);
    }
  });

  it('the window icon for other platforms is the same emblem as a 256 px PNG', () => {
    const file = appIconPath('linux');
    expect(file && existsSync(file)).toBe(true);
    const png = readFileSync(file as string);
    expect(png.readUInt32BE(16)).toBe(256);
    expect(png.readUInt32BE(20)).toBe(256);
  });

  it('the taskbar identity is the workstation’s own', () => {
    expect(APP_USER_MODEL_ID).toBe('com.hairuibo.workstation');
  });
});
