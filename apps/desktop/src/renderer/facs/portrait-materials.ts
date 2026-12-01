import { CAVITY_RESPONSE, cavityShader, setOralAperture } from './oral-cavity-shader';
import {
  DataTexture,
  Float32BufferAttribute,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  NoColorSpace,
  RepeatWrapping,
  RGBAFormat,
  ShaderChunk,
  UnsignedByteType,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import type {
  BufferAttribute,
  BufferGeometry,
  InterleavedBufferAttribute,
  Material,
  Object3D,
  Texture,
} from 'three';
import {
  lipSplitY,
  mutableSurface,
  oralInteriorWeight,
  neutralSurfaceNormals,
  semanticRest,
} from './facial-deformation';
import { smoothRange } from './facial-response';
import type { AUSides } from './facial-response';
import { lipTintWeight, neutralLipCorrection } from './lip-surface';
import { nasolabial } from './au-dynamics';
import { SKIN_PORE_TILE_BASE64, SKIN_PORE_TILE_SIZE } from './skin-pore-reference';

const activity = new WeakMap<Material, Vector4>(),
  closure = new WeakMap<Material, Vector2>(),
  activity2 = new WeakMap<Material, Vector4>(),
  activity3 = new WeakMap<Material, Vector4>(),
  activity4 = new WeakMap<Material, Vector4>();
const gaussian = (v: number, c: number, w: number) => Math.exp(-0.5 * ((v - c) / w) ** 2);
export const PORTRAIT_SKIN = {
  roughness: 0.55,
  clearcoat: 0.085,
  clearcoatRoughness: 0.44,
  specularIntensity: 0.29,
  cavityAttenuation: 0.12,
} as const;
/** Brow card albedo multiplier (linear). */
const BROW_TINT = 0.34;
/** Tangent-space pore normal + signed height map from the reference cheek's height tile (skin-pore-reference.ts).
 * R,G store sharpened tangent normals; B stores true zero-mean signed pore height (128 = 0, <128 = follicular pit,
 * >128 = epidermal ridge) so roughness, cavity micro-AO, and normal bump all align to every individual pore. */
export function createSkinDetailNormal(): DataTexture {
  const size = SKIN_PORE_TILE_SIZE,
    raw = new Float32Array(size * size),
    height = new Float32Array(size * size),
    pixels = new Uint8Array(size * size * 4);
  const bytes = atob(SKIN_PORE_TILE_BASE64);
  for (let i = 0; i < raw.length; i++) raw[i] = (bytes.charCodeAt(i) - 128) / 255;
  // Discard outer 18px border artifacts (0xFF rows in raw tile) via variance-preserving 4-phase periodic cosine quilting.
  const sampleInterior = (fx: number, fy: number): number => {
    const sx = 18 + (fx - Math.floor(fx)) * 91,
      sy = 18 + (fy - Math.floor(fy)) * 91;
    const x0 = Math.floor(sx),
      y0 = Math.floor(sy),
      tx = sx - x0,
      ty = sy - y0;
    const r00 = raw[y0 * size + x0]!,
      r10 = raw[y0 * size + x0 + 1]!,
      r01 = raw[(y0 + 1) * size + x0]!,
      r11 = raw[(y0 + 1) * size + x0 + 1]!;
    return (r00 * (1 - tx) + r10 * tx) * (1 - ty) + (r01 * (1 - tx) + r11 * tx) * ty;
  };
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size,
        v = y / size;
      const wu0 = Math.sin(Math.PI * u) ** 2,
        wu1 = 1 - wu0;
      const wv0 = Math.sin(Math.PI * v) ** 2,
        wv1 = 1 - wv0;
      const norm = Math.sqrt((wu0 * wu0 + wu1 * wu1) * (wv0 * wv0 + wv1 * wv1)) || 1;
      const blended =
        (wu0 * wv0 * sampleInterior(u, v) +
          wu1 * wv0 * sampleInterior(u + 0.5, v) +
          wu0 * wv1 * sampleInterior(u, v + 0.5) +
          wu1 * wv1 * sampleInterior(u + 0.5, v + 0.5)) /
        norm;
      height[y * size + x] = Math.max(-0.38, Math.min(0.38, blended));
    }
  const h = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)]!;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const nx = (h(x - 1, y) - h(x + 1, y)) * 1.85,
        ny = (h(x, y - 1) - h(x, y + 1)) * 1.85;
      const inv = 1 / Math.hypot(nx, ny, 1),
        offset = (y * size + x) * 4;
      const signedH = Math.max(-0.5, Math.min(0.5, h(x, y) * 1.35));
      pixels[offset] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      pixels[offset + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      pixels[offset + 2] = Math.round((signedH + 0.5) * 255);
      pixels[offset + 3] = 255;
    }
  const texture = new DataTexture(pixels, size, size, RGBAFormat, UnsignedByteType);
  texture.name = 'FACS procedural pore and crease detail';
  texture.colorSpace = NoColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = 8;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function skinShader(material: MeshPhysicalMaterial, detail: Texture): void {
  const weights = new Vector4();
  activity.set(material, weights);
  const closed = new Vector2();
  closure.set(material, closed);
  const weights2 = new Vector4();
  activity2.set(material, weights2);
  const weights3 = new Vector4();
  activity3.set(material, weights3);
  const weights4 = new Vector4();
  activity4.set(material, weights4);
  material.customProgramCacheKey = () => 'facs-skin-v25-nose-cheek-grain';
  material.onBeforeCompile = (shader) => {
    shader.uniforms['facsDetail'] = { value: detail };
    shader.uniforms['facsActivity'] = { value: weights };
    shader.uniforms['facsClosure'] = { value: closed };
    shader.uniforms['facsActivity2'] = { value: weights2 };
    shader.uniforms['facsActivity3'] = { value: weights3 };
    shader.uniforms['facsActivity4'] = { value: weights4 };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 facsMuscle;
attribute float facsThin;
attribute float facsCavity;
attribute float facsLip;
attribute float facsLipLower;
attribute vec3 facsRest;
attribute vec4 facsMasks;
attribute vec2 facsLidFrame;
attribute vec2 facsScalp;
attribute vec2 facsLashLine;
varying vec2 vFacsScalp;
varying vec2 vFacsLashLine;
varying vec3 vFacsRest;
varying vec4 vFacsMasks; // lid, lateral canthus, nostril interior, nasolabial sulcus
varying vec2 vFacsLidFrame;
varying float vFacsLip;
varying float vFacsLipLower;
varying vec4 vFacsMuscle;
varying float vFacsThin;
varying vec2 vFacsUv;
varying vec3 vFacsObj;
varying vec3 vFacsObjN;`,
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
vFacsMuscle = facsMuscle; vFacsThin = facsThin; vFacsUv = uv; vFacsCavity = facsCavity; vFacsLip = facsLip; vFacsLipLower = facsLipLower;
vFacsRest = facsRest; vFacsMasks = facsMasks; vFacsLidFrame = facsLidFrame; vFacsScalp = facsScalp; vFacsLashLine = facsLashLine;`,
      );
    shader.vertexShader = shader.vertexShader
      .replace(
        'varying vec2 vFacsUv;',
        'varying vec2 vFacsUv;\nvarying float vFacsCavity;\nvarying float vFacsDepth;',
      )
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvFacsDepth = .026 - 15.0 * transformed.x * transformed.x - transformed.z;\nvFacsObj = transformed; vFacsObjN = objectNormal;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D facsDetail;
uniform vec4 facsActivity;
uniform vec2 facsClosure;
uniform vec4 facsActivity2; // AU4, AU9, AU15 left, AU15 right
uniform vec4 facsActivity3; // AU1, AU2, AU17, perioral pucker (AU18/22/23)
uniform vec4 facsActivity4; // AU7 left, AU7 right, AU10, AU14
varying vec2 vFacsScalp;
varying vec2 vFacsLashLine; // upper lash roots, lower lash roots
varying vec3 vFacsRest;
varying vec4 vFacsMasks; // lid, lateral canthus, nostril interior, nasolabial sulcus
varying vec2 vFacsLidFrame;
varying float vFacsLip;
varying float vFacsLipLower;
varying vec4 vFacsMuscle;
varying float vFacsThin;
varying vec2 vFacsUv;
varying vec3 vFacsObj;
varying vec3 vFacsObjN;
// Closed-lid micro-relief, in mm of the rest eye frame (u lateral, v up from the eye centre): faint horizontal tarsal
// lines (two octaves, wavering along the lid, 6:1 longer than their spacing, each faded out below 3 px per period so
// they never alias) and the residual supratarsal crease, a soft groove 2.3 mm above the margin's centre arc. The
// reference's closed lid is smooth, so the lines stay under 7 microns. Returns (height in mm, line value -1..1 for
// the roughness).
vec2 facsLidRelief() {
  float u = vFacsLidFrame.x, v = vFacsLidFrame.y, foot = max(length(fwidth(vFacsLidFrame)), 1e-4);
  float warp = 0.6 * sin(0.9 * u + 1.3) + 0.4 * sin(2.3 * u + 0.7 * v);
  float along = 0.65 + 0.35 * sin(0.55 * u + 1.7 * v) * sin(0.31 * u - 0.4);
  float fine1 = smoothstep(2.0, 3.0, 0.85 / foot), fine2 = smoothstep(2.0, 3.0, 0.42 / foot);
  float l1 = sin(6.2832 * (v / 0.85 + 0.35 * warp)), l2 = sin(6.2832 * (v / 0.42 + 0.6 * warp + 0.37));
  float crease = 5.3 - 4.5 * pow(clamp(u / 14.0, -1.0, 1.0), 2.0);
  float groove = exp(-pow((v - crease) / 0.45, 2.0)) * smoothstep(1.0, 3.0, 0.45 / foot);
  float lines = (0.7 * l1 * fine1 + 0.3 * l2 * fine2) * along;
  return vec2(0.007 * l1 * fine1 * along + 0.002 * l2 * fine2 * along - 0.05 * groove, 0.4 * lines - groove);
}
// Expression micro-relief (semantic mm: |x| = u + 28.4, y = v), active with its AU: x height in mm (bump), y extra shade.
// AU4: two vertical glabellar furrows 4.5 mm off the midline (8-22 mm up). AU9: fine horizontal creases across the
// nasal bridge and a deeper alar-facial groove round each ala. AU6: the orbicularis roll under the lower lid (8 mm
// below the eye centre) with its soft shadow below. AU15: the marionette shadow from the mouth corner toward the chin.
vec2 facsExpression(float au6, float au15) {
  float ax = vFacsLidFrame.x + 28.4, y = vFacsLidFrame.y, u = vFacsLidFrame.x;
  // Softly asymmetric, naturally curving glabellar crease plus flanking corrugator pillow relief.
  float sideSign = vFacsObj.x >= 0.0 ? 1.0 : -1.0;
  float glabCenter = 4.2 + 0.35 * sideSign - 0.14 * (y - 13.5) + 0.35 * sin(0.32 * y + 0.4 * sideSign);
  float glabEnv = smoothstep(7.0, 12.0, y) * (1.0 - smoothstep(15.5, 20.5, y)) * facsActivity2.x;
  float glab = (0.65 * exp(-pow(abs((ax - glabCenter) / 1.9), 2.0)) + 0.35 * exp(-pow(abs((ax - glabCenter) / 0.95), 2.0))) * glabEnv;
  float glabRidge = exp(-pow(abs((ax - glabCenter - 3.6) / 2.4), 2.0)) * glabEnv;
  // Two or three uneven creases across the radix, tilted and wavering, fading out to the sides.
  float bridgeW = (1.0 - smoothstep(3.0, 7.5, ax)) * smoothstep(1.0, 3.0, y) * (1.0 - smoothstep(7.0, 9.5, y)) * facsActivity2.y;
  float bridgeL = sin(6.2832 * (y + 0.12 * ax + 0.5 * sin(0.9 * ax)) / 2.6);
  float bridge = smoothstep(0.2, 1.0, -bridgeL) * bridgeW;
  float alar = exp(-pow(abs((length(vec2(ax - 15.0, y + 40.0)) - 6.5) / 1.0), 2.0)) * smoothstep(13.0, 17.0, ax) * facsActivity2.y;
  float roll = exp(-pow(abs((y + 8.0) / 1.6), 2.0)) * (1.0 - smoothstep(9.0, 13.0, abs(u))) * au6;
  float rollShade = exp(-pow(abs((y + 10.5) / 1.4), 2.0)) * (1.0 - smoothstep(9.0, 13.0, abs(u))) * au6;
  vec2 m0 = vec2(24.0, -68.0), m1 = vec2(27.5, -88.0), md = m1 - m0;
  float mt = clamp(dot(vec2(ax, y) - m0, md) / dot(md, md), 0.0, 1.0);
  float mar = exp(-pow(length(vec2(ax, y) - m0 - mt * md) / 2.5, 2.0)) * smoothstep(0.0, 0.2, mt) * (1.0 - smoothstep(0.8, 1.0, mt)) * au15;
  float h = -0.055 * glab + 0.032 * glabRidge - 0.06 * bridge - 0.10 * alar + 0.12 * roll - 0.08 * mar;
  return vec2(h, 0.045 * glab + 0.04 * bridge + 0.18 * alar + 0.10 * rollShade + 0.16 * mar);
}
// Pore detail sampled triplanar in object space: equal density on the front, sides and neck, independent of UV
// stretch (UV sampling left the sides and neck plastic-smooth). 12.5 mm tiles, as UV x24 gave on the front; no
// view-angle attenuation.
vec3 facsPoreTile(vec2 uv) {
  // Two reads of the reference tile, the second rotated 31 degrees at 2.3 times the density and offset, so the 21 mm
  // patch never lines up with itself.
  return texture2D(facsDetail, uv).xyz * 0.62 + texture2D(facsDetail, mat2(0.857, -0.515, 0.515, 0.857) * uv * 2.3 + vec2(0.37, 0.61)).xyz * 0.38;
}
vec3 facsMesoPoreTile(vec2 uv) {
  // Portrait-scale sebaceous ostia (0.55-0.90 mm spacing, resolved crisply at headshot distance without tiling).
  return texture2D(facsDetail, uv).xyz * 0.64 + texture2D(facsDetail, mat2(0.799, 0.602, -0.602, 0.799) * uv * 1.53 + vec2(0.53, 0.19)).xyz * 0.36;
}
vec3 facsPoresAt(vec3 surface, float stretch) {
  vec3 w = pow(abs(normalize(vFacsObjN)), vec3(4.0)); w /= max(w.x + w.y + w.z, 1e-5);
  vec3 p = surface * 44.0;
  return (facsPoreTile(p.zy * vec2(1.0, stretch)) * w.x
        + facsPoreTile(p.xz) * w.y
        + facsPoreTile(p.xy * vec2(1.0, stretch)) * w.z) * 2.0 - 1.0;
}
vec3 facsPores(float stretch) {
  return facsPoresAt(vFacsObj, stretch);
}
vec3 facsMesoPores(float stretch) {
  vec3 w = pow(abs(normalize(vFacsObjN)), vec3(4.0)); w /= max(w.x + w.y + w.z, 1e-5);
  vec3 p = vFacsObj * 23.5;
  return (facsMesoPoreTile(p.zy * vec2(1.0, stretch)) * w.x
        + facsMesoPoreTile(p.xz) * w.y
        + facsMesoPoreTile(p.xy * vec2(1.0, stretch)) * w.z) * 2.0 - 1.0;
}
float facsSebaceousMap() {
  float ax = vFacsLidFrame.x + 28.4, y = vFacsLidFrame.y;
  float noseTipAla = exp(-pow(ax / 15.5, 2.0)) * smoothstep(-50.0, -43.0, y) * (1.0 - smoothstep(-10.0, 2.0, y));
  float cheekButterfly = exp(-pow((ax - 25.5) / 13.5, 2.0)) * exp(-pow((y + 28.5) / 14.5, 2.0));
  float tZone = exp(-pow(ax / 20.0, 2.0)) * smoothstep(6.0, 14.0, y) * (1.0 - smoothstep(38.0, 50.0, y));
  float chinCenter = exp(-pow(ax / 15.0, 2.0)) * smoothstep(-102.0, -94.0, y) * (1.0 - smoothstep(-80.0, -75.0, y));
  return clamp(noseTipAla + 0.92 * cheekButterfly + 0.65 * tZone + 0.60 * chinCenter, 0.0, 1.0);
}
vec2 facsCellHash2(vec2 p) {
  return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
}
// Seamless, fwidth-antialiased cellular pinpoint sebaceous pores (0.62 mm lattice) + sulci cutis diamond skin cells (0.36 mm):
// returns vec4(gradX, gradY, porePit 0..1, cellCrest 0..1).
vec4 facsCellularSkin(float sebaceous, float stretch) {
  vec3 rp = vFacsRest * 1000.0 + vec3(13.7, 29.3, 7.1);
  vec3 wn = pow(abs(normalize(vFacsObjN)), vec3(4.0)); wn /= max(wn.x + wn.y + wn.z, 1e-5);
  vec2 uvBase = rp.xy * wn.z + rp.zy * wn.x + rp.xz * wn.y;
  uvBase.y *= mix(1.0, 1.0 / max(stretch, 0.65), 0.6);
  // Subtle Langer-line diagonal elongation on medial/malar cheeks.
  float sideSgn = vFacsRest.x >= 0.0 ? 1.0 : -1.0;
  float cheekShear = 0.18 * sebaceous * smoothstep(10.0, 24.0, abs(vFacsRest.x * 1000.0));
  vec2 pUv = vec2(uvBase.x + sideSgn * cheekShear * uvBase.y, uvBase.y) / 0.64;
  float pFoot = max(length(fwidth(pUv)), 1e-4);
  float poreVis = smoothstep(0.32, 0.95, 1.0 / pFoot);
  vec2 ip = floor(pUv), fp = fract(pUv);
  float d1 = 8.0, d2 = 8.0;
  vec2 bestDelta = vec2(0.0), bestRnd = vec2(0.5);
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 rnd = facsCellHash2(ip + g);
      vec2 r = g + 0.16 + 0.68 * rnd - fp;
      float d = dot(r, r);
      if (d < d1) {
        d2 = d1; d1 = d; bestDelta = r; bestRnd = rnd;
      } else if (d < d2) {
        d2 = d;
      }
    }
  }
  float dist1 = sqrt(max(d1, 1e-6)), dist2 = sqrt(max(d2, 1e-6));
  float poreRad = mix(0.20, 0.34, bestRnd.x) * mix(0.78, 1.12, sebaceous);
  float poreActive = smoothstep(0.18, 0.55, bestRnd.y + 0.38 * sebaceous);
  float pit = exp(-pow(dist1 / poreRad, 2.2)) * poreActive * poreVis;
  // Inward-sloping funnel rim normal + subtle raised lipid collar around each ostium.
  float collar = (dist1 / poreRad) * exp(0.5 - 1.35 * pow(dist1 / poreRad, 1.8)) * poreActive * poreVis;
  vec2 poreDir = bestDelta / dist1;
  vec2 poreGrad = poreDir * (1.65 * pit * (dist1 / poreRad) - 0.28 * collar);

  // Secondary 0.37 mm sulci cutis polygonal epidermal micro-mesh across all skin.
  vec2 cUv = (mat2(0.866, -0.5, 0.5, 0.866) * uvBase + vec2(41.2, 17.9)) / 0.38;
  float cFoot = max(length(fwidth(cUv)), 1e-4);
  float cellVis = smoothstep(0.38, 1.05, 1.0 / cFoot);
  vec2 ic = floor(cUv), fc = fract(cUv);
  float cd1 = 8.0, cd2 = 8.0;
  vec2 cDelta = vec2(0.0);
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 rnd = facsCellHash2(ic + g + vec2(73.1, 19.7));
      vec2 r = g + 0.18 + 0.64 * rnd - fc;
      float d = dot(r, r);
      if (d < cd1) { cd2 = cd1; cd1 = d; cDelta = r; }
      else if (d < cd2) { cd2 = d; }
    }
  }
  float cEdge = sqrt(max(cd2, 1e-6)) - sqrt(max(cd1, 1e-6));
  float sulcus = exp(-pow(cEdge / 0.16, 1.7)) * cellVis;
  float crista = (1.0 - sulcus) * cellVis;
  vec2 cellGrad = (cDelta / sqrt(max(cd1, 1e-6))) * (-0.38 * crista);
  return vec4(poreGrad + cellGrad, pit, crista);
}
// Skin zones (semantic mm: ax off the midline, y above the eye line). x: coarse-pore share (nose, inner cheeks,
// glabella), y: fine-grain share (lids, under-eye, temples, neck), z: sebum sheen (nose bridge and tip, mid forehead,
// cheekbone high point), w: matte share (jaw and lower cheek).
vec4 facsSkinZones() {
  float ax = vFacsLidFrame.x + 28.4, y = vFacsLidFrame.y;
  float nose = exp(-pow(abs(ax / 10.0), 2.0)) * smoothstep(-50.0, -40.0, y) * (1.0 - smoothstep(-8.0, 4.0, y));
  float innerCheek = exp(-pow(abs((ax - 23.0) / 10.0), 2.0)) * exp(-pow(abs((y + 32.0) / 13.0), 2.0));
  float glabella = exp(-pow(abs(ax / 9.0), 2.0)) * exp(-pow(abs((y - 14.0) / 9.0), 2.0));
  float lids = exp(-pow(abs((ax - 28.4) / 17.0), 2.0)) * exp(-pow(abs((y + 2.0) / 11.0), 2.0));
  float temple = smoothstep(52.0, 62.0, ax) * smoothstep(-25.0, -5.0, y);
  float neck = 1.0 - smoothstep(-135.0, -120.0, y);
  float bridge = exp(-pow(abs(ax / 5.5), 2.0)) * smoothstep(-44.0, -36.0, y) * (1.0 - smoothstep(0.0, 10.0, y));
  float forehead = exp(-pow(abs(ax / 30.0), 2.0)) * exp(-pow(abs((y - 40.0) / 16.0), 2.0));
  float cheekbone = exp(-pow(abs((ax - 44.0) / 9.0), 2.0)) * exp(-pow(abs((y + 17.0) / 9.0), 2.0));
  float jaw = smoothstep(18.0, 30.0, ax) * (1.0 - smoothstep(-70.0, -52.0, y));
  return vec4(clamp(nose + innerCheek + glabella, 0.0, 1.0), clamp(lids + temple + neck, 0.0, 1.0), clamp(bridge + 0.6 * forehead + 0.7 * cheekbone, 0.0, 1.0), jaw);
}
// Extended dynamic expression micro-relief (mm bump, crease shade):
// AU1/2 forehead furrows, AU6/7/12 radiating crow's feet, AU17 mentalis chin pebbling + labiomental fold,
// AU18/22/23 radial perioral purse-string creases, AU10 upper levator sulcus, AU14 corner dimple.
vec2 facsExpressionExtra(float au6, float au7, float au12) {
  float ax = vFacsLidFrame.x + 28.4, y = vFacsLidFrame.y;
  float fhDriver = clamp(
    max(facsActivity3.x * (1.0 - smoothstep(16.0, 30.0, ax)), facsActivity3.y)
      + 0.35 * facsActivity3.x * (1.0 - smoothstep(26.0, 38.0, ax)),
    0.0,
    1.0
  );
  float fhArchY = y - 0.075 * ax + 0.65 * sin(0.34 * ax);
  float fhWave = sin(6.2832 * (fhArchY / 6.2));
  float fh = smoothstep(0.32, 1.0, -fhWave)
    * smoothstep(24.0, 31.0, y)
    * (1.0 - smoothstep(50.0, 58.0, y))
    * (1.0 - smoothstep(26.0, 42.0, ax))
    * fhDriver;
  float dx = ax - 42.5, dy = y + 1.5;
  float crowAng = atan(dy, max(dx, 0.25));
  float crow = smoothstep(0.0, 3.0, dx)
    * (1.0 - smoothstep(10.0, 17.5, dx))
    * exp(-pow(abs(dy / 7.5), 2.0))
    * smoothstep(0.32, 1.0, cos(6.2832 * (crowAng * 2.2 + 0.10 * sin(dx * 0.42))))
    * clamp(max(au6, max(0.75 * au7, 0.45 * au12)), 0.0, 1.0);
  float mentalisFold = exp(-pow(abs((y + 82.0) / 1.9), 2.0))
    * (1.0 - smoothstep(11.0, 19.5, ax))
    * facsActivity3.z;
  float pebble = sin(1.38 * ax + 0.65 * sin(1.08 * y)) * sin(1.48 * y)
    * smoothstep(-104.0, -95.0, y)
    * (1.0 - smoothstep(-86.0, -81.0, y))
    * (1.0 - smoothstep(10.0, 16.5, ax))
    * facsActivity3.z;
  float lipDist = length(vec2(max(0.0, ax - 14.5), (y + 66.5) * 1.45));
  float purse = smoothstep(0.35, 1.0, cos(1.65 * ax + 0.35 * sin(0.5 * y)))
    * smoothstep(2.0, 6.5, lipDist)
    * (1.0 - smoothstep(10.0, 16.0, lipDist))
    * (1.0 - vFacsLip)
    * facsActivity3.w;
  vec2 lev0 = vec2(15.5, -42.0), lev1 = vec2(27.5, -57.0), ld = lev1 - lev0;
  float lt = clamp(dot(vec2(ax, y) - lev0, ld) / dot(ld, ld), 0.0, 1.0);
  float au10Crease = exp(-pow(length(vec2(ax, y) - lev0 - lt * ld) / 2.2, 2.0))
    * smoothstep(0.0, 0.25, lt)
    * (1.0 - smoothstep(0.75, 1.0, lt))
    * facsActivity4.z;
  float dimple = exp(-pow(length(vec2(ax - 30.5, y + 67.0)) / 3.2, 2.0)) * facsActivity4.w;
  float h = -0.065 * fh - 0.045 * crow - 0.075 * mentalisFold + 0.025 * pebble - 0.04 * purse - 0.06 * au10Crease - 0.05 * dimple;
  float s = 0.08 * fh + 0.07 * crow + 0.09 * mentalisFold + 0.03 * max(0.0, -pebble) + 0.06 * purse + 0.08 * au10Crease + 0.08 * dimple;
  return vec2(h, s);
}
// Subdermal hemoglobin/melanin color zoning & physiological blush modulated by AU activity.
vec3 facsSubdermalTint(float skinMask, float au6, float au12) {
  float ax = vFacsLidFrame.x + 28.4, y = vFacsLidFrame.y;
  float cheekFlush = exp(-pow(abs((ax - 35.0) / 17.0), 2.0)) * exp(-pow(abs((y + 24.0) / 14.0), 2.0));
  float noseWarm = exp(-pow(abs(ax / 11.0), 2.0)) * smoothstep(-48.0, -34.0, y) * (1.0 - smoothstep(-10.0, 4.0, y));
  float earPinna = smoothstep(63.0, 74.0, ax) * smoothstep(-58.0, -30.0, y) * (1.0 - smoothstep(12.0, 28.0, y));
  float underEye = exp(-pow(abs((ax - 24.0) / 11.0), 2.0)) * exp(-pow(abs((y + 10.0) / 4.8), 2.0)) * (1.0 - 0.5 * vFacsMasks.x);
  float foreheadWarm = exp(-pow(abs(ax / 34.0), 2.0)) * exp(-pow(abs((y - 38.0) / 18.0), 2.0));
  float jawCool = smoothstep(20.0, 34.0, ax) * (1.0 - smoothstep(-95.0, -68.0, y));
  float dynamicFlush = 1.0 + 0.35 * clamp(0.65 * au6 + 0.45 * au12 + 0.3 * max(facsActivity3.x, facsActivity2.x), 0.0, 1.0);
  vec3 tint = vec3(1.0);
  tint *= mix(vec3(1.0), vec3(1.04, 0.962, 0.95), clamp(0.16 * cheekFlush * dynamicFlush + 0.11 * noseWarm + 0.18 * earPinna, 0.0, 0.35));
  tint *= mix(vec3(1.0), vec3(0.975, 0.968, 0.985), 0.07 * underEye);
  tint *= mix(vec3(1.0), vec3(1.018, 0.994, 0.965), 0.07 * foreheadWarm);
  tint *= mix(vec3(1.0), vec3(0.972, 0.978, 0.97), 0.08 * jawCool);
  return mix(vec3(1.0), tint, skinMask);
}
float facsCupidTopY(float ax) {
  float bowPeak = exp(-pow((ax - 4.6) / 2.7, 2.0));
  float bowNotch = exp(-pow(ax / 2.0, 2.0));
  float lat = clamp((ax - 4.4) / 18.8, 0.0, 1.0);
  return -55.15 + 0.62 * bowPeak - 0.72 * bowNotch - 10.20 * pow(lat, 1.52);
}
float facsLowerBorderY(float ax) {
  float t = clamp(ax / 23.2, 0.0, 1.0);
  return -75.05 + 9.25 * pow(t, 2.35);
}
float facsMouthSplitY(float ax) {
  float t = clamp(ax / 23.2, 0.0, 1.0);
  return -64.05 - 1.55 * pow(t, 1.85);
}
// Returns (vermilionMask, lowerShare, whiteRollAndPhiltrum, softContactAndCornerShadow)
vec4 facsAnatLipMask(float stretch) {
  float rx = vFacsRest.x * 1000.0, ry = vFacsRest.y * 1000.0, rz = vFacsRest.z * 1000.0;
  float ax = abs(rx);
  float upperY = facsCupidTopY(ax);
  float lowerY = facsLowerBorderY(ax);
  float splitY = facsMouthSplitY(ax);
  float upperFeather = mix(0.75, 1.25, smoothstep(8.0, 20.0, ax));
  float lowerFeather = mix(1.45, 2.05, smoothstep(6.0, 20.0, ax));
  float upperIn = 1.0 - smoothstep(upperY - upperFeather, upperY + upperFeather, ry);
  float lowerIn = smoothstep(lowerY - lowerFeather, lowerY + lowerFeather, ry);
  float frontMask = upperIn * lowerIn * (1.0 - smoothstep(21.8, 24.6, ax)) * smoothstep(9.0, 16.5, rz);
  float mask = clamp(max(frontMask, vFacsLip * smoothstep(18.5, 22.2, ax)), 0.0, 1.0);
  float lowerShare = clamp(max(vFacsLipLower, 1.0 - smoothstep(splitY - 0.95, splitY + 0.85, ry)), 0.0, 1.0);
  float rollBand = exp(-pow((ry - (upperY + 0.85)) / 0.82, 2.0)) * (1.0 - smoothstep(13.5, 20.5, ax)) * smoothstep(18.0, 25.0, rz);
  float philCol = exp(-pow((ax - 4.4) / 1.45, 2.0)) * smoothstep(-56.2, -54.0, ry) * (1.0 - smoothstep(-49.5, -46.0, ry)) * smoothstep(22.0, 27.0, rz);
  float whiteRoll = clamp(rollBand + 0.45 * philCol, 0.0, 1.0);
  float closedGate = 1.0 - smoothstep(1.08, 1.38, stretch);
  float seamShade = exp(-pow((ry - splitY) / 1.05, 2.0)) * (1.0 - smoothstep(19.5, 23.5, ax)) * smoothstep(13.0, 19.5, rz);
  float cornerTuck = exp(-pow((ax - 21.6) / 1.7, 2.0)) * exp(-pow((ry - (splitY - 0.3)) / 1.4, 2.0)) * smoothstep(10.5, 16.0, rz);
  return vec4(mask, lowerShare, whiteRoll, clamp(0.18 * seamShade + 0.11 * cornerTuck, 0.0, 0.24) * closedGate);
}
// Organic radial vertical lip sulci separating plump rounded vermilion pillows: (heightMm, grooveShade)
vec2 facsAnatLipSulci(float lowerShare) {
  float rx = vFacsRest.x * 1000.0, ry = vFacsRest.y * 1000.0, ax = abs(rx);
  float upperY = facsCupidTopY(ax), lowerY = facsLowerBorderY(ax), splitY = facsMouthSplitY(ax);
  float fanX = rx / (1.0 + 0.018 * lowerShare * clamp(splitY - ry, 0.0, 11.5));
  float foot = max(fwidth(fanX), 1e-3);
  float f1 = smoothstep(1.6, 3.0, 2.20 / foot), f2 = smoothstep(1.6, 3.0, 0.98 / foot);
  float warp = 0.55 * sin(0.60 * fanX + 0.26 * ry) + 0.35 * sin(1.34 * fanX - 0.39 * ry + 1.1);
  float g1 = pow(clamp(0.5 - 0.5 * cos(6.2832 * (fanX / 2.20 + 0.20 * warp)), 0.0, 1.0), 1.9) * f1;
  float g2 = pow(clamp(0.5 - 0.5 * cos(6.2832 * (fanX / 0.98 + 0.34 * warp + 0.43)), 0.0, 1.0), 1.7) * f2;
  float upperEnv = smoothstep(splitY + 0.3, splitY + 1.9, ry) * (1.0 - smoothstep(upperY - 2.0, upperY - 0.3, ry));
  float lowerEnv = smoothstep(lowerY + 0.8, lowerY + 3.4, ry) * (1.0 - smoothstep(splitY - 2.2, splitY - 0.4, ry));
  float env = mix(upperEnv, lowerEnv, lowerShare) * (1.0 - smoothstep(15.0, 21.5, ax));
  float groove = (0.68 * g1 + 0.32 * g2) * env;
  float pillow = (0.50 * (1.0 - g1) * f1) * env;
  return vec2(0.028 * pillow - 0.042 * groove, groove);
}`,
      )
      // Texture stretch: posed over rest surface area (object space, screen derivatives). Where the skin is stretched
      // the albedo is read that many mip levels softer, so magnified texels do not streak; unstretched or compressed
      // skin samples exactly as before (bias 0). On the upper lid the skin a closing eye unfolds was hidden in the
      // fold when the photo texture was projected (smeared, streaky texels): there the bias rises faster, up to 3
      // levels (deeper mips of the block-compressed map show blocks), and the procedural pores carry the detail.
      .replace(
        '#include <map_fragment>',
        `vec3 facsPx = dFdx(vFacsObj), facsPy = dFdy(vFacsObj), facsRx = dFdx(vFacsRest), facsRy = dFdy(vFacsRest);
