import * as THREE from 'three';
import type {
  SceneObject,
  ScenePoint,
  SceneTransform,
  TerrainReader,
  WorldMapScene,
} from '@hairuibo/shared-types';
import {
  pathPoints,
  transformPoint,
  resolveObject,
  sampleHeight,
  visibleSceneObjects,
} from '@hairuibo/world-map-core';
import { displayOrigin } from './contour-settings';

/** Derived geometry only. IDs and exact resource mapping survive separate-object exports. */
export function sceneObjectGeometry(
  object: SceneObject,
  t: SceneTransform,
  reader: TerrainReader,
): THREE.BufferGeometry {
  const g = object.geometry;
  if (g.type === 'PATH') {
    const path = pathPoints(object).map((p) => transformPoint(p, t)),
      positions: number[] = [],
      indices: number[] = [],
      valid: boolean[] = [];
    for (let i = 0; i < path.length; i++) {
      const p = path[i],
        a = path[Math.max(0, i - 1)],
        b = path[Math.min(path.length - 1, i + 1)];
      if (!p || !a || !b) continue;
      const length = Math.hypot(b.east - a.east, b.north - a.north) || 1,
        dx = ((-(b.north - a.north) / length) * g.width * t.scale) / 2,
        dy = (((b.east - a.east) / length) * g.width * t.scale) / 2;
      for (const side of [-1, 1]) {
        const east = p.east + dx * side,
          north = p.north + dy * side,
          height = sampleHeight(reader, east, north);
        valid.push(object.anchor !== 'FOLLOW_TERRAIN' || height.status === 'VALID');
        positions.push(
          east,
          object.anchor === 'FOLLOW_TERRAIN' && height.status === 'VALID'
            ? height.elevation + object.transform.up + 0.1
            : t.up + 0.1,
          -north,
        );
      }
      if (i && valid.slice(i * 2 - 2, i * 2 + 2).every(Boolean)) {
        const k = i * 2;
        indices.push(k - 2, k, k - 1, k - 1, k, k + 1);
      }
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    out.setIndex(indices);
    out.computeVertexNormals();
    return out;
  }
  if (g.type === 'POLYGON') {
    const shape = new THREE.Shape();
    g.points.forEach((p, i) => {
      if (i) shape.lineTo(p.east, p.north);
      else shape.moveTo(p.east, p.north);
    });
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: g.height,
      bevelEnabled: false,
      steps: 1,
    });
    // Shape x/y becomes East/North; extrusion z becomes Up.
    const p = geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const world = transformPoint({ east: p.getX(i), north: p.getY(i) }, t);
      p.setXYZ(i, world.east, t.up + p.getZ(i) * t.scale, -world.north);
    }
    geometry.computeVertexNormals();
    return geometry;
  }
  const geometry = new THREE.BoxGeometry(g.width * t.scale, g.height * t.scale, g.depth * t.scale);
  geometry.rotateY((-t.rotation * Math.PI) / 180);
  geometry.translate(t.east, t.up + (g.height * t.scale) / 2, -t.north);
  return geometry;
}

function shadeColor(hex: string, lightnessOffset: number, saturationScale = 1): THREE.Color {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(
    hsl.h,
    Math.max(0, Math.min(1, hsl.s * saturationScale)),
    Math.max(0.05, Math.min(0.95, hsl.l + lightnessOffset)),
  );
  return c;
}

function hashName(name: string): number {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

interface FacadeStrip {
  readonly segIdx: number;
  readonly u0: number;
  readonly u1: number;
  readonly y0: number;
  readonly y1: number;
}

const SHOP_SIGN_COLORS = [
  '#b91c1c',
  '#0f766e',
  '#1d4ed8',
  '#b45309',
  '#166534',
  '#9a3412',
  '#9f1239',
  '#a16207',
  '#1e40af',
  '#7c2d12',
] as const;

/** Merged planar quads strictly along footprint segments [pts[i] -> pts[(i+1)%n]] with zero outward overhang. */
function buildFacadeStripGeometry(
  pts: readonly ScenePoint[],
  strips: readonly FacadeStrip[],
): THREE.BufferGeometry | null {
  if (!strips.length || pts.length < 3) return null;
  const positions: number[] = [];
  const normals: number[] = [];
  for (const st of strips) {
    const a = pts[st.segIdx];
    const b = pts[(st.segIdx + 1) % pts.length];
    if (!a || !b || st.y1 <= st.y0 + 0.01 || st.u1 <= st.u0 + 0.001) continue;
    const e0 = a.east + (b.east - a.east) * st.u0;
    const n0 = a.north + (b.north - a.north) * st.u0;
    const e1 = a.east + (b.east - a.east) * st.u1;
    const n1 = a.north + (b.north - a.north) * st.u1;
    const dx = e1 - e0;
    const dz = -(n1 - n0);
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) continue;
    const nx = -dz / len;
    const nz = dx / len;
    const p0x = e0;
    const p0z = -n0;
    const p1x = e1;
    const p1z = -n1;
    positions.push(
      p0x, st.y0, p0z,
      p1x, st.y0, p1z,
      p1x, st.y1, p1z,
      p0x, st.y0, p0z,
      p1x, st.y1, p1z,
      p0x, st.y1, p0z,
    );
    for (let k = 0; k < 6; k++) normals.push(nx, 0, nz);
  }
  if (!positions.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return geo;
}

function addFacadeMesh(
  group: THREE.Group,
  pts: readonly ScenePoint[],
  strips: readonly FacadeStrip[],
  materialParams: THREE.MeshStandardMaterialParameters,
  factor: number,
): void {
  const geo = buildFacadeStripGeometry(pts, strips);
  if (!geo) return;
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      ...materialParams,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: factor,
      polygonOffsetUnits: factor,
    }),
  );
  mesh.castShadow = false;
  group.add(mesh);
}

function addEdgeOutline(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  color: string | number = '#1a202c',
  opacity = 0.22,
): void {
  const edges = new THREE.EdgesGeometry(geo, 30);
  const lines = new THREE.LineSegments(
    edges,
    new THREE.LineBasicMaterial({ color, transparent: true, opacity }),
  );
  lines.userData['skipPick'] = true;
  parent.add(lines);
}

function footprintWorldPoints(object: SceneObject, t: SceneTransform): ScenePoint[] {
  const g = object.geometry;
  if (g.type === 'POLYGON' && g.points.length >= 3) {
    return g.points.map((p) => transformPoint(p, t));
  }
  const hw = (g.width * t.scale) / 2;
  const hd = (g.depth * t.scale) / 2;
  const local: ScenePoint[] = [
    { east: -hw, north: -hd },
    { east: hw, north: -hd },
    { east: hw, north: hd },
    { east: -hw, north: hd },
  ];
  return local.map((p) => transformPoint(p, { ...t, scale: 1 }));
}

function tagObjectTree(root: THREE.Object3D, object: SceneObject): void {
  root.name = object.name;
  root.userData['objectId'] = object.id;
  root.userData['layerId'] = object.layerId;
  root.userData['kind'] = object.kind;
  root.traverse((child) => {
    child.userData['objectId'] = object.id;
    child.userData['layerId'] = object.layerId;
    child.userData['kind'] = object.kind;
  });
}

