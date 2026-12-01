/**
 * Builds the Windows / macOS application icons from the approved centered H emblem
 * (resources/icons/Hairuibote_H_centered_icon.png). The artwork is only scaled — no recolouring, no text,
 * no background, no redesign. Run with Electron (its image API does the scaling, no extra dependency):
 *
 *   node_modules/.bin/electron apps/desktop/scripts/make-icons.cjs
 *
 * Output (resources/icons): Hairuibote_H_centered_icon.ico, Hairuibote_H_centered_icon.icns and
 * hairuibo-window-256.png. The generated icons are checked in; this script reproduces them.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, nativeImage } = require('electron');

const DIR = path.resolve(__dirname, '..', 'resources', 'icons');
const SOURCE = path.join(DIR, 'Hairuibote_H_centered_icon.png');
const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];
const ICNS_SIZES = [16, 32, 64, 128, 256, 512, 1024];
const ICNS_TYPES = new Map([
  [16, 'icp4'],
  [32, 'icp5'],
  [64, 'icp6'],
  [128, 'ic07'],
  [256, 'ic08'],
  [512, 'ic09'],
  [1024, 'ic10'],
]);

function buildIco(frames) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);
  const entries = [];
  let offset = 6 + frames.length * 16;
  for (const { size, png } of frames) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += png.length;
  }
  return Buffer.concat([header, ...entries, ...frames.map((frame) => frame.png)]);
}

function buildIcns(frames) {
  const chunks = frames.map(({ size, png }) => {
    const type = ICNS_TYPES.get(size);
    if (!type) throw new Error(`unsupported ICNS icon size: ${size}`);
    const header = Buffer.alloc(8);
    header.write(type, 0, 4, 'ascii');
    header.writeUInt32BE(png.length + header.length, 4);
    return Buffer.concat([header, png]);
  });
  const header = Buffer.alloc(8);
  header.write('icns', 0, 4, 'ascii');
  header.writeUInt32BE(header.length + chunks.reduce((sum, chunk) => sum + chunk.length, 0), 4);
  return Buffer.concat([header, ...chunks]);
}

app.whenReady().then(() => {
  const source = nativeImage.createFromPath(SOURCE);
  const { width, height } = source.getSize();
  if (source.isEmpty() || width !== height)
    throw new Error('the source emblem must be a square image');
  const render = (size) => ({
    size,
    png: source.resize({ width: size, height: size, quality: 'best' }).toPNG(),
  });
  const icoFrames = ICO_SIZES.map(render);
  const icnsFrames = ICNS_SIZES.map(render);
  fs.writeFileSync(path.join(DIR, 'Hairuibote_H_centered_icon.ico'), buildIco(icoFrames));
  fs.writeFileSync(path.join(DIR, 'Hairuibote_H_centered_icon.icns'), buildIcns(icnsFrames));
  fs.writeFileSync(path.join(DIR, 'hairuibo-window-256.png'), icoFrames[icoFrames.length - 1].png);
  console.log(`icons written: ICO ${ICO_SIZES.join(', ')}; ICNS ${ICNS_SIZES.join(', ')}`);
  app.exit(0);
});