float facsStretch = length(cross(facsPx, facsPy)) / max(length(cross(facsRx, facsRy)), 1e-20);
float facsBlur = clamp((1.25 + 2.0 * vFacsMasks.x) * log2(max(facsStretch, 1.0)) - 0.15, 0.0, 3.0);
// The closing upper lid only: its stretched (unfolded) skin inside the lid mask; 0 on the open head.
float facsLidOn = vFacsMasks.x * smoothstep(1.15, 1.6, facsStretch);
vec2 facsRelief = facsLidRelief();
float facsSideL = vFacsObj.x >= 0.0 ? 1.0 : 0.0;
vec2 facsExpr = facsExpression(mix(facsActivity.w, facsActivity.z, facsSideL), mix(facsActivity2.w, facsActivity2.z, facsSideL));
vec2 facsExprExtra = facsExpressionExtra(mix(facsActivity.w, facsActivity.z, facsSideL), mix(facsActivity4.y, facsActivity4.x, facsSideL), mix(facsActivity.y, facsActivity.x, facsSideL));
// Lip relief comes from the vermilion texture itself (projected from the reference photo in the r82 asset): what is
// darker than its 0.8 mm surroundings is a crease. -1..1; set below once the map is read.
float facsLipCrease = 0.0;
float facsLipOn = vFacsLip * vFacsLip; // squared: none on the skin past the border
vec4 facsLipAnat = facsAnatLipMask(facsStretch);
// The rest-frame mask ends below the eye rim and above the mouth.
float facsGrainX = vFacsLidFrame.x + 28.4, facsGrainY = vFacsLidFrame.y;
float facsAla = smoothstep(4.0, 9.0, facsGrainX) * (1.0 - smoothstep(16.0, 23.0, facsGrainX))
  * smoothstep(-51.0, -44.0, facsGrainY);