/** Inward-tapering roof geometry: strictly inside base footprint so horizontal bounds never shift. */
function pitchedRoofGeometry(pts: readonly ScenePoint[], baseY: number, roofH: number): THREE.BufferGeometry {
  let cx = 0;
  let cn = 0;
  for (const p of pts) {
    cx += p.east;
    cn += p.north;
  }
  cx /= pts.length || 1;
  cn /= pts.length || 1;
  // Determine dominant axis for ridge vs pyramid cap
  let minE = Infinity,
    maxE = -Infinity,
    minN = Infinity,
    maxN = -Infinity;
  for (const p of pts) {
    minE = Math.min(minE, p.east);
    maxE = Math.max(maxE, p.east);
    minN = Math.min(minN, p.north);
    maxN = Math.max(maxN, p.north);
  }
  const spanE = maxE - minE;
  const spanN = maxN - minN;
  const topY = baseY + roofH;
  const positions: number[] = [];

  if (pts.length === 4 && Math.max(spanE, spanN) > Math.min(spanE, spanN) * 1.25) {
    // Hip roof with inner ridge along major axis
    const inset = Math.min(spanE, spanN) * 0.42;
    const rA =
      spanE >= spanN
        ? { east: minE + inset, north: cn }
        : { east: cx, north: minN + inset };
    const rB =
      spanE >= spanN
        ? { east: maxE - inset, north: cn }
        : { east: cx, north: maxN - inset };
    const ridgeOf = (p: ScenePoint) =>
      Math.hypot(p.east - rA.east, p.north - rA.north) <=
      Math.hypot(p.east - rB.east, p.north - rB.north)
        ? rA
        : rB;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      const ra = ridgeOf(a);
      const rb = ridgeOf(b);
      if (ra === rb) {
        positions.push(a.east, baseY, -a.north, b.east, baseY, -b.north, ra.east, topY, -ra.north);
      } else {
        positions.push(a.east, baseY, -a.north, b.east, baseY, -b.north, rb.east, topY, -rb.north);
        positions.push(a.east, baseY, -a.north, rb.east, topY, -rb.north, ra.east, topY, -ra.north);
      }
    }
  } else {
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      positions.push(a.east, baseY, -a.north, b.east, baseY, -b.north, cx, topY, -cn);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

function buildBuildingVisual(
  object: SceneObject,
  t: SceneTransform,
  reader: TerrainReader,
): THREE.Group {
  const group = new THREE.Group();
  const h = object.geometry.height * t.scale;
  const pts = footprintWorldPoints(object, t);
  const isHighRise = h > 16;

  const wallGeo = sceneObjectGeometry(object, t, reader);
  const wallMat = new THREE.MeshStandardMaterial({
    color: object.color,
    roughness: isHighRise ? 0.56 : 0.82,
    metalness: isHighRise ? 0.16 : 0.04,
    side: THREE.DoubleSide,
  });
  const wallMesh = new THREE.Mesh(wallGeo, wallMat);
  wallMesh.castShadow = true;
  wallMesh.receiveShadow = true;
  group.add(wallMesh);
  addEdgeOutline(group, wallGeo, '#1f2937', isHighRise ? 0.28 : 0.2);

  // Subtle base plinth & facade story bands as crisp line loops inside exact footprint
  const baseY = t.up;
  const topY = t.up + h;
  const beltPts: number[] = [];
  const plinthY = baseY + Math.min(0.6, h * 0.14);
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    beltPts.push(a.east, plinthY, -a.north, b.east, plinthY, -b.north);
  }
  const stories = Math.min(isHighRise ? 28 : 12, Math.max(1, Math.floor(h / (isHighRise ? 3.8 : 3.2))));
  for (let s = 1; s < stories; s++) {
    const fy = baseY + (h * s) / stories;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      beltPts.push(a.east, fy, -a.north, b.east, fy, -b.north);
    }
  }
  // Vertical window mullions / curtain wall fins strictly along exact perimeter segments
  if (pts.length >= 3) {
    const step = isHighRise ? 4.5 : 3.6;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      const segLen = Math.hypot(b.east - a.east, b.north - a.north);
      const count = Math.min(12, Math.floor(segLen / step));
      for (let k = 1; k < count; k++) {
        const u = k / count;
        const pe = a.east + (b.east - a.east) * u;
        const pn = a.north + (b.north - a.north) * u;
        beltPts.push(pe, plinthY, -pn, pe, topY - 0.1, -pn);
      }
    }
  }
  if (beltPts.length > 0) {
    const beltGeo = new THREE.BufferGeometry();
    beltGeo.setAttribute('position', new THREE.Float32BufferAttribute(beltPts, 3));
    const belts = new THREE.LineSegments(
      beltGeo,
      new THREE.LineBasicMaterial({
        color: shadeColor(object.color, isHighRise ? -0.38 : -0.32),
        transparent: true,
        opacity: isHighRise ? 0.56 : 0.45,
      }),
    );
    belts.userData['skipPick'] = true;
    group.add(belts);
  }

  // Ground-floor storefronts, colored shop signboards, upper-floor & high-rise curtain windows along exact perimeter
  const hCode = hashName(object.name);
  const isShop =
    !isHighRise &&
    h >= 4.2 &&
    /铺|店|坊|楼|茶|馆|餐|药|市|行|社|屋|骑楼|底商|裙房|裙楼|商业|商场|银行|酒店|咖啡|书店|诊所|便利|面|粉|饭|百货|酒楼|钟表|超市|影院|花店|理发|裁缝|五金|水果|奶茶|烤|堂|诊|shop|store|mall|podium/i.test(
      object.name,
    );
  const warmGlassStrips: FacadeStrip[] = [];
  const darkGlassStrips: FacadeStrip[] = [];
  const signStrips: FacadeStrip[] = [];

  if (pts.length >= 3 && !isHighRise && h >= 4.2) {
    const lowStories = Math.max(1, Math.min(6, stories));
    const groundTop = baseY + Math.min(2.75, h * 0.44);
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      const segLen = Math.hypot(b.east - a.east, b.north - a.north);
      if (segLen < 2.2) continue;

      if (isShop) {
        const nBays = Math.max(1, Math.min(8, Math.floor(segLen / 3.4)));
        const pad = 0.08 / nBays;
        for (let bIdx = 0; bIdx < nBays; bIdx++) {
          warmGlassStrips.push({
            segIdx: i,
            u0: bIdx / nBays + pad,
            u1: (bIdx + 1) / nBays - pad,
            y0: baseY + 0.25,
            y1: groundTop,
          });
        }
        signStrips.push({
          segIdx: i,
          u0: 0.08,
          u1: 0.92,
          y0: baseY + Math.min(2.8, h * 0.45),
          y1: baseY + Math.min(3.55, h * 0.6),
        });
      }

      const startStory = isShop ? 1 : 0;
      const nWins = Math.max(1, Math.min(8, Math.floor(segLen / 3.2)));
      const wPad = 0.16 / nWins;
      for (let s = startStory; s < lowStories; s++) {
        const yLo = baseY + (h * s) / lowStories + 0.38;
        const yHi = baseY + (h * (s + 1)) / lowStories - 0.35;
        if (yHi <= yLo + 0.35) continue;
        for (let w = 0; w < nWins; w++) {
          const strip: FacadeStrip = {
            segIdx: i,
            u0: w / nWins + wPad,
            u1: (w + 1) / nWins - wPad,
            y0: yLo,
            y1: yHi,
          };
          if ((s * 7 + i * 5 + w + hCode) % 3 === 0) warmGlassStrips.push(strip);
          else darkGlassStrips.push(strip);
        }
      }
    }
    addFacadeMesh(
      group,
      pts,
      warmGlassStrips,
      {
        color: isShop ? '#fef3c7' : '#fde68a',
        emissive: '#f59e0b',
        emissiveIntensity: isShop ? 0.28 : 0.24,
        roughness: 0.2,
        metalness: 0.25,
      },
      -2,
    );
    addFacadeMesh(
      group,
      pts,
      darkGlassStrips,
      {
        color: '#1e293b',
        roughness: 0.2,
        metalness: 0.32,
      },
      -2,
    );
    if (isShop) {
      const signHex = SHOP_SIGN_COLORS[hCode % SHOP_SIGN_COLORS.length]!;
      addFacadeMesh(
        group,
        pts,
        signStrips,
        {
          color: shadeColor(signHex, 0.06),
          roughness: 0.45,
          metalness: 0.1,
        },
        -3,
      );
    }
  } else if (pts.length >= 3 && isHighRise) {
    const bands = Math.min(22, Math.max(4, stories));
    const litHighRiseStrips: FacadeStrip[] = [];
    const darkHighRiseStrips: FacadeStrip[] = [];
    const commercialLobby = /商业|商务|金融|广场|中心|大厦|酒店|总部|裙|mall|plaza|center|tower/i.test(
      object.name,
    );
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      const segLen = Math.hypot(b.east - a.east, b.north - a.north);
      if (segLen < 2.5) continue;
      for (let s = 0; s < bands; s++) {
        const fLo = baseY + (h * s) / bands;
        const fHi = baseY + (h * (s + 1)) / bands;
        const span = fHi - fLo;
        const y0 = fLo + span * 0.22;
        const y1 = fHi - span * 0.18;
        if (y1 <= y0 + 0.3) continue;
        const isLit = (s === 0 && commercialLobby) || (s + hCode) % 3 === 0 || s % 4 === 1;
        const panes = segLen >= 16 ? 3 : 2;
        for (let pIdx = 0; pIdx < panes; pIdx++) {
          const strip: FacadeStrip = {
            segIdx: i,
            u0: pIdx / panes + 0.03 / panes,
            u1: (pIdx + 1) / panes - 0.03 / panes,
            y0,
            y1,
          };
          if (isLit && (s === 0 || (pIdx + s + hCode) % 2 === 0)) litHighRiseStrips.push(strip);
          else darkHighRiseStrips.push(strip);
        }
      }
    }
    addFacadeMesh(
      group,
      pts,
      darkHighRiseStrips,
      {
        color: '#1e3a5f',
        roughness: 0.18,
        metalness: 0.38,
      },
      -2,
    );
    addFacadeMesh(
      group,
      pts,
      litHighRiseStrips,
      {
        color: commercialLobby ? '#bae6fd' : '#fef08a',
        emissive: commercialLobby ? '#38bdf8' : '#f59e0b',
        emissiveIntensity: 0.22,
        roughness: 0.2,
        metalness: 0.28,
      },
      -2,
    );
  }

  // Traditional pitched roof for low-rise / courtyard / residential buildings, parapet + penthouse crown for tall towers
  const traditionalName = /院|宅|房|屋|铺|门|亭|庙|馆|堂|祠|阁|棚|村|楼|house|shop|gate|villa/i.test(
    object.name,
  );
  const usePitched = (h <= 11.5 || traditionalName) && h <= 16 && pts.length >= 3;
  if (usePitched) {
    const roofH = Math.min(2.6, Math.max(0.85, h * 0.24));
    const roofGeo = pitchedRoofGeometry(pts, topY - 0.02, roofH);
    const roofMat = new THREE.MeshStandardMaterial({
      color: shadeColor(object.color, -0.26, 0.85),
      roughness: 0.72,
      metalness: 0.06,
      side: THREE.DoubleSide,
    });
    const roofMesh = new THREE.Mesh(roofGeo, roofMat);
    roofMesh.castShadow = true;
    roofMesh.receiveShadow = true;
    group.add(roofMesh);
    addEdgeOutline(group, roofGeo, '#141923', 0.26);
  } else if (pts.length >= 3) {
    let cx = 0,
      cn = 0;
    for (const p of pts) {
      cx += p.east;
      cn += p.north;
    }
    cx /= pts.length;
    cn /= pts.length;
    const addInsetCap = (ratio: number, capY: number, capH: number, color: THREE.Color | string) => {
      const shape = new THREE.Shape();
      pts.forEach((p, i) => {
        const ie = cx + (p.east - cx) * ratio;
        const inn = cn + (p.north - cn) * ratio;
        if (i) shape.lineTo(ie, inn);
        else shape.moveTo(ie, inn);
      });
      shape.closePath();
      const capGeo = new THREE.ExtrudeGeometry(shape, { depth: capH, bevelEnabled: false, steps: 1 });
      const pos = capGeo.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        pos.setXYZ(i, pos.getX(i), capY + pos.getZ(i), -pos.getY(i));
      }
      capGeo.computeVertexNormals();
      const capMesh = new THREE.Mesh(
        capGeo,
        new THREE.MeshStandardMaterial({ color, roughness: 0.65, metalness: 0.14 }),
      );
      capMesh.castShadow = false;
      capMesh.receiveShadow = true;
      group.add(capMesh);
    };
    addInsetCap(0.88, topY, 0.45, shadeColor(object.color, -0.22, 0.75));
    if (h >= 36) {
      const crownH = Math.min(4.8, h * 0.045);
      addInsetCap(0.62, topY + 0.45, crownH, shadeColor(object.color, -0.3, 0.7));
      if (h >= 65) {
        const spireH = Math.min(18, h * 0.12);
        const spireGeo = new THREE.CylinderGeometry(0.12, 0.38, spireH, 6);
        const spire = new THREE.Mesh(
          spireGeo,
          new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.4, metalness: 0.5 }),
        );
        spire.position.set(cx, topY + 0.45 + crownH + spireH / 2, -cn);
        group.add(spire);
        if (h >= 95) {
          let minHalfSpan = Infinity;
          for (const p of pts) minHalfSpan = Math.min(minHalfSpan, Math.hypot(p.east - cx, p.north - cn));
          const beaconR = Math.max(0.2, Math.min(0.65, minHalfSpan * 0.22));
          const beacon = new THREE.Mesh(
            new THREE.SphereGeometry(beaconR, 6, 5),
            new THREE.MeshStandardMaterial({
              color: '#ef4444',
              emissive: '#ef4444',
              emissiveIntensity: 0.9,
              roughness: 0.3,
            }),
          );
          beacon.position.set(cx, topY + 0.45 + crownH + spireH, -cn);
          group.add(beacon);
        }
      }
    }
  }

  return group;
}

