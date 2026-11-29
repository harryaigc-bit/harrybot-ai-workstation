import { describe, expect, it } from 'vitest';
import { assertExportableImage, exportableImagePaths, isRestrictedImagePath } from './export-guard';

describe('export guard for the face reference pictures', () => {
  it('recognises the originals and the thumbnails of images/face_refs, however the path is written', () => {
    for (const path of [
      'images/face_refs/aipg_0001_f71f980dde3_face.png',
      'images/thumbs/face_refs/aipg_0001_f71f980dde3_face.webp',
      './images/face_refs/a.png',
      '/images/face_refs/a.png',
      ['images', 'face_refs', 'a.png'].join(String.fromCharCode(92)),
      'IMAGES/FACE_REFS/A.PNG',
    ])
      expect(isRestrictedImagePath(path), path).toBe(true);
    for (const path of [
      'images/costumes/a.jpg',
      'images/thumbs/costumes/a.webp',
      'images/scenes/a.jpg',
      'images/face_refs_note.txt',
    ])
      expect(isRestrictedImagePath(path), path).toBe(false);
  });

  it('drops the restricted pictures from an export list and refuses them one by one', () => {
    const paths = [
      'images/costumes/a.jpg',
      'images/face_refs/b.png',
      'images/thumbs/face_refs/b.webp',
      'images/props/c.jpg',
    ];
    expect(exportableImagePaths(paths)).toEqual(['images/costumes/a.jpg', 'images/props/c.jpg']);
    expect(() => assertExportableImage('images/face_refs/b.png')).toThrow(/不能导出或分享/);
    expect(() => assertExportableImage('images/costumes/a.jpg')).not.toThrow();
  });
});