float facsCheek = smoothstep(11.0, 22.0, facsGrainX) * (1.0 - smoothstep(43.0, 56.0, facsGrainX))
  * smoothstep(-56.0, -38.0, facsGrainY);
float facsLocalGrain = max(facsAla, facsCheek) * (1.0 - smoothstep(-23.0, -14.0, facsGrainY))
  * (1.0 - max(max(vFacsMasks.x, vFacsMasks.y), vFacsMasks.z))
  * (1.0 - max(vFacsLashLine.x, vFacsLashLine.y)) * (1.0 - max(vFacsCavity, facsLipAnat.x));
vec2 facsSulci = facsAnatLipSulci(facsLipAnat.y);
float facsLipAxCur = abs(vFacsRest.x * 1000.0), facsLipRyCur = vFacsRest.y * 1000.0;
float facsLipSplitCur = facsMouthSplitY(facsLipAxCur);
float facsLipUpperT = clamp((facsLipRyCur - facsLipSplitCur) / max(facsCupidTopY(facsLipAxCur) - facsLipSplitCur, 1.5), 0.0, 1.0);
float facsLipLowerT = clamp((facsLipRyCur - facsLowerBorderY(facsLipAxCur)) / max(facsLipSplitCur - facsLowerBorderY(facsLipAxCur), 1.5), 0.0, 1.0);
${ShaderChunk.map_fragment.replace('texture2D( map, vMapUv )', 'texture2D( map, vMapUv, facsBlur )')}
#ifdef USE_MAP
// Skin evenness (face front and sides, not lips, scalp or nostrils): the photo projection left orange and pale
// patches 5-15 mm across that the reference's even skin does not have. The albedo keeps its fine detail; its hue
// moves 60 % of the way to the hue of the surrounding 13 mm (mip 7), and 35 % of the 3-13 mm brightness swing goes.
vec3 facsWide = textureLod(map, vMapUv, 7.0).rgb * diffuse, facsMid = textureLod(map, vMapUv, 5.0).rgb * diffuse;
facsLipCrease = clamp(dot(texture2D(map, vMapUv).rgb - textureLod(map, vMapUv, 3.0).rgb, vec3(0.2126, 0.7152, 0.0722)) * 12.0, -1.0, 1.0);
// Mask out the painted brown capsule step (v < 0.612) so its sharp edge never embosses a horizontal ridge on the lower lip.
facsLipCrease *= smoothstep(0.612, 0.616, vMapUv.y) * (1.0 - smoothstep(0.627, 0.631, vMapUv.y));
float facsL0 = max(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)), 1e-3), facsLWide = max(dot(facsWide, vec3(0.2126, 0.7152, 0.0722)), 1e-3), facsLMid = max(dot(facsMid, vec3(0.2126, 0.7152, 0.0722)), 1e-3);
// Not where the surroundings are another tissue (brow hair, nostril, mouth): there the wide mean is no skin tone.
float facsEven = (1.0 - vFacsLip) * (1.0 - vFacsMasks.z) * (1.0 - max(vFacsScalp.x, vFacsScalp.y)) * (1.0 - vFacsCavity) * (1.0 - smoothstep(0.12, 0.4, abs(log(facsLWide / facsL0))));
vec3 facsHue = mix(diffuseColor.rgb / facsL0, facsWide / facsLWide, 0.45 * facsEven); // r83: 0.6 flattened the photo's colour zones
diffuseColor.rgb = facsHue * facsL0 * mix(1.0, clamp(facsLWide / facsLMid, 0.8, 1.25), 0.35 * facsEven);
// Brows (8-58 mm off the midline, 9-27 mm above the eye line): the photo's brow hair reads as a soft grey-brown band.
// Its contrast against the skin around it is raised (darkness to the power 1.9, at most 2.4 times darker), keeping
// the band's own gradation, and the grey is warmed toward the reference's dark brown.
float facsBrowZone = smoothstep(6.0, 10.0, vFacsLidFrame.x + 28.4) * (1.0 - smoothstep(54.0, 60.0, vFacsLidFrame.x + 28.4)) * smoothstep(8.0, 11.0, vFacsLidFrame.y) * (1.0 - smoothstep(24.0, 28.0, vFacsLidFrame.y));
float facsBrowDeep = clamp(pow(min(facsL0 / facsLWide, 1.0), 0.9), 0.42, 1.0);
diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb, vec3(1.0, 0.8, 0.68) * facsL0, 1.0 - facsBrowDeep) * facsBrowDeep, facsBrowZone);
float facsBx = vFacsLidFrame.x + 28.4, facsBy = vFacsLidFrame.y;
float facsBrowArchY = 14.8 + 2.6 * sin(clamp((facsBx - 12.0) / 34.0, 0.0, 1.0) * 3.14159);
float facsBrowRootFill = smoothstep(11.0, 16.0, facsBx) * (1.0 - smoothstep(42.0, 49.0, facsBx)) * exp(-pow(abs((facsBy - facsBrowArchY) / 2.7), 2.0));
float facsBrowStroke = 0.5 + 0.5 * sin(vFacsObj.y * 1200.0 + 3.0 * sin(vFacsObj.x * 160.0));
diffuseColor.rgb = mix(diffuseColor.rgb, mix(facsWide * 0.55, vec3(0.042, 0.032, 0.026), 0.55), 0.08 * facsBrowRootFill * (0.55 + 0.45 * facsBrowStroke));
#endif`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
#ifdef USE_MAP
// Mouth (|x| under 22-30 mm, 46-88 mm below the eye line): the two photo halves meet on the midline with a visible
// step in tone across the upper lip and philtrum. The UV layout is mirrored about u = 0.5, so each side also reads
// its twin texel and takes the mean of the two.
float facsMouthZone = (1.0 - smoothstep(22.0, 30.0, vFacsLidFrame.x + 28.4)) * smoothstep(-88.0, -82.0, vFacsLidFrame.y) * (1.0 - smoothstep(-52.0, -46.0, vFacsLidFrame.y));
vec3 facsTwin = texture2D(map, vec2(1.0 - vMapUv.x, vMapUv.y), facsBlur).rgb * diffuse;
// Not on the vermilion: it is one projected photograph and has no step.
diffuseColor.rgb = mix(diffuseColor.rgb, 0.5 * (diffuseColor.rgb + facsTwin), facsMouthZone * (1.0 - vFacsCavity) * (1.0 - vFacsLip));
#endif
float facsLipLuma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
// Gentle: the photo-sourced lip texture already carries the reference's muted pink; x0.60 turned it lilac-grey.
vec3 facsLipAlbedo = mix(vec3(facsLipLuma), diffuseColor.rgb, 0.74) * 1.05;
// The source photo contains dark purple lipstick/shadow pixels. Desaturation
// alone preserves that baked darkness; recover a warm tissue albedo before
// letting the scene lights provide the actual lip shading.
facsLipAlbedo.b = min(facsLipAlbedo.b, facsLipAlbedo.g * 0.92);
facsLipAlbedo *= max(1.0, 0.16 / max(dot(facsLipAlbedo, vec3(0.2126, 0.7152, 0.0722)), 0.001));
// Keep lower and upper lip values natural so the vermilion border merges organically with skin.
facsLipAlbedo *= mix(1.0, 0.92, vFacsLipLower);
// Creases keep their contrast in the shade too: the bump alone only shows them on the lit side.
facsLipAlbedo *= 1.0 + 0.25 * facsLipCrease;
float facsLipL = max(dot(facsLipAlbedo, vec3(0.2126, 0.7152, 0.0722)), 1e-3);
vec3 facsLipHue = mix(vec3(2.05, 0.76, 0.62), vec3(2.1, 0.74, 0.70), vFacsLipLower);
facsLipAlbedo = mix(facsLipAlbedo / facsLipL, facsLipHue, 0.26) * mix(1.16 * mix(facsLipL, 0.25, 0.5), facsLipL, vFacsLipLower);
float facsLipMax = max(facsLipAlbedo.r, max(facsLipAlbedo.g, facsLipAlbedo.b)), facsLipMin = min(facsLipAlbedo.r, min(facsLipAlbedo.g, facsLipAlbedo.b));
float facsLipSat = (facsLipMax - facsLipMin) / max(facsLipMax, 1e-3);
facsLipAlbedo = mix(vec3(dot(facsLipAlbedo, vec3(0.2126, 0.7152, 0.0722))), facsLipAlbedo, min(1.0, 0.56 / max(facsLipSat, 1e-3)));
float facsLipFeather = facsLipAnat.x;
diffuseColor.rgb = mix(diffuseColor.rgb, facsLipAlbedo, 0.10 * facsLipFeather);
vec3 facsTargetLip = mix(vec3(0.36, 0.145, 0.115), vec3(0.41, 0.165, 0.130), facsLipAnat.y);
#ifdef USE_MAP
// Symmetrized blotch-free macroscopic base (no forehead orange blotch, no hairline halo) + full RGB <3.2mm photo skin grain
// + cellular pinpoint follicular pore micro-shadows & multi-chromophore mottling.
vec3 facsCanonSkin = 0.5 * (textureLod(map, vec2(0.35, 0.52), 6.0).rgb + textureLod(map, vec2(0.65, 0.52), 6.0).rgb) * diffuse * vec3(0.95, 0.94, 0.93);
float facsCanonL = max(dot(facsCanonSkin, vec3(0.2126, 0.7152, 0.0722)), 1e-3);
vec3 facsFineMip = textureLod(map, vMapUv, 3.0).rgb * diffuse;
vec3 facsMedMip = textureLod(map, vMapUv, 4.8).rgb * diffuse;
vec3 facsTwinMedMip = textureLod(map, vec2(1.0 - vMapUv.x, vMapUv.y), 4.8).rgb * diffuse;
float facsLFine = max(dot(facsFineMip, vec3(0.2126, 0.7152, 0.0722)), 1e-3);
float facsLMed = max(dot(facsMedMip, vec3(0.2126, 0.7152, 0.0722)), 1e-3);
float facsNoEdge = 1.0 - smoothstep(0.14, 0.34, abs(log(facsLFine / facsLMed)));
vec3 facsRgbMicro = mix(vec3(1.0), clamp(diffuseColor.rgb / max(facsFineMip, vec3(0.055)), vec3(0.88), vec3(1.07)), 0.80 * facsNoEdge);
vec3 facsSymMed = 0.5 * (facsMedMip + facsTwinMedMip);
float facsSymMedL = max(dot(facsSymMed, vec3(0.2126, 0.7152, 0.0722)), 0.045);
float facsAnatDepth = clamp(pow(facsSymMedL / facsCanonL, 0.34), 0.84, 1.04);
vec3 facsSymChroma = mix(facsCanonSkin / facsCanonL, facsSymMed / facsSymMedL, 0.30);
float facsBxCur = vFacsLidFrame.x + 28.4, facsByCur = vFacsLidFrame.y;
float facsArchCur = 14.8 + 2.6 * sin(clamp((facsBxCur - 12.0) / 34.0, 0.0, 1.0) * 3.14159);
float facsBrowSmooth = smoothstep(8.0, 13.0, facsBxCur) * (1.0 - smoothstep(46.0, 54.0, facsBxCur))
  * exp(-pow((facsByCur - facsArchCur) / 3.3, 2.0));