function buildRoomVisual(
  object: SceneObject,
  t: SceneTransform,
  reader: TerrainReader,
): THREE.Group {
  const group = new THREE.Group();
  const h = object.geometry.height * t.scale;
  const pts = footprintWorldPoints(object, t);
  if (pts.length >= 3) {
    // Open-top dollhouse floor pad with warm interior tone
    const floorObj: SceneObject = {
      ...object,
      geometry: { ...object.geometry, height: 0.12 },
    };
    const padGeo = sceneObjectGeometry(floorObj, t, reader);
    const padMesh = new THREE.Mesh(
      padGeo,
      new THREE.MeshStandardMaterial({
        color: shadeColor(object.color, 0.04, 0.7),
        roughness: 0.88,
        side: THREE.DoubleSide,
      }),
    );
    padMesh.receiveShadow = true;
    group.add(padMesh);
    addEdgeOutline(group, padGeo, '#475569', 0.25);

    // Architectural cutaway partition walls with south doorway opening
    const wallH = Math.min(Math.max(0.85, h * 0.72), 2.35);
    const thick = 0.16;
    const wallMat = new THREE.MeshStandardMaterial({
      color: shadeColor(object.color, -0.08, 0.8),
      roughness: 0.82,
      transparent: true,
      opacity: 0.84,
      side: THREE.DoubleSide,
    });
    const capMat = new THREE.MeshStandardMaterial({
      color: '#334155',
      roughness: 0.7,
    });
    let doorIdx = 0;
    let minMidN = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      const midN = (a.north + b.north) / 2;
      if (midN < minMidN) {
        minMidN = midN;
        doorIdx = i;
      }
    }
    const addWallSeg = (ax: number, an: number, bx: number, bn: number, segY: number, segH: number) => {
      const len = Math.hypot(bx - ax, bn - an);
      if (len < 0.08) return;
      const segGeo = new THREE.BoxGeometry(len, segH, thick);
      const mesh = new THREE.Mesh(segGeo, wallMat);
      mesh.position.set((ax + bx) / 2, segY + segH / 2, -(an + bn) / 2);
      mesh.rotation.y = Math.atan2(bn - an, bx - ax);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);

      const capGeo = new THREE.BoxGeometry(len, 0.05, thick + 0.03);
      const cap = new THREE.Mesh(capGeo, capMat);
      cap.position.set((ax + bx) / 2, segY + segH + 0.025, -(an + bn) / 2);
      cap.rotation.y = mesh.rotation.y;
      group.add(cap);
    };
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      const len = Math.hypot(b.east - a.east, b.north - a.north);
      if (len < 0.05) continue;
      if (i === doorIdx && len > 2.6) {
        const doorW = Math.min(1.25, len * 0.34);
        const sideU = (len - doorW) / (2 * len);
        const dA = { east: a.east + (b.east - a.east) * sideU, north: a.north + (b.north - a.north) * sideU };
        const dB = { east: a.east + (b.east - a.east) * (1 - sideU), north: a.north + (b.north - a.north) * (1 - sideU) };
        addWallSeg(a.east, a.north, dA.east, dA.north, t.up, wallH);
        addWallSeg(dB.east, dB.north, b.east, b.north, t.up, wallH);
        const lintelGeo = new THREE.BoxGeometry(doorW, wallH * 0.22, thick);
        const lintel = new THREE.Mesh(lintelGeo, wallMat);
        lintel.position.set((dA.east + dB.east) / 2, t.up + wallH * 0.89, -(dA.north + dB.north) / 2);
        lintel.rotation.y = Math.atan2(b.north - a.north, b.east - a.east);
        group.add(lintel);
      } else {
        addWallSeg(a.east, a.north, b.east, b.north, t.up, wallH);
      }
    }
    return group;
  }
  const geo = sceneObjectGeometry(object, t, reader);
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      color: object.color,
      roughness: 0.85,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
    }),
  );
  group.add(mesh);
  return group;
}

function addLocalPart(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  color: THREE.Color | string,
  x: number,
  y: number,
  z: number,
  options: {
    roughness?: number;
    metalness?: number;
    opacity?: number;
    emissive?: string;
    emissiveIntensity?: number;
    outline?: boolean;
    castShadow?: boolean;
  } = {},
): THREE.Mesh {
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: options.roughness ?? 0.78,
    metalness: options.metalness ?? 0.05,
    ...(options.opacity !== undefined && options.opacity < 1
      ? { transparent: true, opacity: options.opacity }
      : {}),
    ...(options.emissive
      ? { emissive: options.emissive, emissiveIntensity: options.emissiveIntensity ?? 1 }
      : {}),
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  let shouldCastShadow = options.castShadow;
  if (shouldCastShadow === undefined) {
    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    const sx = bb ? bb.max.x - bb.min.x : 0;
    const sy = bb ? bb.max.y - bb.min.y : 0;
    const sz = bb ? bb.max.z - bb.min.z : 0;
    shouldCastShadow = sy >= 1.15 && Math.max(sx, sz) >= 0.55;
  }
  mesh.castShadow = shouldCastShadow;
  mesh.receiveShadow = true;
  if (options.outline) addEdgeOutline(mesh, geo, '#1a202c', 0.22);
  parent.add(mesh);
  return mesh;
}

