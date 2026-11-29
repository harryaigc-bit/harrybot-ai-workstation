/**
 * Builds the Windows application icon (.ico) from the approved centered H emblem
 * (resources/icons/Hairuibote_H_centered_icon.png). The artwork is only scaled — no recolouring, no text,
 * no background, no redesign. Run with Electron (its image API does the scaling, no extra dependency):
 *
 *   node_modules/.bin/electron apps/desktop/scripts/make-icons.cjs
 *
 * Output (resources/icons): Hairuibote_H_centered_icon.ico (16 … 256 px, PNG-compressed frames) and
 * hairuibo-window-256.png (the window icon). The result is checked in; this script only reproduces it.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, nativeImage } = require('electron');

const DIR = path.resolve(__dirname, '..', 'resources', 'icons');
const SOURCE = path.join(DIR, 'Hairuibote_H_centered_icon.png');
const SIZES = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];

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

app.whenReady().then(() => {
  const source = nativeImage.createFromPath(SOURCE);
  const { width, height } = source.getSize();
  if (source.isEmpty() || width !== height)
    throw new Error('the source emblem must be a square image');
  const frames = SIZES.map((size) => ({
    size,
    png: source.resize({ width: size, height: size, quality: 'best' }).toPNG(),
  }));
  fs.writeFileSync(path.join(DIR, 'Hairuibote_H_centered_icon.ico'), buildIco(frames));
  fs.writeFileSync(path.join(DIR, 'hairuibo-window-256.png'), frames[frames.length - 1].png);
  console.log(`icons written: ${frames.map((frame) => frame.size).join(', ')}`);
  app.exit(0);
});