float facsSkinBaseMask = (1.0 - facsLipAnat.x) * (1.0 - vFacsMasks.z) * (1.0 - vFacsScalp.x) * (1.0 - vFacsCavity);
float facsDeLightWeight = 0.82 * facsSkinBaseMask * (1.0 - 0.82 * facsBrowSmooth);
vec3 facsDeLightedSkin = facsSymChroma * (facsCanonL * facsAnatDepth) * facsRgbMicro;
diffuseColor.rgb = mix(diffuseColor.rgb, facsDeLightedSkin, facsDeLightWeight);
diffuseColor.rgb *= 1.0 + 0.38 * facsLocalGrain * (facsRgbMicro - vec3(1.0));

vec4 facsColorZones = facsSkinZones();
float facsSebMap = facsSebaceousMap();
vec4 facsCellPore = facsCellularSkin(facsSebMap, facsStretch);
// Subtle subsurface melanin & capillary micro-mottling (1.5-3.5 mm organic variation) + pinpoint follicular pore-pit AO.
float facsMottleMel = facsMesoPores(0.65).z;
float facsMottleHem = facsPores(0.45).z;
vec3 facsChromophore = mix(vec3(1.0), vec3(0.962, 0.935, 0.912), 0.30 * max(0.0, -facsMottleMel))
  * mix(vec3(1.0), vec3(1.028, 0.980, 0.976), 0.28 * max(0.0, facsMottleHem));
diffuseColor.rgb *= mix(vec3(1.0), facsChromophore, facsSkinBaseMask * (1.0 - 0.6 * facsBrowSmooth));
diffuseColor.rgb *= facsSubdermalTint(facsSkinBaseMask * (1.0 - 0.7 * facsBrowSmooth), mix(facsActivity.w, facsActivity.z, facsSideL), mix(facsActivity.y, facsActivity.x, facsSideL));
float facsPoreOcc = clamp(facsCellPore.z * (0.045 + 0.068 * facsSebMap + 0.025 * facsColorZones.x), 0.0, 0.115);
diffuseColor.rgb *= mix(vec3(1.0), vec3(1.0 - facsPoreOcc, 1.0 - 1.15 * facsPoreOcc, 1.0 - 1.22 * facsPoreOcc), facsSkinBaseMask);