function buildFurnitureVisual(object: SceneObject, t: SceneTransform): THREE.Group {
  const g = object.geometry;
  const W = Math.max(0.2, g.width * t.scale);
  const H = Math.max(0.2, g.height * t.scale);
  const D = Math.max(0.2, g.depth * t.scale);
  const group = new THREE.Group();
  group.position.set(t.east, t.up, -t.north);
  group.rotation.y = (-t.rotation * Math.PI) / 180;

  const woodDark = shadeColor(object.color, -0.22);
  const n = object.name;
  if (/床|榻|病床|bed/i.test(n)) {
    const isHospital = /病床|无菌/i.test(n);
    const legH = H * 0.28;
    const matH = H * 0.34;
    addLocalPart(group, new THREE.BoxGeometry(W, legH, D), isHospital ? '#cbd5e1' : woodDark, 0, legH / 2, 0);
    addLocalPart(
      group,
      new THREE.BoxGeometry(W * 0.92, matH, D * 0.92),
      isHospital ? '#f8fafc' : '#f1ede4',
      0,
      legH + matH / 2,
      D * 0.02,
      { outline: true },
    );
    addLocalPart(
      group,
      new THREE.BoxGeometry(W, H * 0.95, D * 0.08),
      isHospital ? '#94a3b8' : woodDark,
      0,
      (H * 0.95) / 2,
      -D * 0.45,
      { outline: true },
    );
    addLocalPart(
      group,
      new THREE.BoxGeometry(W * 0.36, H * 0.16, D * 0.2),
      '#ffffff',
      -W * 0.22,
      legH + matH + H * 0.08,
      -D * 0.3,
    );
    addLocalPart(
      group,
      new THREE.BoxGeometry(W * 0.36, H * 0.16, D * 0.2),
      '#ffffff',
      W * 0.22,
      legH + matH + H * 0.08,
      -D * 0.3,
    );
    if (isHospital) {
      addLocalPart(group, new THREE.BoxGeometry(W, H * 0.65, D * 0.06), '#94a3b8', 0, H * 0.325, D * 0.45);
      addLocalPart(group, new THREE.CylinderGeometry(0.03, 0.03, H * 1.4, 6), '#cbd5e1', -W * 0.46, H * 0.7, -D * 0.42, { metalness: 0.4 });
    }
  } else if (/灶|厨|炉|水池|洗手|stove|sink/i.test(n)) {
    const baseH = H * 0.85;
    addLocalPart(group, new THREE.BoxGeometry(W, baseH, D), object.color, 0, baseH / 2, 0, { outline: true });
    addLocalPart(group, new THREE.BoxGeometry(W * 1.02, H * 0.1, D * 1.02), '#e2e8f0', 0, baseH + H * 0.05, 0, { outline: true });
    if (/水池|洗手|sink/i.test(n)) {
      addLocalPart(group, new THREE.BoxGeometry(W * 0.65, H * 0.08, D * 0.62), '#38bdf8', 0, baseH + H * 0.08, 0, { roughness: 0.2 });
      addLocalPart(group, new THREE.CylinderGeometry(0.04, 0.04, H * 0.32, 6), '#cbd5e1', -W * 0.25, baseH + H * 0.2, -D * 0.35, { metalness: 0.5 });
      addLocalPart(group, new THREE.CylinderGeometry(0.04, 0.04, H * 0.32, 6), '#cbd5e1', W * 0.25, baseH + H * 0.2, -D * 0.35, { metalness: 0.5 });
    } else {
      const rPot = Math.max(0.18, Math.min(W, D) * 0.24);
      addLocalPart(group, new THREE.CylinderGeometry(rPot, rPot * 0.85, H * 0.18, 12), '#1e293b', -W * 0.24, baseH + H * 0.16, 0, { metalness: 0.4 });
      addLocalPart(group, new THREE.CylinderGeometry(rPot * 0.9, rPot * 0.75, H * 0.16, 12), '#334155', W * 0.24, baseH + H * 0.15, 0, { metalness: 0.4 });
    }
  } else if (/楼梯|台阶|stair/i.test(n)) {
    const steps = 6;
    for (let i = 0; i < steps; i++) {
      const sh = H * ((i + 1) / steps);
      const sz = -D / 2 + (D * (i + 0.5)) / steps;
      addLocalPart(group, new THREE.BoxGeometry(W, sh, D / steps + 0.02), i % 2 === 0 ? object.color : woodDark, 0, sh / 2, sz, { outline: true });
    }
  } else if (/画架|画板|easel/i.test(n)) {
    addLocalPart(group, new THREE.BoxGeometry(W * 0.1, H, D * 0.14), woodDark, -W * 0.35, H / 2, 0);
    addLocalPart(group, new THREE.BoxGeometry(W * 0.1, H, D * 0.14), woodDark, W * 0.35, H / 2, 0);
    addLocalPart(group, new THREE.BoxGeometry(W * 0.1, H * 0.9, D * 0.14), woodDark, 0, H * 0.45, -D * 0.36);
    const canvas = addLocalPart(group, new THREE.BoxGeometry(W * 0.85, H * 0.48, 0.08), '#fef3c7', 0, H * 0.62, D * 0.08, { outline: true });
    canvas.rotation.x = -0.18;
  } else if (/大提琴|谱架|琴|cello|music/i.test(n)) {
    if (/谱架|music/i.test(n)) {
      addLocalPart(group, new THREE.CylinderGeometry(0.03, 0.04, H * 0.85, 6), '#334155', 0, H * 0.425, 0, { metalness: 0.5 });
      const desk = addLocalPart(group, new THREE.BoxGeometry(W, H * 0.28, 0.06), '#f8fafc', 0, H * 0.85, 0, { outline: true });
      desk.rotation.x = -0.5;
    } else {
      addLocalPart(group, new THREE.CylinderGeometry(Math.min(W, D) * 0.36, Math.min(W, D) * 0.42, H * 0.52, 10), '#9a3412', 0, H * 0.38, 0, { outline: true });
      addLocalPart(group, new THREE.BoxGeometry(Math.min(W, D) * 0.16, H * 0.44, 0.08), '#451a03', 0, H * 0.78, 0);
      addLocalPart(group, new THREE.CylinderGeometry(0.02, 0.02, H * 0.22, 6), '#cbd5e1', 0, H * 0.11, 0, { metalness: 0.5 });
    }
  } else if (/书架|古籍|书山|货架|bookshelf/i.test(n)) {
    addLocalPart(group, new THREE.BoxGeometry(W, H, D), woodDark, 0, H / 2, 0, { outline: true });
    const palette = ['#b91c1c', '#1d4ed8', '#d97706', '#047857', '#e2e8f0'];
    for (let row = 0; row < 3; row++) {
      const sy = H * (0.24 + row * 0.28);
      addLocalPart(group, new THREE.BoxGeometry(W * 0.92, H * 0.18, D * 0.82), palette[row % palette.length]!, 0, sy, D * 0.06, { outline: true });
    }
  } else if (/电闸|配电|电表/i.test(n)) {
    addLocalPart(group, new THREE.BoxGeometry(W, H, D), '#64748b', 0, H / 2, 0, { outline: true, metalness: 0.3 });
    addLocalPart(group, new THREE.BoxGeometry(W * 0.25, H * 0.12, 0.06), '#ef4444', 0, H * 0.72, D * 0.51, { emissive: '#ef4444', emissiveIntensity: 0.9 });
  } else if (/桌|台|案|table|desk/i.test(n)) {
    const isHeavy = /会议桌|审判台/i.test(n);
    const topH = Math.max(0.08, H * 0.16);
    const legH = H - topH;
    addLocalPart(group, new THREE.BoxGeometry(W, topH, D), object.color, 0, H - topH / 2, 0, { outline: true });
    if (isHeavy) {
      addLocalPart(group, new THREE.BoxGeometry(W * 0.86, legH, D * 0.76), woodDark, 0, legH / 2, 0, { outline: true });
    } else {
      const lw = Math.min(0.16, W * 0.14);
      const ld = Math.min(0.16, D * 0.14);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addLocalPart(
            group,
            new THREE.BoxGeometry(lw, legH, ld),
            woodDark,
            sx * (W / 2 - lw * 0.7),
            legH / 2,
            sz * (D / 2 - ld * 0.7),
          );
        }
      }
    }
  } else if (/沙发|长椅|长凳|sofa|bench|couch/i.test(n)) {
    addLocalPart(group, new THREE.BoxGeometry(W, H * 0.45, D), object.color, 0, H * 0.225, 0, { outline: true });
    addLocalPart(group, new THREE.BoxGeometry(W, H * 0.92, D * 0.24), woodDark, 0, H * 0.46, -D * 0.38);
    addLocalPart(group, new THREE.BoxGeometry(W * 0.14, H * 0.65, D), woodDark, -W * 0.43, H * 0.325, 0);
    addLocalPart(group, new THREE.BoxGeometry(W * 0.14, H * 0.65, D), woodDark, W * 0.43, H * 0.325, 0);
  } else if (/柜|架|橱|箱|cabinet|shelf|wardrobe/i.test(n)) {
    addLocalPart(group, new THREE.BoxGeometry(W, H, D), object.color, 0, H / 2, 0, { outline: true });
    addLocalPart(
      group,
      new THREE.BoxGeometry(W * 1.02, Math.max(0.06, H * 0.08), D * 1.02),
      woodDark,
      0,
      H - Math.max(0.06, H * 0.08) / 2,
      0,
    );
  } else if (/椅|凳|chair|stool/i.test(n)) {
    const seatY = H * 0.48;
    addLocalPart(group, new THREE.BoxGeometry(W, H * 0.14, D), object.color, 0, seatY, 0, { outline: true });
    addLocalPart(group, new THREE.BoxGeometry(W, H * 0.52, D * 0.16), woodDark, 0, seatY + H * 0.26, -D * 0.42);
    addLocalPart(group, new THREE.BoxGeometry(W * 0.14, seatY, D * 0.14), woodDark, -W * 0.36, seatY / 2, -D * 0.36);
    addLocalPart(group, new THREE.BoxGeometry(W * 0.14, seatY, D * 0.14), woodDark, W * 0.36, seatY / 2, -D * 0.36);
    addLocalPart(group, new THREE.BoxGeometry(W * 0.14, seatY, D * 0.14), woodDark, -W * 0.36, seatY / 2, D * 0.36);
    addLocalPart(group, new THREE.BoxGeometry(W * 0.14, seatY, D * 0.14), woodDark, W * 0.36, seatY / 2, D * 0.36);
  } else {
    addLocalPart(group, new THREE.BoxGeometry(W, H, D), object.color, 0, H / 2, 0, {
      outline: true,
    });
  }
  return group;
}

function buildTreeVisual(object: SceneObject, t: SceneTransform): THREE.Group {
  const g = object.geometry;
  const W = Math.max(0.4, g.width * t.scale);
  const H = Math.max(0.4, g.height * t.scale);
  const D = Math.max(0.4, g.depth * t.scale);
  const r = Math.min(W, D) * 0.5;
  const group = new THREE.Group();
  group.position.set(t.east, t.up, -t.north);
  group.rotation.y = (-t.rotation * Math.PI) / 180;
  const n = object.name;

  if (/花坛|绿篱|灌木|草坪|花箱|flowerbed|hedge/i.test(n)) {
    const curbH = Math.min(0.42, H * 0.45);
    addLocalPart(group, new THREE.BoxGeometry(W, curbH, D), '#94a3b8', 0, curbH / 2, 0, { roughness: 0.9, outline: true });
    addLocalPart(group, new THREE.BoxGeometry(W * 0.9, H * 0.48, D * 0.84), object.color, 0, curbH + H * 0.24, 0, { roughness: 0.86 });
    const count = 3;
    for (let i = 0; i < count; i++) {
      const fx = ((i - 1) * W) / 3.2;
      addLocalPart(group, new THREE.IcosahedronGeometry(Math.max(0.22, Math.min(W, D) * 0.24), 0), i % 2 === 0 ? '#f472b6' : '#fbbf24', fx, curbH + H * 0.45, 0, { roughness: 0.78 });
    }
    return group;
  }

  if (/行道树|街树|梧桐|银杏/i.test(n)) {
    const pitW = Math.min(2.0, Math.max(1.1, r * 0.95));
    addLocalPart(group, new THREE.BoxGeometry(pitW, 0.16, pitW), '#78716c', 0, 0.08, 0, { roughness: 0.92, outline: true });
  }

  const trunkH = H * 0.44;
  addLocalPart(
    group,
    new THREE.CylinderGeometry(Math.max(0.08, r * 0.12), Math.max(0.12, r * 0.22), trunkH, 7),
    '#6c4f3d',
    0,
    trunkH / 2,
    0,
    { roughness: 0.92 },
  );

  if (/松|柏|杉|pine|cypress|fir/i.test(n)) {
    const tiers = [
      { y: H * 0.44, h: H * 0.36, rad: r * 0.96, c: shadeColor(object.color, -0.08) },
      { y: H * 0.62, h: H * 0.34, rad: r * 0.78, c: new THREE.Color(object.color) },
      { y: H * 0.78, h: H * 0.28, rad: r * 0.56, c: shadeColor(object.color, 0.06) },
      { y: H * 0.9, h: H * 0.22, rad: r * 0.34, c: shadeColor(object.color, 0.12) },
    ];
    for (const tier of tiers) {
      addLocalPart(group, new THREE.ConeGeometry(tier.rad, tier.h, 7), tier.c, 0, tier.y, 0, {
        roughness: 0.86,
      });
    }
  } else if (/柳|willow/i.test(n)) {
    const offsets: [number, number, number, number][] = [
      [0, H * 0.68, 0, r * 0.74],
      [-r * 0.46, H * 0.56, r * 0.25, r * 0.54],
      [r * 0.46, H * 0.54, -r * 0.25, r * 0.54],
      [r * 0.2, H * 0.58, r * 0.46, r * 0.5],
      [-r * 0.2, H * 0.58, -r * 0.46, r * 0.5],
    ];
    for (const [cx, cy, cz, cr] of offsets) {
      const m = addLocalPart(group, new THREE.CylinderGeometry(cr * 0.72, cr * 0.95, H * 0.38, 7), shadeColor(object.color, cy > H * 0.6 ? 0.05 : -0.06), cx, cy, cz, { roughness: 0.88 });
      void m;
    }
  } else {
    const hasBlossoms = /桂花|樱|桃|梅|花|blossom/i.test(n);
    const crownClusters: [number, number, number, number, number][] = [
      [0, H * 0.62, 0, r * 0.82, -0.06],
      [-r * 0.36, H * 0.58, r * 0.22, r * 0.56, -0.02],
      [r * 0.38, H * 0.6, -r * 0.2, r * 0.58, 0.04],
      [r * 0.12, H * 0.76, r * 0.18, r * 0.62, 0.09],
    ];
    for (const [cx, cy, cz, cr, dl] of crownClusters) {
      addLocalPart(
        group,
        new THREE.IcosahedronGeometry(Math.max(0.25, cr), 1),
        shadeColor(object.color, dl),
        cx,
        cy,
        cz,
        { roughness: 0.84 },
      );
    }
    if (hasBlossoms) {
      addLocalPart(group, new THREE.IcosahedronGeometry(Math.max(0.2, r * 0.36), 0), '#fbbf24', -r * 0.22, H * 0.82, r * 0.24, { roughness: 0.72 });
      addLocalPart(group, new THREE.IcosahedronGeometry(Math.max(0.2, r * 0.32), 0), '#f59e0b', r * 0.28, H * 0.74, -r * 0.22, { roughness: 0.72 });
    }
  }
  return group;
}

function buildFenceVisual(
  object: SceneObject,
  t: SceneTransform,
  reader: TerrainReader,
): THREE.Group {
  const group = new THREE.Group();
  const h = object.geometry.height * t.scale;
  const copingColor = shadeColor(object.color, -0.22);

  if (object.geometry.type === 'PATH') {
    const pts = pathPoints(object).map((p) => transformPoint(p, t));
    const thickness = Math.max(0.35, Math.min(object.geometry.width * t.scale, 2.2));
    const heightAt = (e: number, n: number) => {
      if (object.anchor !== 'FOLLOW_TERRAIN') return t.up;
      const sample = sampleHeight(reader, e, n);
      return sample.status === 'VALID' ? sample.elevation + object.transform.up : t.up;
    };
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      const len = Math.hypot(b.east - a.east, b.north - a.north);
      if (len < 0.1) continue;
      const midE = (a.east + b.east) / 2;
      const midN = (a.north + b.north) / 2;
      const baseY = heightAt(midE, midN);
      const yaw = Math.atan2(b.north - a.north, b.east - a.east);

      const wallGeo = new THREE.BoxGeometry(len, h, thickness);
      const wall = new THREE.Mesh(
        wallGeo,
        new THREE.MeshStandardMaterial({ color: object.color, roughness: 0.86 }),
      );
      wall.position.set(midE, baseY + h / 2, -midN);
      wall.rotation.y = yaw;
      wall.castShadow = h >= 1.2;
      wall.receiveShadow = true;
      addEdgeOutline(wall, wallGeo, '#1f2937', 0.18);
      group.add(wall);

      const capGeo = new THREE.BoxGeometry(len + 0.06, Math.min(0.18, h * 0.16), thickness + 0.14);
      const cap = new THREE.Mesh(
        capGeo,
        new THREE.MeshStandardMaterial({ color: copingColor, roughness: 0.78 }),
      );
      cap.position.set(midE, baseY + h + Math.min(0.09, h * 0.08), -midN);
      cap.rotation.y = yaw;
      cap.castShadow = false;
      group.add(cap);
    }
    return group;
  }

  const geo = sceneObjectGeometry(object, t, reader);
  const wall = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ color: object.color, roughness: 0.86 }),
  );
  wall.castShadow = object.geometry.height * t.scale >= 1.2;
  wall.receiveShadow = true;
  addEdgeOutline(group, geo, '#1f2937', 0.22);
  group.add(wall);
  return group;
}