// Natural unpainted bare-skin vermilion anchored to facsCanonSkin, with subtle mucosal tissue grain & radial sulci.
float facsBelly = exp(-pow((facsLipLowerT - 0.44) / 0.34, 2.0));
vec3 facsUpperInner = facsCanonSkin * vec3(0.70, 0.415, 0.425);
vec3 facsUpperBody = facsCanonSkin * vec3(0.78, 0.480, 0.490);
vec3 facsUpperRim = facsCanonSkin * vec3(0.95, 0.79, 0.78);
vec3 facsUpperCol = mix(facsUpperInner, mix(facsUpperBody, facsUpperRim, 0.42 * smoothstep(0.64, 1.0, facsLipUpperT)), smoothstep(0.0, 0.52, facsLipUpperT));
vec3 facsLowerRim = facsCanonSkin * vec3(0.96, 0.81, 0.80);
vec3 facsLowerInner = facsCanonSkin * vec3(0.73, 0.435, 0.445);
vec3 facsLowerBelly = facsCanonSkin * vec3(0.84, 0.525, 0.535);
vec3 facsLowerMid = mix(facsLowerInner, facsLowerBelly, facsBelly);
vec3 facsLowerCol = mix(facsLowerRim, facsLowerMid, smoothstep(0.0, 0.28, facsLipLowerT));
facsTargetLip = mix(facsUpperCol, facsLowerCol, facsLipAnat.y);
facsTargetLip *= mix(1.0, 0.91, smoothstep(13.0, 23.0, facsLipAxCur));
facsTargetLip *= 1.0 + 0.028 * facsPores(1.35).z;
facsTargetLip *= mix(vec3(1.0), vec3(0.89, 0.81, 0.80), 0.42 * facsSulci.y);
#endif
diffuseColor.rgb = mix(diffuseColor.rgb, facsTargetLip, 0.92 * facsLipFeather * (1.0 - vFacsCavity));
diffuseColor.rgb *= 1.0 + 0.032 * facsLipAnat.z * (1.0 - facsLipFeather) * (1.0 - vFacsCavity);
diffuseColor.rgb *= mix(vec3(1.0), vec3(0.76, 0.62, 0.60), facsLipAnat.w * (1.0 - vFacsCavity));
// Closing eye, lateral canthus: the lower lid's rim rises into view carrying the open eye's sclera and conjunctiva
// texels (near white, lit lavender-pink). With the eye closed it takes the albedo of the lid skin 3 mm below it (the
// texture step for 1 mm of object height from screen derivatives), a little darker, as the shaded corner it is.
float facsShut = vFacsMasks.y * (vFacsObj.x >= 0.0 ? facsClosure.x : facsClosure.y);
#ifdef USE_MAP
vec2 facsGy = vec2(dFdx(vFacsObj.y), dFdy(vFacsObj.y));
vec2 facsUvPerY = (dFdx(vMapUv) * facsGy.x + dFdy(vMapUv) * facsGy.y) / max(dot(facsGy, facsGy), 1e-12);
vec3 facsBelow = mix(texture2D(map, vMapUv - facsUvPerY * 0.003, 1.0).rgb * diffuse, facsCanonSkin, 0.82);
vec3 facsTint = facsBelow * 0.88;
#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
facsTint *= vColor.rgb;
#endif
diffuseColor.rgb = mix(diffuseColor.rgb, facsTint, facsShut);
// Lid margins (skin within about 1 mm of the lash roots). Upper: the lash line, a dark brown the sparse lash tubes
// alone do not draw at portrait scale. Lower: the rim's projected pink conjunctiva returns to a muted skin tone with
// a faint lash line.
float facsRimLuma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(1.0, 0.84, 0.76) * facsRimLuma * 0.86, facsCanonSkin * 0.90, 0.65), 0.72 * vFacsLashLine.y);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.03, 0.025), 0.8 * vFacsLashLine.x);
// Scalp and hairline: heal painted fringe into clean forehead skin and feather softly into hair roots.
vec3 facsSkin = mix(texture2D(map, vMapUv - facsUvPerY * 0.012, 4.0).rgb * diffuse, facsSymChroma * (facsCanonL * facsAnatDepth), 0.88);
float facsOff = abs(log(max(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)), 1e-3) / max(dot(facsSkin, vec3(0.2126, 0.7152, 0.0722)), 1e-3)));
float facsPaint = smoothstep(0.08, 0.34, facsOff) * vFacsScalp.y * (1.0 - vFacsScalp.x);
diffuseColor.rgb = mix(mix(diffuseColor.rgb, facsSkin, facsPaint), mix(facsSkin * 0.15, vec3(0.014, 0.011, 0.009), 0.92), vFacsScalp.x);
diffuseColor.rgb *= 1.0 - 0.3 * vFacsScalp.y * (1.0 - vFacsScalp.x);
diffuseColor.rgb /= 1.0 - 0.25 * vFacsScalp.y * (1.0 - vFacsScalp.x);
#endif`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, mix(0.62, 0.72, vFacsLipLower), vFacsLip); // satin-matte vermilion, as in the reference
roughnessFactor = clamp(roughnessFactor - (0.12 * facsLipCrease + 0.04) * facsLipOn, 0.3, 0.9); // ridges catch a soft sheen
// Pore-scale micro-highlight variation, same density at every view angle.
roughnessFactor = clamp(roughnessFactor * (1.0 + 0.2 * facsPores(1.0).z * (1.0 - vFacsLip)), 0.3, 0.9);
// Zonal finish: a soft sebum sheen on the nose, mid forehead, cheekbone and lower-lid rim; matte jaw and lower cheek.
vec4 facsZone = facsSkinZones();
roughnessFactor = clamp(roughnessFactor - (0.14 * facsZone.z + 0.1 * vFacsLashLine.y - 0.07 * facsZone.w) * (1.0 - vFacsLip), 0.3, 0.9);
float facsSebSpec = facsSebaceousMap();
vec4 facsCellSpec = facsCellularSkin(facsSebSpec, facsStretch);
float facsPitMask = facsCellSpec.z * (1.0 - facsLipAnat.x);
float facsRidgeMask = facsCellSpec.w * (1.0 - facsLipAnat.x);
// Matte inside pinpoint follicular pits, silky satin epidermal cristae micro-sheen on surrounding cell cushions (never oily).
roughnessFactor = clamp(roughnessFactor + 0.24 * facsPitMask * (0.45 + 0.55 * facsSebSpec) - 0.085 * facsRidgeMask * (0.35 + 0.55 * facsZone.z + 0.25 * facsSebSpec), 0.37, 0.92);
roughnessFactor = mix(roughnessFactor, max(roughnessFactor, 0.67), 0.65 * facsLocalGrain);
// Closed lid: line crests a little glossier, troughs and the crease a little duller (+-0.04).
roughnessFactor = clamp(roughnessFactor - 0.04 * facsRelief.y * facsLidOn, 0.3, 0.9);
roughnessFactor = mix(roughnessFactor, 0.75, facsShut); // the shut corner is dry skin, not wet rim
float facsBellySpecEnv = exp(-pow((facsLipLowerT - 0.42) / 0.24, 2.0));
float facsLowerCenterGlow = facsLipAnat.y * facsLipAnat.x * facsBellySpecEnv * (1.0 - smoothstep(9.0, 20.0, facsLipAxCur));
roughnessFactor = clamp(roughnessFactor - 0.14 * facsLowerCenterGlow, 0.30, 0.9);
roughnessFactor = mix(roughnessFactor, clamp(mix(0.52, 0.43, facsLipAnat.y * facsBellySpecEnv) + 0.10 * facsSulci.y, 0.36, 0.68), facsLipAnat.x);
roughnessFactor = clamp(roughnessFactor - 0.05 * facsLipAnat.z * (1.0 - facsLipAnat.x), 0.3, 0.9);`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
material.clearcoat = mix(material.clearcoat * (0.76 + 0.44 * facsZone.z + 0.26 * facsRidgeMask) * (1.0 - 0.88 * facsPitMask), mix(0.030, 0.088, facsLowerCenterGlow) * (1.0 - 0.55 * facsSulci.y), facsLipAnat.x);
#endif`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
// Derivative tangent frame follows the final posed surface, including jaw arcs.
vec3 facsQx = dFdx(-vViewPosition), facsQy = dFdy(-vViewPosition);
vec2 facsUx = dFdx(vFacsUv), facsUy = dFdy(vFacsUv);
vec3 facsT = facsQx * facsUy.y - facsQy * facsUx.y;
vec3 facsB = -facsQx * facsUy.x + facsQy * facsUx.x;
facsT *= inversesqrt(max(dot(facsT, facsT), 1e-12));
facsB *= inversesqrt(max(dot(facsB, facsB), 1e-12));
float facsCompression = clamp(dot(vFacsMuscle, facsActivity), 0.0, 1.0);
// The added nose and cheek grain stays attached to the skin during expression changes.
vec3 facsGrainSurface = mix(vFacsObj, vFacsRest, facsLocalGrain);
vec3 facsDetailN = facsPoresAt(facsGrainSurface, 1.0 + 0.2 * facsCompression + 0.8 * facsZone.y);
facsDetailN *= 0.72 * (1.0 - 0.8 * facsLipAnat.x) * (1.0 + 0.25 * facsLocalGrain);
// Pore grain: 0.20 at rest (0.10 read as smooth CG skin beside the reference's pores), not on the vermilion.
normal = normalize(normal + (facsT * facsDetailN.x + facsB * facsDetailN.y) * (mix(0.20 * (1.0 + 0.7 * facsZone.x - 0.5 * facsZone.y), 0.05, vFacsLip) + 0.65 * facsCompression));
// Anatomically zoned pinpoint cellular sebaceous ostia + sulci cutis diamond skin-cell 3D normal micro-relief.
float facsCellGain = (0.24 + 0.44 * facsSebSpec + 0.14 * facsZone.x - 0.12 * facsZone.y) * (1.0 - 0.90 * facsLipAnat.x) * (1.0 - vFacsMasks.z) * (1.0 - vFacsScalp.x) * (1.0 - vFacsCavity);
normal = normalize(normal + (facsT * facsCellSpec.x + facsB * facsCellSpec.y) * facsCellGain);
// Closed-lid micro-relief as a bump (screen derivatives of its height, in metres) on the posed surface.
vec2 facsDh = (vec2(dFdx(facsRelief.x), dFdy(facsRelief.x)) * facsLidOn + vec2(dFdx(facsExpr.x), dFdy(facsExpr.x)) + vec2(dFdx(facsLipCrease), dFdy(facsLipCrease)) * 0.015 * facsLipOn) * 0.001;
facsDh += vec2(dFdx(facsExprExtra.x), dFdy(facsExprExtra.x)) * 0.001;
// Analytic per-pixel vermilion pillow normal contour (zero dFdx/dFdy quad artifacts): rounds off the flat upper-lower shelf smoothly.
float facsPillowLat = 1.0 - smoothstep(14.0, 22.5, facsLipAxCur);
float facsLowerTiltY = (0.24 * sin(3.14159 * clamp(facsLipLowerT / 0.50, 0.0, 1.0))
  - 0.38 * sin(3.14159 * clamp((facsLipLowerT - 0.44) / 0.56, 0.0, 1.0))) * facsLipAnat.y;
float facsUpperTiltY = (0.14 * sin(3.14159 * clamp(facsLipUpperT / 0.55, 0.0, 1.0))
  - 0.10 * sin(3.14159 * clamp((facsLipUpperT - 0.50) / 0.50, 0.0, 1.0))) * (1.0 - facsLipAnat.y);