function buildObstacleVisual(
  object: SceneObject,
  t: SceneTransform,
  reader: TerrainReader,
): THREE.Group {
  const g = object.geometry;
  if (g.type === 'POLYGON' || g.type === 'PATH') {
    const geo = sceneObjectGeometry(object, t, reader);
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({ color: object.color, roughness: 0.85, side: THREE.DoubleSide }),
    );
    mesh.castShadow = g.height * t.scale >= 1.0;
    mesh.receiveShadow = true;
    const group = new THREE.Group();
    group.add(mesh);
    addEdgeOutline(group, geo, '#1f2937', 0.2);
    return group;
  }

  const W = Math.max(0.2, g.width * t.scale);
  const H = Math.max(0.12, g.height * t.scale);
  const D = Math.max(0.2, g.depth * t.scale);
  const group = new THREE.Group();
  group.position.set(t.east, t.up, -t.north);
  group.rotation.y = (-t.rotation * Math.PI) / 180;
  const n = object.name;

  if (/大门|门楼|牌坊|门洞|拱门|gate|arch/i.test(n)) {
    const colW = Math.max(0.35, W * 0.16);
    const colH = H * 0.72;
    const roofH = H - colH;
    addLocalPart(group, new THREE.BoxGeometry(colW, colH, D * 0.82), object.color, -W / 2 + colW / 2, colH / 2, 0, { outline: true });
    addLocalPart(group, new THREE.BoxGeometry(colW, colH, D * 0.82), object.color, W / 2 - colW / 2, colH / 2, 0, { outline: true });
    addLocalPart(group, new THREE.BoxGeometry(W - colW * 1.8, colH * 0.88, D * 0.22), '#2b1810', 0, colH * 0.44, 0, { outline: true });
    addLocalPart(group, new THREE.BoxGeometry(W * 1.06, roofH, D * 1.12), shadeColor(object.color, -0.22), 0, colH + roofH / 2, 0, { outline: true });
  } else if (/垃圾桶|果皮箱|分类垃圾|trash|bin/i.test(n)) {
    addLocalPart(group, new THREE.BoxGeometry(W, H * 0.1, D), '#94a3b8', 0, H * 0.05, 0);
    addLocalPart(group, new THREE.BoxGeometry(W * 0.42, H * 0.72, D * 0.82), '#1d4ed8', -W * 0.25, H * 0.46, 0, { outline: true });
    addLocalPart(group, new THREE.BoxGeometry(W * 0.42, H * 0.72, D * 0.82), object.color, W * 0.25, H * 0.46, 0, { outline: true });
    addLocalPart(group, new THREE.BoxGeometry(W * 0.96, H * 0.16, D * 0.88), '#1e293b', 0, H * 0.9, 0, { outline: true });
  } else if (/公交站|候车亭|bus/i.test(n)) {
    addLocalPart(group, new THREE.BoxGeometry(W, 0.12, D), '#cbd5e1', 0, 0.06, 0);
    addLocalPart(group, new THREE.CylinderGeometry(0.08, 0.09, H * 0.92, 8), '#475569', -W * 0.4, H * 0.46, -D * 0.34, { metalness: 0.4 });
    addLocalPart(group, new THREE.CylinderGeometry(0.08, 0.09, H * 0.92, 8), '#475569', W * 0.4, H * 0.46, -D * 0.34, { metalness: 0.4 });
    addLocalPart(group, new THREE.BoxGeometry(W * 0.78, H * 0.56, 0.08), '#93c5fd', 0, H * 0.54, -D * 0.34, { opacity: 0.65, roughness: 0.2 });
    addLocalPart(group, new THREE.BoxGeometry(W, H * 0.12, D * 0.94), '#334155', 0, H * 0.94, 0, { outline: true });
    addLocalPart(group, new THREE.BoxGeometry(W * 0.6, H * 0.16, D * 0.36), '#b45309', 0, H * 0.24, 0.04, { outline: true });
  } else if (/座椅|公园椅|长椅|木椅|凉椅|bench/i.test(n)) {
    const legH = H * 0.46;
    addLocalPart(group, new THREE.BoxGeometry(W * 0.08, legH, D * 0.82), '#1e293b', -W * 0.42, legH / 2, 0, { metalness: 0.35 });
    addLocalPart(group, new THREE.BoxGeometry(W * 0.08, legH, D * 0.82), '#1e293b', W * 0.42, legH / 2, 0, { metalness: 0.35 });
    addLocalPart(group, new THREE.BoxGeometry(W, H * 0.12, D * 0.78), object.color, 0, legH + H * 0.06, D * 0.08, { outline: true });
    addLocalPart(group, new THREE.BoxGeometry(W, H * 0.38, D * 0.16), shadeColor(object.color, -0.15), 0, legH + H * 0.32, -D * 0.36, { outline: true });
  } else if (/摊|书摊|夜市|肉案|餐车|馄饨车|雨棚|凉棚|stall|cart/i.test(n)) {
    const isCart = /餐车|馄饨车|三轮|cart/i.test(n);
    if (isCart) {
      addLocalPart(group, new THREE.BoxGeometry(W * 0.9, H * 0.46, D * 0.88), object.color, 0, H * 0.38, 0, { outline: true });
      addLocalPart(group, new THREE.BoxGeometry(W * 0.94, H * 0.08, D * 0.92), '#d97706', 0, H * 0.64, 0);
      addLocalPart(group, new THREE.CylinderGeometry(Math.min(W, D) * 0.18, Math.min(W, D) * 0.18, H * 0.22, 10), '#cbd5e1', -W * 0.2, H * 0.78, 0, { metalness: 0.4 });
      addLocalPart(group, new THREE.BoxGeometry(W * 0.86, H * 0.26, 0.08), '#fef08a', 0, H * 0.86, D * 0.36, { emissive: '#f59e0b', emissiveIntensity: 0.7 });
      const wr = Math.max(0.18, Math.min(W, D) * 0.18);
      for (const sx of [-1, 1]) {
        const wMesh = addLocalPart(group, new THREE.CylinderGeometry(wr, wr, 0.14, 10), '#111827', sx * (W * 0.44), wr, D * 0.24);
        wMesh.rotation.z = Math.PI / 2;
      }
    } else {
      const counterH = H * 0.42;
      addLocalPart(group, new THREE.BoxGeometry(W * 0.92, counterH, D * 0.82), object.color, 0, counterH / 2, 0, { outline: true });
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addLocalPart(group, new THREE.CylinderGeometry(0.05, 0.05, H * 0.92, 6), '#475569', sx * W * 0.44, H * 0.46, sz * D * 0.42);
        }
      }
      addLocalPart(group, new THREE.BoxGeometry(W * 1.04, H * 0.12, D * 1.04), '#dc2626', 0, H * 0.92, 0, { outline: true });
      addLocalPart(group, new THREE.BoxGeometry(W * 0.35, H * 0.18, D * 0.35), '#fef3c7', -W * 0.2, counterH + H * 0.09, 0);
      addLocalPart(group, new THREE.BoxGeometry(W * 0.28, H * 0.14, D * 0.32), '#38bdf8', W * 0.2, counterH + H * 0.07, 0);
    }
  } else if (/邮筒|消防栓|配电箱|电话亭|报刊亭|hydrant|mailbox/i.test(n)) {
    if (/邮筒|mailbox/i.test(n)) {
      const r = Math.max(0.16, Math.min(W, D) * 0.42);
      addLocalPart(group, new THREE.CylinderGeometry(r, r * 1.05, H * 0.8, 12), '#15803d', 0, H * 0.4, 0, { outline: true });
      addLocalPart(group, new THREE.SphereGeometry(r * 1.05, 10, 8), '#166534', 0, H * 0.82, 0);
    } else if (/消防栓|hydrant/i.test(n)) {
      const r = Math.max(0.14, Math.min(W, D) * 0.38);
      addLocalPart(group, new THREE.CylinderGeometry(r, r * 1.15, H * 0.82, 10), '#dc2626', 0, H * 0.41, 0, { outline: true });
      addLocalPart(group, new THREE.BoxGeometry(r * 2.6, r * 0.7, r * 0.7), '#b91c1c', 0, H * 0.65, 0);
      addLocalPart(group, new THREE.SphereGeometry(r * 0.9, 8, 6), '#dc2626', 0, H * 0.86, 0);
    } else {
      addLocalPart(group, new THREE.BoxGeometry(W, H, D), object.color, 0, H / 2, 0, { outline: true, metalness: 0.22 });
      addLocalPart(group, new THREE.BoxGeometry(W * 0.7, H * 0.2, D * 1.02), '#475569', 0, H * 0.72, 0);
    }
  } else if (/电动|单车|自行|摩托|bike/i.test(n)) {
    const wr = Math.max(0.22, H * 0.26);
    for (const sz of [-1, 1]) {
      const wMesh = addLocalPart(group, new THREE.CylinderGeometry(wr, wr, 0.14, 10), '#1f2937', 0, wr, sz * D * 0.34);
      wMesh.rotation.z = Math.PI / 2;
    }
    addLocalPart(group, new THREE.BoxGeometry(W * 0.46, H * 0.36, D * 0.68), object.color, 0, wr + H * 0.18, 0, { outline: true });
    addLocalPart(group, new THREE.BoxGeometry(W * 0.85, H * 0.1, 0.14), '#334155', 0, H * 0.78, -D * 0.28);
    if (/外卖|delivery/i.test(n)) {
      addLocalPart(group, new THREE.BoxGeometry(W * 0.72, H * 0.42, D * 0.34), '#facc15', 0, H * 0.72, D * 0.26, { outline: true });
    }
  } else if (/脚手架|壁画|涂鸦|招牌|广告牌|scaffold|mural/i.test(n)) {
    if (/脚手架|scaffold/i.test(n)) {
      const cols = 3;
      const tiers = 3;
      for (let cIdx = 0; cIdx < cols; cIdx++) {
        const px = -W * 0.42 + (W * 0.84 * cIdx) / (cols - 1);
        for (const sz of [-D * 0.36, D * 0.36]) {
          addLocalPart(group, new THREE.CylinderGeometry(0.06, 0.06, H, 6), '#94a3b8', px, H / 2, sz, { metalness: 0.45 });
        }
      }
      for (let tIdx = 1; tIdx <= tiers; tIdx++) {
        addLocalPart(group, new THREE.BoxGeometry(W, 0.1, D * 0.82), '#d97706', 0, (H * tIdx) / (tiers + 0.3), 0, { outline: true });
      }
    } else {
      addLocalPart(group, new THREE.BoxGeometry(W, H, D * 0.76), object.color, 0, H / 2, 0, { outline: true });
      addLocalPart(group, new THREE.BoxGeometry(W * 0.72, H * 0.56, D * 0.82), '#f59e0b', 0, H * 0.54, 0, { emissive: '#b45309', emissiveIntensity: 0.45 });
    }
  } else if (/桥|高架|bridge/i.test(n)) {
    const deckH = Math.max(0.6, H * 0.26);
    addLocalPart(group, new THREE.BoxGeometry(W, deckH, D), '#64748b', 0, H - deckH / 2, 0, { outline: true });
    addLocalPart(group, new THREE.BoxGeometry(W, H * 0.16, 0.24), '#cbd5e1', 0, H + H * 0.08, -D / 2 + 0.14);
    addLocalPart(group, new THREE.BoxGeometry(W, H * 0.16, 0.24), '#cbd5e1', 0, H + H * 0.08, D / 2 - 0.14);
    for (const px of [-W * 0.32, 0, W * 0.32]) {
      addLocalPart(group, new THREE.BoxGeometry(Math.max(1.4, W * 0.06), H - deckH, D * 0.72), '#475569', px, (H - deckH) / 2, 0);
    }
  } else if (/花坛|绿篱|灌木|花箱|flowerbed|hedge/i.test(n)) {
    const curbH = Math.min(0.42, H * 0.45);
    addLocalPart(group, new THREE.BoxGeometry(W, curbH, D), '#94a3b8', 0, curbH / 2, 0, { outline: true });
    addLocalPart(group, new THREE.BoxGeometry(W * 0.9, H * 0.48, D * 0.84), object.color, 0, curbH + H * 0.24, 0);
    addLocalPart(group, new THREE.IcosahedronGeometry(Math.max(0.2, Math.min(W, D) * 0.24), 0), '#f472b6', 0, curbH + H * 0.48, 0);
  } else if (/车|轿|公交|卡车|救护|船|car|van|boat|ambulance/i.test(n)) {
    const isBoat = /船|boat/i.test(n);
    if (isBoat) {
      addLocalPart(group, new THREE.BoxGeometry(W, H * 0.48, D), object.color, 0, H * 0.24, 0, { outline: true });
      addLocalPart(group, new THREE.BoxGeometry(W * 0.7, H * 0.42, D * 0.36), '#f8fafc', 0, H * 0.68, -D * 0.16, { outline: true });
    } else {
      const wheelR = Math.max(0.22, Math.min(H * 0.24, D * 0.14));
      addLocalPart(group, new THREE.BoxGeometry(W, H * 0.46, D), object.color, 0, wheelR + H * 0.22, 0, { outline: true });
      addLocalPart(group, new THREE.BoxGeometry(W * 0.86, H * 0.4, D * 0.56), shadeColor(object.color, 0.12), 0, wheelR + H * 0.64, -D * 0.04, { outline: true });
      addLocalPart(group, new THREE.BoxGeometry(W * 0.88, H * 0.24, D * 0.52), '#1e293b', 0, wheelR + H * 0.64, -D * 0.04, { roughness: 0.2 });
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const wMesh = addLocalPart(group, new THREE.CylinderGeometry(wheelR, wheelR, 0.22, 10), '#111827', sx * (W * 0.46), wheelR, sz * (D * 0.32));
          wMesh.rotation.z = Math.PI / 2;
        }
      }
      if (/救护|ambulance/i.test(n)) {
        addLocalPart(group, new THREE.BoxGeometry(W * 0.45, 0.18, 0.3), '#3b82f6', -W * 0.18, wheelR + H * 0.9, 0, { emissive: '#3b82f6', emissiveIntensity: 1.4 });
        addLocalPart(group, new THREE.BoxGeometry(W * 0.45, 0.18, 0.3), '#ef4444', W * 0.18, wheelR + H * 0.9, 0, { emissive: '#ef4444', emissiveIntensity: 1.4 });
      }
    }
  } else if (/路灯|灯笼|灯柱|街灯|lamp|lantern/i.test(n)) {
    const isLantern = /灯笼|lantern/i.test(n);
    const poleW = Math.max(0.12, Math.min(W, D) * 0.18);
    const poleH = H * 0.86;
    if (isLantern) {
      addLocalPart(group, new THREE.CylinderGeometry(poleW * 0.4, poleW * 0.5, poleH, 8), '#451a03', 0, poleH / 2, 0);
      addLocalPart(group, new THREE.BoxGeometry(W * 0.8, 0.1, 0.1), '#451a03', 0, poleH, 0);
      addLocalPart(
        group,
        new THREE.SphereGeometry(Math.max(0.28, Math.min(W, D) * 0.46), 10, 8),
        '#ef4444',
        W * 0.22,
        H * 0.78,
        0,
        { emissive: '#ff5a36', emissiveIntensity: 1.35, roughness: 0.35 },
      );
    } else {
      addLocalPart(group, new THREE.CylinderGeometry(poleW * 0.95, poleW * 1.15, H * 0.14, 8), '#1f2937', 0, H * 0.07, 0);
      addLocalPart(group, new THREE.CylinderGeometry(poleW * 0.42, poleW * 0.65, poleH, 8), '#2c313a', 0, poleH / 2, 0);
      addLocalPart(group, new THREE.BoxGeometry(Math.max(0.65, W * 0.9), 0.1, 0.1), '#2c313a', W * 0.28, H * 0.92, 0);
      addLocalPart(
        group,
        new THREE.SphereGeometry(Math.max(0.22, Math.min(W, D) * 0.34), 10, 8),
        '#ffe194',
        W * 0.64,
        H * 0.89,
        0,
        { emissive: '#ffbf59', emissiveIntensity: 1.3, roughness: 0.3 },
      );
    }
  } else if (/井|亭|碑|塔|水池|洗手台|雕塑|well|pavilion/i.test(n)) {
    if (/亭|pavilion/i.test(n)) {
      const colH = H * 0.65;
      const pillar = Math.max(0.22, Math.min(W, D) * 0.09);
      addLocalPart(group, new THREE.BoxGeometry(W * 0.96, 0.24, D * 0.96), '#a8a29e', 0, 0.12, 0);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addLocalPart(group, new THREE.BoxGeometry(pillar, colH, pillar), '#7f2d2d', sx * (W * 0.38), 0.12 + colH / 2, sz * (D * 0.38));
        }
      }
      addLocalPart(
        group,
        new THREE.ConeGeometry(Math.max(W, D) * 0.68, H * 0.35, 4),
        shadeColor(object.color, -0.25),
        0,
        0.12 + colH + H * 0.175,
        0,
        { outline: true },
      );
    } else if (/水池|洗手台/i.test(n)) {
      addLocalPart(group, new THREE.BoxGeometry(W, H * 0.85, D), object.color, 0, H * 0.425, 0, { outline: true });
      addLocalPart(group, new THREE.BoxGeometry(W * 0.84, H * 0.12, D * 0.78), '#38bdf8', 0, H * 0.86, 0, { roughness: 0.15 });
      addLocalPart(group, new THREE.CylinderGeometry(0.05, 0.05, H * 0.28, 6), '#94a3b8', 0, H * 0.96, -D * 0.34, { metalness: 0.5 });
    } else {
      addLocalPart(
        group,
        new THREE.CylinderGeometry(Math.min(W, D) * 0.44, Math.min(W, D) * 0.48, H * 0.75, 10),
        object.color,
        0,
        H * 0.375,
        0,
        { outline: true },
      );
      addLocalPart(
        group,
        new THREE.CylinderGeometry(Math.min(W, D) * 0.5, Math.min(W, D) * 0.5, H * 0.18, 10),
        shadeColor(object.color, -0.18),
        0,
        H * 0.84,
        0,
      );
      addLocalPart(group, new THREE.CylinderGeometry(Math.min(W, D) * 0.34, Math.min(W, D) * 0.34, 0.06, 10), '#0ea5e9', 0, H * 0.93, 0, { roughness: 0.15 });
    }
  } else if (H <= 0.45) {
    // Courtyard slab / stone paving pad
    const slabGeo = new THREE.BoxGeometry(W, H, D);
    const slab = new THREE.Mesh(
      slabGeo,
      new THREE.MeshStandardMaterial({ color: object.color, roughness: 0.92 }),
    );
    slab.position.set(0, H / 2, 0);
    slab.receiveShadow = true;
    addEdgeOutline(slab, slabGeo, '#1f2937', 0.18);
    group.add(slab);
  } else {
    addLocalPart(group, new THREE.BoxGeometry(W, H, D), object.color, 0, H / 2, 0, {
      outline: true,
    });
  }
  return group;
}

function buildPathOrWaterVisual(
  object: SceneObject,
  t: SceneTransform,
  reader: TerrainReader,
): THREE.Group {
  const group = new THREE.Group();
  const isWater = object.kind === 'RIVER' || object.kind === 'LAKE';
  const geo = sceneObjectGeometry(object, t, reader);
  const mat = new THREE.MeshStandardMaterial({
    color: object.color,
    roughness: isWater ? 0.15 : 0.9,
    metalness: isWater ? 0.12 : 0.02,
    transparent: isWater,
    opacity: isWater ? 0.86 : 1,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  group.add(mesh);

  if (isWater) {
    addEdgeOutline(group, geo, '#bfe3ff', 0.35);
  } else if (object.kind === 'ROAD' && object.geometry.type === 'PATH') {
    // Crisp road shoulder lines
    const pts = pathPoints(object).map((p) => transformPoint(p, t));
    const curbPos: number[] = [];
    for (const side of [-1, 1]) {
      for (let i = 1; i < pts.length; i++) {
        const prev = pts[i - 1]!;
        const curr = pts[i]!;
        for (const [p, a, b] of [
          [prev, prev, curr],
          [curr, prev, curr],
        ] as const) {
          const len = Math.hypot(b.east - a.east, b.north - a.north) || 1;
          const dx = ((-(b.north - a.north) / len) * object.geometry.width * t.scale) / 2;
          const dy = (((b.east - a.east) / len) * object.geometry.width * t.scale) / 2;
          const e = p.east + dx * side;
          const n = p.north + dy * side;
          const sample =
            object.anchor === 'FOLLOW_TERRAIN' ? sampleHeight(reader, e, n) : null;
          const y =
            sample && sample.status === 'VALID'
              ? sample.elevation + object.transform.up + 0.16
              : t.up + 0.16;
          curbPos.push(e, y, -n);
        }
      }
    }
    if (curbPos.length >= 6) {
      const cg = new THREE.BufferGeometry();
      cg.setAttribute('position', new THREE.Float32BufferAttribute(curbPos, 3));
      const curb = new THREE.LineSegments(
        cg,
        new THREE.LineBasicMaterial({ color: shadeColor(object.color, 0.18), transparent: true, opacity: 0.72 }),
      );
      curb.userData['skipPick'] = true;
      group.add(curb);
    }

    if (object.geometry.width * t.scale >= 8) {
      const centerPos: number[] = [];
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1]!;
        const b = pts[i]!;
        const segLen = Math.hypot(b.east - a.east, b.north - a.north);
        if (segLen < 1) continue;
        const cycle = 8.0;
        const dash = 3.8;
        for (let d = 0; d < segLen; d += cycle) {
          const u0 = d / segLen;
          const u1 = Math.min(1, (d + dash) / segLen);
          if (u1 <= u0 + 0.002) continue;
          const e0 = a.east + (b.east - a.east) * u0;
          const n0 = a.north + (b.north - a.north) * u0;
          const e1 = a.east + (b.east - a.east) * u1;
          const n1 = a.north + (b.north - a.north) * u1;
          const h0 = object.anchor === 'FOLLOW_TERRAIN' ? sampleHeight(reader, e0, n0) : null;
          const h1 = object.anchor === 'FOLLOW_TERRAIN' ? sampleHeight(reader, e1, n1) : null;
          const y0 = h0 && h0.status === 'VALID' ? h0.elevation + object.transform.up + 0.17 : t.up + 0.17;
          const y1 = h1 && h1.status === 'VALID' ? h1.elevation + object.transform.up + 0.17 : t.up + 0.17;
          centerPos.push(e0, y0, -n0, e1, y1, -n1);
        }
      }
      if (centerPos.length >= 6) {
        const dg = new THREE.BufferGeometry();
        dg.setAttribute('position', new THREE.Float32BufferAttribute(centerPos, 3));
        const laneColor = object.geometry.width * t.scale >= 12 ? '#eab308' : '#cbd5e1';
        const dashes = new THREE.LineSegments(
          dg,
          new THREE.LineBasicMaterial({ color: laneColor, transparent: true, opacity: 0.85 }),
        );
        dashes.userData['skipPick'] = true;
        group.add(dashes);
      }
    }
  }
  return group;
}

export interface BatchedFaceRange {
  readonly startFace: number;
  readonly endFace: number;
  readonly objectId: string;
}

interface MeshBatchBucket {
  readonly params: THREE.MeshStandardMaterialParameters;
  readonly castShadow: boolean;
  readonly receiveShadow: boolean;
  readonly positions: number[];
  readonly normals: number[];
  readonly colors: number[];
  readonly indices: number[];
  readonly faceRanges: { startFace: number; endFace: number; objectId: string }[];
  vertexCount: number;
  faceCount: number;
}

interface LineBatchBucket {
  readonly params: THREE.LineBasicMaterialParameters;
  readonly positions: number[];
  readonly colors: number[];
}

function quantStep(value: number, step: number): number {
  return Math.round(value / step) * step;
}

export function pickBatchedObjectId(hit: THREE.Intersection): string | null {
  const direct = hit.object.userData['objectId'];
  if (typeof direct === 'string' && direct.length > 0) return direct;
  const ranges = hit.object.userData['faceRanges'] as readonly BatchedFaceRange[] | undefined;
  const faceIndex = hit.faceIndex;
  if (!ranges || ranges.length === 0 || faceIndex === undefined || faceIndex === null || faceIndex < 0) return null;
  let lo = 0;
  let hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const range = ranges[mid]!;
    if (faceIndex < range.startFace) hi = mid - 1;
    else if (faceIndex >= range.endFace) lo = mid + 1;
    else return range.objectId;
  }
  return null;
}

function appendMeshToBuckets(
  buckets: Map<string, MeshBatchBucket>,
  mesh: THREE.Mesh,
  objectId: string,
  tmpPos: THREE.Vector3,
  tmpNorm: THREE.Vector3,
  tmpNormMat: THREE.Matrix3,
): void {
  const rawMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  if (!(rawMat instanceof THREE.MeshStandardMaterial)) return;
  const geo = mesh.geometry;
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
  const posAttr = geo.getAttribute('position');
  if (!posAttr || posAttr.count === 0) return;
  const normAttr = geo.getAttribute('normal');
  const colAttr = geo.getAttribute('color');
  const indexAttr = geo.getIndex();
  const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(posAttr.count / 3);
  if (triCount <= 0) return;

  const qRough = quantStep(rawMat.roughness, 0.25);
  const qMetal = quantStep(rawMat.metalness, 0.25);
  const qOpacity = rawMat.transparent ? quantStep(rawMat.opacity, 0.25) : 1;
  const emissiveHex = rawMat.emissiveIntensity > 0 ? rawMat.emissive.getHexString() : '000000';
  const qEmissive = emissiveHex === '000000' ? 0 : quantStep(rawMat.emissiveIntensity, 0.25);
  const castShadow = qEmissive > 0 ? false : mesh.castShadow;
  const receiveShadow = qEmissive > 0 ? false : mesh.receiveShadow;
  const key = [
    qRough.toFixed(2),
    qMetal.toFixed(2),
    rawMat.transparent ? 1 : 0,
    qOpacity.toFixed(2),
    rawMat.side,
    rawMat.polygonOffset ? 1 : 0,
    rawMat.polygonOffset ? rawMat.polygonOffsetFactor : 0,
    rawMat.polygonOffset ? rawMat.polygonOffsetUnits : 0,
    emissiveHex,
    qEmissive.toFixed(2),
    castShadow ? 1 : 0,
    receiveShadow ? 1 : 0,
  ].join('|');

  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = {
      params: {
        color: 0xffffff,
        vertexColors: true,
        roughness: qRough,
        metalness: qMetal,
        transparent: rawMat.transparent,
        opacity: qOpacity,
        side: rawMat.side,
        polygonOffset: rawMat.polygonOffset,
        polygonOffsetFactor: rawMat.polygonOffsetFactor,
        polygonOffsetUnits: rawMat.polygonOffsetUnits,
        ...(qEmissive > 0 ? { emissive: `#${emissiveHex}`, emissiveIntensity: qEmissive } : {}),
      },
      castShadow,
      receiveShadow,
      positions: [],
      normals: [],
      colors: [],
      indices: [],
      faceRanges: [],
      vertexCount: 0,
      faceCount: 0,
    };
    buckets.set(key, bucket);
  }

  const baseV = bucket.vertexCount;
  const startFace = bucket.faceCount;
  const matWorld = mesh.matrixWorld;
  tmpNormMat.getNormalMatrix(matWorld);
  const mr = rawMat.color.r;
  const mg = rawMat.color.g;
  const mb = rawMat.color.b;

  for (let i = 0; i < posAttr.count; i++) {
    tmpPos.set(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i)).applyMatrix4(matWorld);
    bucket.positions.push(tmpPos.x, tmpPos.y, tmpPos.z);

    if (normAttr) {
      tmpNorm.set(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i)).applyMatrix3(tmpNormMat);
      if (tmpNorm.lengthSq() > 1e-12) tmpNorm.normalize();
      else tmpNorm.set(0, 1, 0);
    } else {
      tmpNorm.set(0, 1, 0);
    }
    bucket.normals.push(tmpNorm.x, tmpNorm.y, tmpNorm.z);

    if (colAttr) {
      bucket.colors.push(colAttr.getX(i) * mr, colAttr.getY(i) * mg, colAttr.getZ(i) * mb);
    } else {
      bucket.colors.push(mr, mg, mb);
    }
  }

  const flipWinding = matWorld.determinant() < 0;
  for (let t = 0; t < triCount; t++) {
    const a = indexAttr ? indexAttr.getX(t * 3) : t * 3;
    const b = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
    const c = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;
    if (flipWinding) bucket.indices.push(baseV + a, baseV + c, baseV + b);
    else bucket.indices.push(baseV + a, baseV + b, baseV + c);
    bucket.faceCount++;
  }

  bucket.vertexCount += posAttr.count;
  const prev = bucket.faceRanges[bucket.faceRanges.length - 1];
  if (prev && prev.objectId === objectId && prev.endFace === startFace) {
    prev.endFace = bucket.faceCount;
  } else {
    bucket.faceRanges.push({ startFace, endFace: bucket.faceCount, objectId });
  }
}