vec3 facsUpView = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
normal = normalize(normal + facsUpView * (facsLowerTiltY + facsUpperTiltY) * facsLipAnat.x * facsPillowLat);
float facsLipSurfH = facsSulci.x * facsLipAnat.x + 0.026 * facsLipAnat.z * (1.0 - 0.5 * facsLipAnat.x);
facsDh += vec2(dFdx(facsLipSurfH), dFdy(facsLipSurfH)) * 0.001;
vec3 facsR1 = cross(facsQy, normal), facsR2 = cross(normal, facsQx);
float facsDet = dot(facsQx, facsR1);
normal = normalize(abs(facsDet) * normal - sign(facsDet) * (facsDh.x * facsR1 + facsDh.y * facsR2));`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
// Gentle thin-tissue & terminator wrap without harsh red/orange edge banding.
#if NUM_DIR_LIGHTS > 0
for (int facsLight = 0; facsLight < NUM_DIR_LIGHTS; facsLight++) {
  float facsNdotL = dot(normal, directionalLights[facsLight].direction);
  float facsBack = pow(max(0.0, -facsNdotL), 2.0);
  float facsWrap = max(0.0, (facsNdotL + 0.35) / 1.35) - max(0.0, facsNdotL);
  reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.0, 0.42, 0.30)
    * directionalLights[facsLight].color * vFacsThin * 0.055 * (facsBack + 0.4 * facsWrap);
  float facsBleed = max(0.0, (facsNdotL + 0.5) / 1.5) - max(0.0, facsNdotL);
  reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.0, 0.62, 0.50) * directionalLights[facsLight].color * 0.032 * facsBleed * (1.0 - facsLipAnat.x);
  float facsTermBand = exp(-pow(abs((facsNdotL - 0.04) / 0.22), 2.0));
  reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.0, 0.55, 0.42) * directionalLights[facsLight].color * 0.02 * facsTermBand * (1.0 - facsLipAnat.x) * (1.0 - vFacsMasks.z);
}
#endif
// Warm, bounded diffuse fill only in shadowed exterior tissue. Oral darkness
// is handled separately, and no black/grey AO multiplier touches the skin.
float facsLit = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.2126, 0.7152, 0.0722));
float facsShadow = 1.0 - smoothstep(0.02, 0.16, facsLit);
reflectedLight.indirectDiffuse += vec3(0.12, 0.05, 0.03) * 0.20 * facsShadow * (1.0 - vFacsCavity);
// Nostril interior (the vestibule walls the opening hides): deep shadow, no sheen, so no lit ledge shows in the hole.
reflectedLight.directDiffuse *= mix(1.0, 0.06, vFacsMasks.z); reflectedLight.indirectDiffuse *= mix(1.0, 0.06, vFacsMasks.z);
reflectedLight.directSpecular *= 1.0 - vFacsMasks.z; reflectedLight.indirectSpecular *= 1.0 - vFacsMasks.z;
float facsUpperLip = facsLipAnat.x * (1.0 - facsLipAnat.y);
float facsLipLight = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.2126, 0.7152, 0.0722));
float facsLipGain = mix(1.0, 0.47 * dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)) / max(facsLipLight, 1e-4), 0.22 * facsUpperLip);
reflectedLight.directDiffuse *= facsLipGain; reflectedLight.indirectDiffuse *= facsLipGain;
// Gentle upper-lip overhang contact occlusion on the inner lower-lip mucosal rim, paired with facsLowerPillowH normal rounding.
float facsOverhangOcc = facsLipAnat.x * facsLipAnat.y
  * smoothstep(0.58, 0.98, facsLipLowerT)
  * (1.0 - smoothstep(18.5, 24.2, facsLipAxCur))
  * (1.0 - smoothstep(1.08, 1.45, facsStretch))
  * (1.0 - vFacsCavity);
reflectedLight.directDiffuse *= mix(vec3(1.0), vec3(0.68, 0.60, 0.59), facsOverhangOcc);
reflectedLight.indirectDiffuse *= mix(vec3(1.0), vec3(0.78, 0.70, 0.69), facsOverhangOcc);
// Lips, lid margins and the scalp under hair carry no sheen (the reference's lips are matte; a lash line is not skin;
// a lit scalp showed between the front strands as a pale patch).
float facsMatte = max(max(mix(0.45, 0.75, vFacsLipLower) * vFacsLip, vFacsScalp.x), vFacsLashLine.x);
reflectedLight.directSpecular *= 1.0 - facsMatte; reflectedLight.indirectSpecular *= 1.0 - facsMatte;
reflectedLight.directSpecular *= 1.0 - 0.92 * facsOverhangOcc;
reflectedLight.indirectSpecular *= 1.0 - 0.82 * facsOverhangOcc;
float facsLipPillowSpec = facsLipAnat.x * mix(0.20, 1.0, facsLipAnat.y * facsBellySpecEnv) * (1.0 - 0.6 * facsSulci.y) * (1.0 - smoothstep(10.0, 21.0, facsLipAxCur));
reflectedLight.directSpecular *= 1.0 + 1.35 * facsLipPillowSpec;
reflectedLight.indirectSpecular *= 1.0 + 0.80 * facsLipPillowSpec;
#ifdef USE_CLEARCOAT
clearcoatSpecularDirect *= 1.0 - vFacsScalp.x; clearcoatSpecularIndirect *= 1.0 - vFacsScalp.x;
#endif
// Expression creases (glabella, nasal bridge, alar groove, lower-lid roll, marionette) shade themselves with their AU.
reflectedLight.directDiffuse *= 1.0 - facsExpr.y; reflectedLight.indirectDiffuse *= 1.0 - 1.2 * facsExpr.y;
reflectedLight.directDiffuse *= 1.0 - facsExprExtra.y; reflectedLight.indirectDiffuse *= 1.0 - 1.15 * facsExprExtra.y;
// Smiling: the nasolabial sulcus shades itself (up to 25 % direct, 35 % ambient) with that side's AU12.
float facsFoldShade = vFacsMasks.w * (vFacsObj.x >= 0.0 ? facsActivity.x : facsActivity.y);
reflectedLight.directDiffuse *= 1.0 - 0.25 * facsFoldShade; reflectedLight.indirectDiffuse *= 1.0 - 0.35 * facsFoldShade;
// Velvety vellus peach-fuzz Fresnel sheen along lit cheek, jaw and ear silhouettes.
float facsVellusRim = pow(max(1e-4, 1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0)), 3.6);
float facsVellusMask = (1.0 - vFacsScalp.x) * (1.0 - vFacsLashLine.x) * (1.0 - vFacsLip) * (1.0 - vFacsMasks.z) * (1.0 - vFacsCavity);
reflectedLight.indirectSpecular += vec3(0.036, 0.032, 0.028) * facsVellusRim * facsVellusMask * clamp(facsLit * 2.5 + 0.2, 0.0, 1.0);
${CAVITY_RESPONSE}`,
      );
    shader.fragmentShader = shader.fragmentShader.replace(
      'varying vec2 vFacsUv;',
      'varying vec2 vFacsUv;\nvarying float vFacsCavity;\nvarying float vFacsDepth;',
    );
  };
}

/** Nostril interior, 0..1 per vertex (semantic coordinates, mm, the side folded onto +x): inside an ellipsoid around
 * the nasal vestibule (fitted to the vertices that ray-traced occlusion finds more than 60 % hidden: centre (6.8,
 * -42.2, 25.8), 3 standard deviations) and facing its axis or its centre, which keeps the outer alar rim beside it
 * out. (Facing the axis alone missed the lateral back wall and the sill, which face the centre from below the axis
 * and showed as a lit ledge in the hole.) */
export function nostrilInterior(
  p: BufferAttribute | InterleavedBufferAttribute,
  normals: BufferAttribute | InterleavedBufferAttribute,
  i: number,
): number {
  const side = Math.sign(p.getX(i)) || 1,
    x = Math.abs(p.getX(i)) * 1000 - 6.8,
    y = p.getY(i) * 1000 + 42.2,
    z = p.getZ(i) * 1000 - 25.8;
  const q = Math.hypot(x / 7.2, y / 6.3, z / 9.3),
    inside = 1 - smoothRange(0.7, 1, q);
  if (inside <= 0) return 0;
  const along = -0.51 * x + 0.3 * y + 0.81 * z,
    tx = -0.51 * along - x,
    ty = 0.3 * along - y,
    tz = 0.81 * along - z,
    t = Math.hypot(tx, ty, tz) || 1;
  const nl = Math.hypot(normals.getX(i), normals.getY(i), normals.getZ(i)) || 1,
    nx = (normals.getX(i) * side) / nl,
    ny = normals.getY(i) / nl,
    nz = normals.getZ(i) / nl;
  const facing = Math.max(
    (nx * tx + ny * ty + nz * tz) / t,
    -(nx * x + ny * y + nz * z) / (Math.hypot(x, y, z) || 1),
  );
  return inside * Math.max(0, Math.min(1, (facing - 0.05) / 0.3));
}

/** Per head vertex: (x) how much real hair covers it, from the strand roots and first segments (Gaussian, 2 mm) or
 * from strand shafts lying within 3 mm over it (the forelock drapes over skin in front of its roots, which showed
 * through as a pale patch), and (y) the zone around the hair (4 mm), where the photo's scalp paint runs past the
 * roots. 0 without strands. */
function hairCoverage(
  scene: Object3D,
  head: Mesh,
  position: BufferAttribute | InterleavedBufferAttribute,
): Float32Array {
  const out = new Float32Array(position.count * 2);
  let strands: Mesh | undefined;
  scene.traverse((o) => {
    if (!strands && o instanceof Mesh && o.name.includes('Strands')) strands = o;
  });
  if (!strands) return out;
  scene.updateMatrixWorld(true);
  const sp = strands.geometry.getAttribute('position'),
    su = strands.geometry.getAttribute('uv'),
    v = new Vector3();
  const toHead = head.matrixWorld.clone().invert().multiply(strands.matrixWorld);
  const CELL = 0.004,
    grid = new Map<number, number[]>(),
    key = (x: number, y: number, z: number) => ((x + 512) * 1024 + y + 512) * 1024 + z + 512;
  const pts: number[] = [];
  // Strands are tubes of 4-vertex rings, 6 rings root (uv.x 0) to tip: the first two rings mark where hair grows
  // (stored with 1), the rest are shaft (0).
  for (let i = 0; i < sp.count; i += 4) {
    v.fromBufferAttribute(sp, i).applyMatrix4(toHead);
    const k = key(Math.floor(v.x / CELL), Math.floor(v.y / CELL), Math.floor(v.z / CELL));
    let list = grid.get(k);
    if (!list) grid.set(k, (list = []));
    list.push(pts.length);
    pts.push(v.x, v.y, v.z, su && su.getX(i) > 0.21 ? 0 : 1);
  }
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i),
      gx = Math.floor(x / CELL),
      gy = Math.floor(y / CELL),
      gz = Math.floor(z / CELL);
    let near = 0,
      wide = 0,
      over = 0,
      minRootD2 = Infinity;
    for (let a = -3; a <= 3; a++)
      for (let b = -3; b <= 3; b++)
        for (let c = -3; c <= 3; c++)
          for (const j of grid.get(key(gx + a, gy + b, gz + c)) ?? []) {
            const d2 = (pts[j]! - x) ** 2 + (pts[j + 1]! - y) ** 2 + (pts[j + 2]! - z) ** 2;
            if (d2 > 144e-6) continue;
            if (!pts[j + 3]) {
              if (d2 < 6e-6) over += Math.exp(-d2 / 2.5e-6);
              continue;
            }
            wide += Math.exp(-d2 / 32e-6);
            if (d2 < minRootD2) minRootD2 = d2;
            if (d2 < 16e-6) near += Math.exp(-d2 / 5e-6);
          }
    const underRoot = 1 - smoothRange(0.0018, 0.0034, Math.sqrt(minRootD2));
    out[i * 2] = Math.max(
      smoothRange(1.8, 7.5, near) * underRoot,
      0.85 * smoothRange(2.2, 8.5, over) * underRoot,
    );
    out[i * 2 + 1] = smoothRange(1, 8, wide);
  }
  return out;
}

/** Iris detail on the eye material, in mm about the corneal apex (the eyeball's most forward vertex; the pattern is in
 * the eye's own space and turns with the gaze): radial stroma fibres (60 and 23 per turn, each faded below 3 px per
 * period), an amber collarette round the pupil and a dark limbal ring. Pupil (under 1.9 mm) and sclera are untouched. */
function irisShader(material: MeshPhysicalMaterial, geometry: BufferGeometry): void {
  const p = geometry.getAttribute('position'),
    apex = new Vector2();
  let front = -Infinity,
    cap = 0;
  for (let i = 0; i < p.count; i++) front = Math.max(front, p.getZ(i));
  // Centroid of the corneal cap (the front 0.6 mm), steadier than its single foremost vertex.
  for (let i = 0; i < p.count; i++)
    if (p.getZ(i) > front - 0.0006) {
      apex.x += p.getX(i);
      apex.y += p.getY(i);
      cap++;
    }
  apex.divideScalar(Math.max(cap, 1));
  material.customProgramCacheKey = () => 'facs-eye-v2-portrait-realism';
  material.onBeforeCompile = (shader) => {
    shader.uniforms['facsIris'] = { value: apex };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec2 facsIris;
varying vec2 vFacsIris;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vFacsIris = (position.xy - facsIris) * 1000.0;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec2 vFacsIris;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float facsR = length(vFacsIris), facsA = atan(vFacsIris.y, vFacsIris.x), facsFoot = max(fwidth(facsR), 1e-3);
// Only on the iris's own dark texels: the apex is not exactly the iris centre, and the sclera must stay clean.
float facsIrisOn = smoothstep(1.9, 2.4, facsR) * (1.0 - smoothstep(5.4, 6.0, facsR)) * (1.0 - smoothstep(0.1, 0.22, dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))));
float facsFibre = 0.55 * sin(facsA * 60.0 + 2.5 * sin(facsR * 1.9)) * smoothstep(1.5, 3.0, 6.2832 * facsR / 60.0 / facsFoot)
  + 0.45 * sin(facsA * 23.0 + 1.7 * sin(facsR * 1.1 + 1.0)) * smoothstep(1.5, 3.0, 6.2832 * facsR / 23.0 / facsFoot);