function appendLinesToBuckets(
  buckets: Map<string, LineBatchBucket>,
  lines: THREE.LineSegments,
  tmpPos: THREE.Vector3,
): void {
  const rawMat = Array.isArray(lines.material) ? lines.material[0] : lines.material;
  if (!(rawMat instanceof THREE.LineBasicMaterial)) return;
  const geo = lines.geometry;
  const posAttr = geo.getAttribute('position');
  if (!posAttr || posAttr.count < 2) return;
  const indexAttr = geo.getIndex();
  const segCount = indexAttr ? Math.floor(indexAttr.count / 2) : Math.floor(posAttr.count / 2);
  if (segCount <= 0) return;

  const qOpacity = rawMat.transparent ? quantStep(rawMat.opacity, 0.25) : 1;
  const key = `${rawMat.depthTest ? 1 : 0}|${rawMat.transparent ? 1 : 0}|${qOpacity.toFixed(2)}`;
  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = {
      params: {
        color: 0xffffff,
        vertexColors: true,
        depthTest: rawMat.depthTest,
        transparent: rawMat.transparent,
        opacity: qOpacity,
      },
      positions: [],
      colors: [],
    };
    buckets.set(key, bucket);
  }

  const matWorld = lines.matrixWorld;
  const lr = rawMat.color.r;
  const lg = rawMat.color.g;
  const lb = rawMat.color.b;
  for (let s = 0; s < segCount; s++) {
    const i0 = indexAttr ? indexAttr.getX(s * 2) : s * 2;
    const i1 = indexAttr ? indexAttr.getX(s * 2 + 1) : s * 2 + 1;
    tmpPos.set(posAttr.getX(i0), posAttr.getY(i0), posAttr.getZ(i0)).applyMatrix4(matWorld);
    bucket.positions.push(tmpPos.x, tmpPos.y, tmpPos.z);
    bucket.colors.push(lr, lg, lb);
    tmpPos.set(posAttr.getX(i1), posAttr.getY(i1), posAttr.getZ(i1)).applyMatrix4(matWorld);
    bucket.positions.push(tmpPos.x, tmpPos.y, tmpPos.z);
    bucket.colors.push(lr, lg, lb);
  }
}

export function attachSelectionBoxFromBounds(box: THREE.Box3, objectId: string): THREE.Object3D | null {
  if (box.isEmpty()) return null;
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const boxGeo = new THREE.BoxGeometry(
    Math.max(0.4, size.x + 0.35),
    Math.max(0.4, size.y + 0.35),
    Math.max(0.4, size.z + 0.35),
  );
  const outlineGeo = new THREE.EdgesGeometry(boxGeo);
  boxGeo.dispose();
  const wire = new THREE.LineSegments(
    outlineGeo,
    new THREE.LineBasicMaterial({ color: '#3b82f6', depthTest: false, transparent: true, opacity: 0.95 }),
  );
  wire.position.copy(center);
  wire.renderOrder = 10;
  wire.userData['selectionBoxFor'] = objectId;
  wire.userData['skipPick'] = true;
  return wire;
}

export function attachSelectionBox(target: THREE.Object3D, objectId: string): THREE.Object3D | null {
  return attachSelectionBoxFromBounds(new THREE.Box3().setFromObject(target), objectId);
}

export function buildSemanticRoot(
  scene: WorldMapScene,
  reader: TerrainReader,
  cutaway: string | null = null,
  floor: string | null = null,
  selectedId: string | null = null,
  options?: { batch?: boolean },
): THREE.Group {
  const root = new THREE.Group(),
    d = reader.describe(),
    origin = displayOrigin(reader);
  const east = d.coordinates.originEast + origin.east,
    north = d.coordinates.originNorth + origin.north;
  const localReader = {
    readSample: reader.readSample.bind(reader),
    describe: () => ({
      ...d,
      coordinates: {
        ...d.coordinates,
        originEast: d.coordinates.originEast - east,
        originNorth: d.coordinates.originNorth - north,
      },
    }),
  };

  const visible = visibleSceneObjects(scene, cutaway, floor);
  const useBatch = options?.batch ?? visible.length > 48;
  const objectBounds = new Map<string, THREE.Box3>();
  const meshBuckets = new Map<string, MeshBatchBucket>();
  const lineBuckets = new Map<string, LineBatchBucket>();
  const tmpPos = new THREE.Vector3();
  const tmpNorm = new THREE.Vector3();
  const tmpNormMat = new THREE.Matrix3();

  for (const object of visible) {
    const resolved = resolveObject(scene, object, reader);
    if (resolved.status !== 'VALID') continue;
    const localT: SceneTransform = {
      ...resolved.transform,
      east: resolved.transform.east - east,
      north: resolved.transform.north - north,
    };

    let itemGroup: THREE.Group;
    if (object.kind === 'BUILDING') {
      itemGroup = buildBuildingVisual(object, localT, localReader);
    } else if (object.kind === 'ROOM') {
      itemGroup = buildRoomVisual(object, localT, localReader);
    } else if (object.kind === 'FLOOR') {
      const geo = sceneObjectGeometry(object, localT, localReader);
      itemGroup = new THREE.Group();
      const mesh = new THREE.Mesh(
        geo,
        new THREE.MeshStandardMaterial({ color: object.color, roughness: 0.8, side: THREE.DoubleSide }),
      );
      mesh.receiveShadow = true;
      itemGroup.add(mesh);
      addEdgeOutline(itemGroup, geo, '#1f2937', 0.25);
    } else if (object.kind === 'FURNITURE') {
      itemGroup = buildFurnitureVisual(object, localT);
    } else if (object.kind === 'TREE') {
      itemGroup = buildTreeVisual(object, localT);
    } else if (object.kind === 'FENCE') {
      itemGroup = buildFenceVisual(object, localT, localReader);
    } else if (object.kind === 'ROAD' || object.kind === 'RIVER' || object.kind === 'LAKE') {
      itemGroup = buildPathOrWaterVisual(object, localT, localReader);
    } else {
      itemGroup = buildObstacleVisual(object, localT, localReader);
    }

    itemGroup.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(itemGroup);
    if (!bounds.isEmpty()) objectBounds.set(object.id, bounds);

    if (useBatch && object.kind !== 'MODEL') {
      itemGroup.traverse((child) => {
        if (!child.visible) return;
        if (child instanceof THREE.Mesh) {
          appendMeshToBuckets(meshBuckets, child, object.id, tmpPos, tmpNorm, tmpNormMat);
        } else if (child instanceof THREE.LineSegments) {
          appendLinesToBuckets(lineBuckets, child, tmpPos);
        }
      });
      disposeSemanticRoot(itemGroup);
    } else {
      tagObjectTree(itemGroup, object);
      root.add(itemGroup);
    }
  }

  if (useBatch) {
    for (const [key, bucket] of meshBuckets) {
      if (bucket.indices.length === 0) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(bucket.positions, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(bucket.normals, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(bucket.colors, 3));
      geo.setIndex(bucket.indices);
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial(bucket.params));
      mesh.castShadow = bucket.castShadow;
      mesh.receiveShadow = bucket.receiveShadow;
      mesh.name = `batched-mesh:${key}`;
      mesh.userData['batched'] = true;
      mesh.userData['faceRanges'] = bucket.faceRanges;
      root.add(mesh);
    }
    for (const [key, bucket] of lineBuckets) {
      if (bucket.positions.length < 6) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(bucket.positions, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(bucket.colors, 3));
      geo.computeBoundingSphere();
      const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial(bucket.params));
      lines.name = `batched-lines:${key}`;
      lines.userData['skipPick'] = true;
      lines.userData['batched'] = true;
      root.add(lines);
    }
  }

  root.userData['objectBounds'] = objectBounds;
  if (selectedId) {
    const selectedBounds = objectBounds.get(selectedId);
    const box = selectedBounds ? attachSelectionBoxFromBounds(selectedBounds, selectedId) : null;
    if (box) root.add(box);
  }
  return root;
}

export function disposeSemanticRoot(root: THREE.Object3D): void {
  const bounds = root.userData['objectBounds'] as Map<string, THREE.Box3> | undefined;
  bounds?.clear();
  root.traverse((o) => {
    if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
      const item = o as THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>;
      item.geometry.dispose();
      for (const m of Array.isArray(item.material) ? item.material : [item.material]) m.dispose();
    }
  });
  root.removeFromParent();
}