diffuseColor.rgb *= mix(1.0, 1.45 * (1.0 + 0.4 * facsFibre), facsIrisOn);
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.55, 1.05, 0.6), facsIrisOn * exp(-pow((facsR - 3.0) / 1.3, 2.0)));
diffuseColor.rgb *= mix(1.0, 1.28, facsIrisOn * smoothstep(1.9, 3.8, facsR) * (1.0 - smoothstep(4.6, 5.4, facsR)));
diffuseColor.rgb *= 1.0 - 0.55 * smoothstep(4.5, 5.4, facsR) * facsIrisOn;
// Natural sclera whiteness recovery & faint corner vascular warmth + gentle upper-eyelid socket gradient.
float facsSclera = smoothstep(5.6, 6.6, facsR);
diffuseColor.rgb *= mix(1.0, 1.52, facsSclera);
diffuseColor.rgb *= mix(vec3(1.0), vec3(1.06, 0.94, 0.92), smoothstep(9.2, 12.0, facsR) * facsSclera);
diffuseColor.rgb *= 1.0 - 0.16 * smoothstep(1.2, 5.4, vFacsIris.y);`,
      );
  };
}

/** Per head vertex: how close it lies to the lash roots of the upper (x) and the lower (y) lid: 1 within 0.5 mm, 0
 * from 1.3 mm. Lash tubes are 3-vertex rings, 5 rings root to tip; a lash that rises from root to tip is an upper
 * one. 0 without a lash mesh. */
export function lashLine(
  scene: Object3D,
  head: Mesh,
  position: BufferAttribute | InterleavedBufferAttribute,
): Float32Array {
  const out = new Float32Array(position.count * 2);
  let lashes: Mesh | undefined;
  scene.traverse((o) => {
    if (!lashes && o instanceof Mesh && o.name.includes('Eyelashes')) lashes = o;
  });
  if (!lashes) return out;
  scene.updateMatrixWorld(true);
  const lp = lashes.geometry.getAttribute('position'),
    toHead = head.matrixWorld.clone().invert().multiply(lashes.matrixWorld),
    root = new Vector3(),
    tip = new Vector3();
  const roots: number[] = [],
    box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 14 < lp.count; i += 15) {
    root.fromBufferAttribute(lp, i).applyMatrix4(toHead);
    tip.fromBufferAttribute(lp, i + 12).applyMatrix4(toHead);
    roots.push(root.x, root.y, root.z, tip.y > root.y ? 0 : 1);
    for (let k = 0; k < 3; k++) {
      box[k] = Math.min(box[k]!, root.getComponent(k) - 0.002);
      box[k + 3] = Math.max(box[k + 3]!, root.getComponent(k) + 0.002);
    }
  }
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i);
    if (x < box[0]! || y < box[1]! || z < box[2]! || x > box[3]! || y > box[4]! || z > box[5]!)
      continue;
    const near = [Infinity, Infinity];
    for (let j = 0; j < roots.length; j += 4) {
      const d2 = (roots[j]! - x) ** 2 + (roots[j + 1]! - y) ** 2 + (roots[j + 2]! - z) ** 2,
        lid = roots[j + 3]!;
      if (d2 < near[lid]!) near[lid] = d2;
    }
    out[i * 2] = 1 - smoothRange(0.0005, 0.0013, Math.sqrt(near[0]!));
    out[i * 2 + 1] = 1 - smoothRange(0.0005, 0.0013, Math.sqrt(near[1]!));
  }
  return out;
}

export function updateSkinActivity(
  materials: Material | Material[],
  aus: Readonly<Record<string, AUSides>>,
): void {
  // Teeth: lit for a dropped jaw, shaded behind lips that are only parted.
  const level = (au: string) => Math.max(aus[au]?.left ?? 0, aus[au]?.right ?? 0);
  // The lower arch and the full enamel light come back with the jaw alone (full from 15 % of AU26 or AU27).
  const jawDrop = Math.max(level('AU26'), level('AU27'));
  setOralAperture(materials, jawDrop + 0.25 * level('AU25'), jawDrop);
  for (const material of Array.isArray(materials) ? materials : [materials]) {
    activity
      .get(material)
      ?.set(
        aus['AU12']?.left ?? 0,
        aus['AU12']?.right ?? 0,
        aus['AU6']?.left ?? 0,
        aus['AU6']?.right ?? 0,
      );
    // Eye closure per side (left = +x): the strongest of AU43, AU45, AU46.
    const shut = (side: 'left' | 'right') =>
      Math.min(
        1,
        Math.max(aus['AU43']?.[side] ?? 0, aus['AU45']?.[side] ?? 0, aus['AU46']?.[side] ?? 0),
      );
    closure.get(material)?.set(shut('left'), shut('right'));
    const both = (au: string) => Math.max(aus[au]?.left ?? 0, aus[au]?.right ?? 0);
    activity2
      .get(material)
      ?.set(both('AU4'), both('AU9'), aus['AU15']?.left ?? 0, aus['AU15']?.right ?? 0);
    activity3
      .get(material)
      ?.set(
        both('AU1'),
        both('AU2'),
        both('AU17'),
        Math.min(1, Math.max(both('AU18'), both('AU22'), both('AU23'))),
      );
    activity4
      .get(material)
      ?.set(aus['AU7']?.left ?? 0, aus['AU7']?.right ?? 0, both('AU10'), both('AU14'));
  }
}

function physical(source: MeshStandardMaterial): MeshPhysicalMaterial {
  const result = new MeshPhysicalMaterial();
  // Copy common PBR maps without copying undefined Physical-only properties.
  MeshStandardMaterial.prototype.copy.call(result, source);
  return result;
}

/** Owns only added materials/geometry/detail texture. Source resources keep their loader owner. */
export function configurePortraitMaterials(
  scene: Object3D,
  eyeReflection: Texture | null,
): () => void {
  const detail = createSkinDetailNormal(),
    releases: (() => void)[] = [];
  scene.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    object.castShadow =
      object.name === 'Head' ||
      object.name === 'GEO-Teeth' ||
      object.name.includes('Hair') ||
      object.name.includes('Strands');
    object.receiveShadow = object.name === 'Head' || object.name === 'GEO-Teeth';
    const original = object.material;
    if (object.name === 'Head' && original instanceof MeshStandardMaterial) {
      const skin = physical(original);
      skin.name = 'FACS Skin';
      skin.roughness = PORTRAIT_SKIN.roughness;
      skin.metalness = 0;
      skin.roughnessMap = null;
      skin.aoMap = null;
      skin.aoMapIntensity = 0;
      skin.normalMap = null; // Avoid baked JPEG cheek contour ripples; procedural micro-relief handles surface detail cleanly.
      skin.clearcoat = PORTRAIT_SKIN.clearcoat;
      skin.clearcoatRoughness = PORTRAIT_SKIN.clearcoatRoughness;
      skin.ior = 1.4;
      skin.specularIntensity = PORTRAIT_SKIN.specularIntensity;
      skin.transmission = 0; // The thin-tissue shader supplies Fake SSS without a glass face.
      skinShader(skin, detail);
      const tear = physical(original);
      tear.name = 'FACS Caruncle';
      tear.roughness = 0.22;
      tear.roughnessMap = null;
      tear.clearcoat = 0.15;
      tear.clearcoatRoughness = 0.4;
      tear.ior = 1.376;
      tear.normalScale.multiplyScalar(0.25);
      const innerLip = physical(original);
      innerLip.name = 'FACS Inner Lip';
      innerLip.roughness = 0.45;
      innerLip.roughnessMap = null;
      innerLip.map = null;
      innerLip.normalMap = null;
      innerLip.aoMap = null;
      innerLip.color.setRGB(0.28, 0.155, 0.145); // warm mucosal rose-umbra at the closed mouth contact line
      innerLip.vertexColors = false;
      innerLip.clearcoat = 0;
      innerLip.clearcoatRoughness = 0.5;
      innerLip.specularIntensity = 0;
      cavityShader(innerLip);
      const source = object.geometry,
        geometry = mutableSurface(source);
      // Keep authored position and normal morphs until the surface solver is loaded.
      geometry.morphAttributes = { ...source.morphAttributes };
      // Region masks use canonical rest coordinates (semanticRest); a refitted mouth keeps its tint/cavity ownership.
      const p = semanticRest(source),
        count = p.count;
      const lipCorrection = neutralLipCorrection(
        source,
        source.morphAttributes.position?.[object.morphTargetDictionary?.['AU25_B'] ?? -1],
      );
      // Facing comes from the actual repaired surface (the correction was solved on it), as in the solver.
      const actual = source.getAttribute('position');
      const repaired = mutableSurface(source),
        repairedPositions = repaired.getAttribute('position');
      for (let i = 0; i < count; i++)
        repairedPositions.setXYZ(
          i,
          actual.getX(i) + lipCorrection[i * 3]!,
          actual.getY(i) + lipCorrection[i * 3 + 1]!,
          actual.getZ(i) + lipCorrection[i * 3 + 2]!,
        );
      const semanticNormals = neutralSurfaceNormals(repaired);
      const sourceColors = source.getAttribute('color');
      const colors = sourceColors?.clone();
      const muscle = new Float32Array(count * 4),
        thin = new Float32Array(count);
      const wet = new Uint8Array(count),
        wetLip = new Uint8Array(count),
        cavity = new Float32Array(count);
      const lip = new Float32Array(count),
        lipLower = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        const x = p.getX(i),
          y = p.getY(i),
          z = p.getZ(i),
          ax = Math.abs(x);
        const front = smoothRange(-0.012, 0.005, z),
          side = x >= 0 ? 0 : 1;
        muscle[i * 4 + side] = gaussian(ax, 0.027, 0.015) * gaussian(y, -0.045, 0.023) * front;
        muscle[i * 4 + 2 + side] = gaussian(ax, 0.04, 0.012) * gaussian(y, -0.01, 0.012) * front;
        thin[i] = Math.min(
          1,
          gaussian(ax, 0.068, 0.01) * gaussian(y, -0.025, 0.035) +
            0.65 * gaussian(ax, 0.016, 0.006) * gaussian(y, -0.038, 0.008) * front +
            0.18 * gaussian(ax, 0.048, 0.016) * gaussian(y, -0.03, 0.02) * front,
        );
        // Caruncle: the ellipsoid also reached the forward-facing skin beside the inner eye corner, which then took the
        // glossy wet material (a star-shaped patch and, seen from below, a hot highlight); only tissue turned toward the eye.
        wet[i] =
          ((ax - 0.0145) / 0.0035) ** 2 +
            ((y + 0.0015) / 0.0025) ** 2 +
            ((z - 0.009) / 0.007) ** 2 <
            1 && semanticNormals.getZ(i) < 0.5
            ? 1
            : 0;
        const oral = oralInteriorWeight(
          x + lipCorrection[i * 3]!,
          y + lipCorrection[i * 3 + 1]!,
          z + lipCorrection[i * 3 + 2]!,
          semanticNormals.getZ(i),
        );
        cavity[i] = oral;
        // Also on the rim that turns into the mouth (its untinted texels showed as pale teeth-like triangles at the
        // corners); the cavity response still darkens it.
        lip[i] = lipTintWeight(x, y, z);
        lipLower[i] = 1 - smoothRange(lipSplitY(x) - 0.0015, lipSplitY(x) + 0.0015, y);
        // Keep the repaired exterior chin free of vertex cavity tint when an
        // asset supplies it. Preserve baked grayscale occlusion on true mucosa.
        if (colors && y < 0.055 && oral === 0) colors.setXYZ(i, 1, 1, 1);
        wetLip[i] = oral > 0.5 ? 1 : 0;
      }
      repaired.dispose();
      geometry.setAttribute('facsMuscle', new Float32BufferAttribute(muscle, 4));
      geometry.setAttribute('facsThin', new Float32BufferAttribute(thin, 1));
      geometry.setAttribute('facsCavity', new Float32BufferAttribute(cavity, 1));
      geometry.setAttribute('facsLip', new Float32BufferAttribute(lip, 1));
      geometry.setAttribute('facsLipLower', new Float32BufferAttribute(lipLower, 1));
      // Upper eyelid and sub-brow skin (semantic rest coordinates, eye centres at |x| 28.4 mm, y 0): where a closing
      // eye unfolds skin that the texture projection never saw.
      const lid = Float32Array.from({ length: count }, (_, i) => {
        const dx = (Math.abs(p.getX(i)) - 0.0284) / 0.017,
          dy = (p.getY(i) - 0.007) / 0.013;
        return (
          (1 - smoothRange(0.7, 1, Math.hypot(dx, dy))) *
          smoothRange(-0.002, 0.004, p.getY(i)) *
          smoothRange(-0.004, 0.004, p.getZ(i))
        );
      });
      // Lateral canthus, lower lid rim (8-15 mm lateral of the eye centre, 0-4.5 mm below it), front skin.
      const canthus = (i: number) => {
        const u = Math.abs(p.getX(i)) - 0.0284,
          v = p.getY(i);
        return (
          smoothRange(0.0065, 0.0085, u) *
          (1 - smoothRange(0.014, 0.0165, u)) *
          smoothRange(-0.0055, -0.0035, v) *
          (1 - smoothRange(0.0005, 0.002, v)) *
          smoothRange(-0.004, 0.004, p.getZ(i))
        );
      };
      // The same skin in its eye's frame, mm (lateral, up), for the closed-lid micro-relief.
      geometry.setAttribute(
        'facsLidFrame',
        new Float32BufferAttribute(
          Float32Array.from({ length: count * 2 }, (_, k) => {
            const i = k >> 1;
            return k & 1 ? p.getY(i) * 1000 : (Math.abs(p.getX(i)) - 0.0284) * 1000;
          }),
          2,
        ),
      );
      geometry.setAttribute(
        'facsScalp',
        new Float32BufferAttribute(hairCoverage(scene, object, actual), 2),
      );
      geometry.setAttribute(
        'facsLashLine',
        new Float32BufferAttribute(lashLine(scene, object as Mesh, actual as BufferAttribute), 2),
      );
      // The nasolabial sulcus (2.2 mm band along the fold line, see nasolabial), front skin.
      const fold = (i: number) => {
        if (p.getZ(i) < 0) return 0;
        const { s, t } = nasolabial(p.getX(i), p.getY(i));
        return (
          Math.exp(-((s / 0.0022) ** 2)) * smoothRange(0, 0.12, t) * (1 - smoothRange(0.85, 1, t))
        );
      };
      // One vec4 (WebGL allows 16 vertex attributes): lid, lateral canthus rim, nostril interior, nasolabial sulcus.
      const masks = new Float32Array(count * 4);
      for (let i = 0; i < count; i++)
        masks.set([lid[i]!, canthus(i), nostrilInterior(p, semanticNormals, i), fold(i)], i * 4);
      geometry.setAttribute('facsMasks', new Float32BufferAttribute(masks, 4));
      // Rest surface for the shader's texture-stretch measure (the solver poses 'position' only).
      geometry.setAttribute(
        'facsRest',
        new Float32BufferAttribute(
          Float32Array.from({ length: count * 3 }, (_, k) =>
            actual.getComponent(Math.floor(k / 3), k % 3),
          ),
          3,
        ),
      );
      if (colors) geometry.setAttribute('color', colors);
      geometry.clearGroups();
      const index = geometry.index,
        elements = index?.count ?? count;
      let start = 0,
        groupMaterial = -1;
      for (let i = 0; i < elements; i += 3) {
        const ids = [0, 1, 2].map((j) => (index ? index.getX(i + j) : i + j));
        const material =
          ids.reduce((sum, id) => sum + wet[id]!, 0) >= 2
            ? 1
            : ids.reduce((sum, id) => sum + wetLip[id]!, 0) >= 2
              ? 2
              : 0;
        if (material !== groupMaterial) {
          if (i > start) geometry.addGroup(start, i - start, groupMaterial);
          start = i;
          groupMaterial = material;
        }
      }
      if (elements > start) geometry.addGroup(start, elements - start, groupMaterial);
      object.geometry = geometry;
      object.material = [skin, tear, innerLip];
      releases.push(() => {
        object.geometry = source;
        object.material = original;
        geometry.dispose();
        skin.dispose();
        tear.dispose();
        innerLip.dispose();
      });
    } else if (object.name === 'GEO-Teeth' && original instanceof MeshStandardMaterial) {
      const oral = physical(original);
      // Enamel (roughness 0.15, clearcoat 0.8) is selected per fragment by the shader; gums and tongue stay matte.
      oral.name = 'FACS Oral Cavity';
      oral.roughness = 0.72;
      oral.roughnessMap = null;
      oral.clearcoat = 0.8;
      oral.clearcoatRoughness = 0.15;
      oral.specularIntensity = 0.5;
      oral.envMapIntensity = 0.35;
      oral.aoMap = null;
      oral.normalMap = null;
      cavityShader(oral, true);
      const source = object.geometry,
        geometry = mutableSurface(source);
      geometry.morphAttributes = { ...source.morphAttributes };
      const p = semanticRest(source),
        cavity = new Float32Array(p.count);
      const enamel = new Float32Array(p.count);
      for (let i = 0; i < p.count; i++) {
        // Occlusion by depth only: front teeth (both arches), gums and tongue tip are lit; the pharynx stays dark.
        cavity[i] = 1 - smoothRange(0.001, 0.016, p.getZ(i));
        // Enamel look over the whole dental arch, upper and lower alike (the shader keeps it to the white crowns).
        enamel[i] = smoothRange(-0.04, -0.03, p.getZ(i));
      }
      geometry.setAttribute('facsCavity', new Float32BufferAttribute(cavity, 1));
      geometry.setAttribute('facsEnamel', new Float32BufferAttribute(enamel, 1));
      // Lower arch: whatever the jaw morph moves. Behind lips that are only parted it stays in the dark.
      const jawName = Object.keys(object.morphTargetDictionary ?? {}).find((name) =>
          /^AU2[67]_/.test(name),
        ),
        jawMorph =
          jawName === undefined
            ? undefined
            : (source as BufferGeometry).morphAttributes.position?.[
                object.morphTargetDictionary![jawName]!
              ],
        relative = (source as BufferGeometry).morphTargetsRelative ? 0 : 1,
        actualTeeth = (source as BufferGeometry).getAttribute('position');
      geometry.setAttribute(
        'facsLowerArch',
        new Float32BufferAttribute(
          Float32Array.from({ length: p.count }, (_, i) =>
            jawMorph &&
            Math.hypot(
              jawMorph.getX(i) - relative * actualTeeth.getX(i),
              jawMorph.getY(i) - relative * actualTeeth.getY(i),
              jawMorph.getZ(i) - relative * actualTeeth.getZ(i),
            ) > 1e-6
              ? 1
              : 0,
          ),
          1,
        ),
      );
      object.geometry = geometry;
      object.material = oral;
      releases.push(() => {
        object.geometry = source;
        object.material = original;
        geometry.dispose();
        oral.dispose();
      });
    } else if (object.name.includes('Strands') && original instanceof MeshStandardMaterial) {
      // Velvety dark portrait strands: remove screen-space pixel noise and curb harsh env glints while preserving
      // circumferential hairline splitting and root-to-tip ambient depth.
      const hair = physical(original);
      hair.name = 'FACS Hair Strands';
      hair.color.setRGB(0.016, 0.013, 0.01);
      hair.roughness = 0.58;
      hair.envMapIntensity = 0.18;
      hair.specularIntensity = 0.28;
      hair.specularColor.setRGB(0.54, 0.46, 0.41);
      hair.sheen = 0.22;
      hair.sheenRoughness = 0.68;
      hair.sheenColor.setRGB(0.24, 0.19, 0.16);
      hair.customProgramCacheKey = () => 'facs-hair-v3-velvet-strands';
      hair.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
varying vec3 vFacsHair;`,
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
float facsSide = smoothstep(0.045, 0.06, abs(position.x)) * (1.0 - smoothstep(0.07, 0.09, position.y)) * smoothstep(-0.07, -0.04, position.z);
float facsWiden = mix(0.1, 0.8, smoothstep(0.0, 0.25, uv.x)) * (1.0 - 0.5 * smoothstep(0.7, 1.0, uv.x));
transformed += objectNormal * 0.000065 * facsWiden * facsSide;
float facsCrown = smoothstep(0.056, 0.078, position.y) * smoothstep(-0.045, 0.005, position.z) * (1.0 - facsSide);
transformed += objectNormal * 0.000045 * facsWiden * facsCrown;
vFacsHair = vec3(uv, facsSide);`,
          );
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
varying vec3 vFacsHair;`,
          )
          .replace(
            '#include <clipping_planes_fragment>',
            `#include <clipping_planes_fragment>
float facsPhase = vFacsHair.y * 6.2832 * 3.5 + vFacsHair.x * 9.0;
if (vFacsHair.z > 0.01) {
  if (sin(facsPhase) < mix(-1.1, -0.3, vFacsHair.z)) discard;
}`,
          )
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
diffuseColor.rgb *= mix(0.48, 1.08, smoothstep(0.0, 0.55, vFacsHair.x));
diffuseColor.rgb *= mix(1.0, 0.85 + 0.3 * fract(sin(floor(facsPhase / 6.2832 * 2.0) * 91.7) * 4375.85), vFacsHair.z);`,
          );
      };
      object.material = hair;
      releases.push(() => {
        object.material = original;
        hair.dispose();
      });
    } else if (object.name.includes('Eyelashes') && original instanceof MeshStandardMaterial) {
      // The rooted lashes are 0.07 mm tubes, about 75 per lid: at portrait scale they vanish. Drawn 0.13 mm thick
      // (0.03 mm out along the tube normals) they read as the reference's short, sparse lashes.
      // Upper lashes only (those that rise from root to tip): the lower ones, widened, read as a dotted line.
      const lash = original.clone(),
        lashGeometry = object.geometry as BufferGeometry,
        lp = lashGeometry.getAttribute('position'),
        upper = new Float32Array(lp.count);
      for (let i = 0; i + 14 < lp.count; i += 15)
        upper.fill(lp.getY(i + 12) > lp.getY(i) ? 1 : 0, i, i + 15);
      lashGeometry.setAttribute('facsUpperLash', new Float32BufferAttribute(upper, 1));
      lash.customProgramCacheKey = () => 'facs-lash-v1-visible-width';
      lash.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
attribute float facsUpperLash;`,
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
transformed += normalize(objectNormal) * 0.00003 * facsUpperLash;`,
          );
      };
      object.material = lash;
      releases.push(() => {
        object.material = original;
        lashGeometry.deleteAttribute('facsUpperLash');
        lash.dispose();
      });
    } else if (object.name === 'GEO-EyeOcclusion' && original instanceof MeshStandardMaterial) {
      const occ = original.clone();
      occ.opacity = 0.24;
      occ.color.setRGB(0.22, 0.15, 0.13);
      object.material = occ;
      releases.push(() => {
        object.material = original;
        occ.dispose();
      });
    } else if (object.name.includes('Eyebrows') && original instanceof MeshStandardMaterial) {
      // Gentle tone deepening only — preserve existing card alpha so strokes stay feathered rather than blotchy.
      const brow = original.clone();
      brow.color.multiplyScalar(BROW_TINT);
      brow.customProgramCacheKey = () => 'facs-brow-v4-natural';
      brow.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <map_fragment>',
          `#include <map_fragment>
diffuseColor.rgb *= 0.78;`,
        );
      };
      object.material = brow;
      releases.push(() => {
        object.material = original;
        brow.dispose();
      });
    } else {
      const materials = Array.isArray(original) ? original : [original];
      const upgraded = materials.map((material) => {
        if (!(material instanceof MeshStandardMaterial) || material.name !== 'MH_Eye')
          return material;
        const eye = physical(material);
        eye.name = 'MH_Eye';
        eye.roughness = 0.02;
        eye.roughnessMap = null;
        eye.clearcoat = 1;
        eye.clearcoatRoughness = 0.02;
        eye.ior = 1.376;
        // Under the lowered lid and its occlusion shell the iris rendered black; the reference's is a dark brown.
        eye.color.multiplyScalar(1.35);
        irisShader(eye, object.geometry as BufferGeometry);
        if (eyeReflection) {
          eye.envMap = eyeReflection;
          eye.envMapIntensity = 1.15;
        }
        releases.push(() => eye.dispose());
        return eye;
      });
      object.material = Array.isArray(original) ? upgraded : upgraded[0]!;
      releases.push(() => {
        object.material = original;
      });
    }
  });
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    for (const release of releases) release();
    detail.dispose();
  };
}
