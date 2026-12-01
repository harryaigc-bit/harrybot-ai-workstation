import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Texture,
  Vector4,
} from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  configurePortraitMaterials,
  lashLine,
  nostrilInterior,
  updateSkinActivity,
} from './portrait-materials';

function surface(name: string, positions: number[]): Mesh {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute(
    'uv',
    new Float32BufferAttribute(new Float32Array((positions.length / 3) * 2), 2),
  );
  geometry.setIndex(Array.from({ length: positions.length / 3 }, (_, i) => i));
  geometry.computeVertexNormals();
  const material = new MeshStandardMaterial();
  if (name.startsWith('GEO-Eye-')) material.name = 'MH_Eye';
  const mesh = new Mesh(geometry, material);
  mesh.name = name;
  return mesh;
}
describe('portrait skin and oral material separation', () => {
  it('removes baked chin dirt only from exterior skin and preserves immutable source colors', () => {
    const scene = new Group();
    const head = surface(
      'Head',
      [
        0.02, -0.09, 0.008, 0.03, -0.09, 0.008, 0.025, -0.08, 0.008, -0.005, -0.07, 0.012, 0.005,
        -0.07, 0.012, 0, -0.08, 0.012,
      ],
    );
    const color = new Float32BufferAttribute(new Float32Array(18).fill(0.16), 3);
    head.geometry.setAttribute('color', color);
    scene.add(head);
    const cleanup = configurePortraitMaterials(scene, null),
      clean = head.geometry.getAttribute('color'),
      cavity = head.geometry.getAttribute('facsCavity');
    for (const i of [0, 1, 2]) {
      expect(clean.getX(i)).toBe(1);
      expect(cavity.getX(i)).toBe(0);
    }
    for (const i of [3, 4, 5]) {
      expect(clean.getX(i)).toBeCloseTo(0.16, 6);
      expect(cavity.getX(i)).toBe(1);
    }
    expect(color.getX(0)).toBeCloseTo(0.16, 6);
    cleanup();
  });
  it('lights the front of both dental arches alike and occludes only by depth', () => {
    const scene = new Group();
    const teeth = surface(
      'GEO-Teeth',
      [
        -0.002, -0.065, 0.018, 0.002, -0.065, 0.018, 0, -0.06, 0.018, -0.002, -0.075, 0.018, 0.002,
        -0.075, 0.018, 0, -0.08, 0.018,
      ],
    );
    const jaw = new Float32BufferAttribute(
      [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -0.02, 0, 0, -0.02, 0, 0, -0.02, 0],
      3,
    );
    jaw.name = 'AU26_B';
    teeth.geometry.morphAttributes.position = [jaw];
    teeth.geometry.morphTargetsRelative = true;
    teeth.updateMorphTargets();
    scene.add(teeth);
    const cleanup = configurePortraitMaterials(scene, null);
    const cavity = teeth.geometry.getAttribute('facsCavity');
    for (const id of [0, 1, 2]) expect(cavity.getX(id)).toBe(0);
    for (const id of [3, 4, 5]) expect(cavity.getX(id)).toBe(0); // forward lower teeth/tongue: no brown-out
    const enamel = teeth.geometry.getAttribute('facsEnamel');
    for (const id of [0, 1, 3, 4, 5]) expect(enamel.getX(id)).toBe(1); // whole arch; the shader keeps it to the white crowns
    cleanup();
  });
  it('keeps front incisors bright, suppresses mucosal highlights, and restores source resources', () => {
    const scene = new Group();
    const head = surface(
      'Head',
      [
        -0.002, -0.064, 0.021, 0.002, -0.064, 0.021, 0, -0.066, 0.022, -0.02, -0.12, -0.02, 0.02,
        -0.12, -0.02, 0, -0.14, -0.01,
      ],
    );
    const teeth = surface(
      'GEO-Teeth',
      [
        -0.002, -0.065, 0.018, 0.002, -0.065, 0.018, 0, -0.06, 0.017, -0.01, -0.08, -0.02, 0.01,
        -0.08, -0.02, 0, -0.09, -0.01,
      ],
    );
    const eye = surface('GEO-Eye-L', [0, 0, 0, 1, 0, 0, 0, 1, 0]);
    scene.add(head, teeth, eye);
    const sourceGeometry = head.geometry,
      sourceMaterial = head.material;
    const cleanup = configurePortraitMaterials(scene, null);
    const materials = head.material as MeshPhysicalMaterial[];
    const skin = materials.find((m) => m.name === 'FACS Skin')!;
    const lip = materials.find((m) => m.name === 'FACS Inner Lip')!;
    const caruncle = materials.find((m) => m.name === 'FACS Caruncle')!;
    expect(skin.roughness).toBeGreaterThanOrEqual(0.52);
    expect(skin.roughness).toBeLessThanOrEqual(0.65);
    expect(skin.clearcoat).toBeLessThanOrEqual(0.15);
    expect(skin.clearcoatRoughness).toBeGreaterThanOrEqual(0.4);
    expect(lip.roughness).toBeGreaterThanOrEqual(0.42);
    expect(lip.roughness).toBeLessThanOrEqual(0.48);
    expect(lip.clearcoat).toBeLessThan(0.05);
    expect(lip.specularIntensity).toBe(0);
    expect(lip.map).toBeNull();
    expect(caruncle.roughness).toBeGreaterThanOrEqual(0.1);
    expect((eye.material as MeshPhysicalMaterial).roughness).toBeLessThan(0.1);
    const cavity = teeth.geometry.getAttribute('facsCavity');
    for (const i of [0, 1, 2]) expect(cavity.getX(i)).toBe(0);
    for (const i of [3, 4, 5]) expect(cavity.getX(i)).toBe(1);
    expect((teeth.material as MeshPhysicalMaterial).clearcoat).toBe(0.8); // enamel only (masked per fragment)
    // Buccal corridor: the enamel's light falls from the incisors (>= 0.60) to 0.17 on the side teeth, gloss by 85 %,
    // warmed to shadowed ivory.
    const includes = [
      'common',
      'begin_vertex',
      'project_vertex',
      'color_fragment',
      'roughnessmap_fragment',
      'lights_physical_fragment',
      'lights_fragment_end',
    ];
    const source = includes.map((k) => `#include <${k}>`).join('\n');
    const stub = { vertexShader: source, fragmentShader: source, uniforms: {} };
    (teeth.material as MeshPhysicalMaterial).onBeforeCompile(stub as never, null as never);
    expect(stub.vertexShader).toContain('vFacsLateral = transformed.x;');
    expect(stub.fragmentShader).toContain('smoothstep(0.009, 0.019, abs(vFacsLateral))');
    expect(stub.fragmentShader).toContain(
      'mix(max(0.60, facsTissue) * mix(0.3, 1.0, max(facsAperture, smoothstep(0.0, 0.15, facsJawDrop))), 0.17, facsBuccal)',
    ); // shaded behind lips that are only parted
    expect(stub.fragmentShader).toContain('mix(1.0, 0.15, facsBuccal)');
    expect(stub.fragmentShader).toContain(
      'mix(vec3(1.0), vec3(1.0, 0.88, 0.78), facsBuccal * facsEnamelMix)',
    );
    expect(stub.fragmentShader).toContain(
      'float facsFar = smoothstep(0.014, 0.020, abs(vFacsLateral)) * smoothstep(0.0, 0.010, vFacsDepth) * facsEnamelMix;',
    );
    expect((teeth.material as MeshPhysicalMaterial).customProgramCacheKey()).toBe(
      'facs-oral-cavity-v11-enamel',
    );
    expect(head.geometry.groups[0]!.materialIndex).toBe(2);
    {
      // Forward-facing skin inside the caruncle ellipsoid (beside the inner eye corner) keeps the skin material.
      const g = new Group(),
        beside = surface(
          'Head',
          [0.014, -0.0015, 0.009, 0.0155, -0.0015, 0.009, 0.0145, -0.0005, 0.009],
        );
      g.add(beside);
      const undo = configurePortraitMaterials(g, null);
      expect(beside.geometry.groups.every((group) => group.materialIndex === 0)).toBe(true);
      undo();
    }
    // Stretch-aware albedo: the rest surface rides along; the eyelid mask is 0 at the mouth.
    const facsRest = head.geometry.getAttribute('facsRest'),
      masks = head.geometry.getAttribute('facsMasks');
    expect(facsRest.getY(3)).toBeCloseTo(-0.12, 6);
    expect(masks.itemSize).toBe(4);
    for (const k of [0, 1, 2, 3] as const) expect(masks.getComponent(3, k)).toBe(0); // lid, canthus, nostril, fold: none at the mouth
    const frame = head.geometry.getAttribute('facsLidFrame'); // eye frame, mm: lateral of |x| 28.4 mm, up
    expect(frame.getX(3)).toBeCloseTo(-8.4, 4);
    expect(frame.getY(3)).toBeCloseTo(-120, 3);
    const skinIncludes = [
      'common',
      'uv_vertex',
      'project_vertex',
      'map_fragment',
      'color_fragment',
      'roughnessmap_fragment',
      'lights_physical_fragment',
      'normal_fragment_maps',
      'lights_fragment_end',
    ];
    const skinSource = skinIncludes.map((k) => `#include <${k}>`).join('\n'),
      skinStub = { vertexShader: skinSource, fragmentShader: skinSource, uniforms: {} };
    skin.onBeforeCompile(skinStub as never, null as never);
    expect(skinStub.vertexShader).toContain('vFacsRest = facsRest; vFacsMasks = facsMasks;');
    expect(skinStub.fragmentShader).toContain('texture2D( map, vMapUv, facsBlur )');
    expect(skinStub.fragmentShader).toContain(
      'float facsBlur = clamp((1.25 + 2.0 * vFacsMasks.x) * log2(max(facsStretch, 1.0)) - 0.15, 0.0, 3.0);',
    );
    // Closed-lid micro-relief: only where the lid mask's skin is stretched (0 on the open head), as roughness and bump.
    expect(skinStub.vertexShader).toContain('vFacsLidFrame = facsLidFrame;');
    expect(skinStub.fragmentShader).toContain(
      'float facsLidOn = vFacsMasks.x * smoothstep(1.15, 1.6, facsStretch);',
    );
    expect(skinStub.fragmentShader).toContain(
      'roughnessFactor = clamp(roughnessFactor - 0.04 * facsRelief.y * facsLidOn, 0.3, 0.9);',
    );
    expect(skinStub.fragmentShader).toContain(
      'vec2 facsDh = (vec2(dFdx(facsRelief.x), dFdy(facsRelief.x)) * facsLidOn + vec2(dFdx(facsExpr.x), dFdy(facsExpr.x)) + vec2(dFdx(facsLipCrease), dFdy(facsLipCrease)) * 0.015 * facsLipOn) * 0.001;',
    );
    // The lateral canthus rim takes skin tone only while that side's eye closes (AU43/45/46, left = +x).
    expect(skinStub.fragmentShader).toContain(
      'float facsShut = vFacsMasks.y * (vFacsObj.x >= 0.0 ? facsClosure.x : facsClosure.y);',
    );
    updateSkinActivity(skin, { AU45: { left: 0.3, right: 0 }, AU43: { left: 0.8, right: 0.2 } });
    expect(
      (skinStub.uniforms as Record<string, { value: { x: number; y: number } }>)['facsClosure']!
        .value,
    ).toMatchObject({ x: 0.8, y: 0.2 });
    // Expression creases follow their AUs: AU4 (both sides' max), AU9, AU15 per side, AU6 per side.
    expect(skinStub.fragmentShader).toContain('vec2 facsExpression(float au6, float au15)');
    expect(skinStub.fragmentShader).toContain('reflectedLight.directDiffuse *= 1.0 - facsExpr.y;');
    updateSkinActivity(skin, {
      AU4: { left: 0.2, right: 0.7 },
      AU9: { left: 0.5, right: 0.5 },
      AU15: { left: 1, right: 0.25 },
    });
    expect(
      (
        skinStub.uniforms as Record<
          string,
          { value: { x: number; y: number; z: number; w: number } }
        >
      )['facsActivity2']!.value,
    ).toMatchObject({ x: 0.7, y: 0.5, z: 1, w: 0.25 });
    expect(skin.customProgramCacheKey()).toBe('facs-skin-v25-nose-cheek-grain');
    const dispose = vi.spyOn(skin, 'dispose');
    cleanup();
    cleanup();
    expect(dispose).toHaveBeenCalledOnce();
    expect(head.geometry).toBe(sourceGeometry);
    expect(head.material).toBe(sourceMaterial);
  });
  it('marks the lid margins from the lash roots, widens the upper lashes and deepens brows and iris (r80)', () => {
    // One upper lash (rising root to tip) rooted at (30, 4, 12) mm and one lower lash (falling) at (30, -4, 12) mm.
    const tube = (root: number[], dy: number) =>
      Array.from({ length: 15 }, (_, k) => [
        root[0]!,
        root[1]! + Math.floor(k / 3) * dy,
        root[2]! + Math.floor(k / 3) * 0.0004,
      ]).flat();
    const scene = new Group();
    const head = surface(
      'Head',
      [0.03, 0.0042, 0.012, 0.03, -0.0042, 0.012, 0.03, 0.02, 0.012], // by the upper root, by the lower root, the brow
    );
    const lashes = new Mesh(
      new BufferGeometry().setAttribute(
        'position',
        new Float32BufferAttribute(
          [...tube([0.03, 0.004, 0.012], 0.0003), ...tube([0.03, -0.004, 0.012], -0.0003)],
          3,
        ),
      ),
      new MeshPhysicalMaterial({ color: 0x020100 }),
    );
    lashes.name = 'GEO-Eyelashes';
    const brows = new Mesh(new BufferGeometry(), new MeshPhysicalMaterial({ color: 0xffffff }));
    brows.name = 'GEO-Eyebrows';
    const eye = surface('GEO-Eye-L', [0, 0, 0, 1, 0, 0, 0, 1, 0]);
    scene.add(head, lashes, brows, eye);
    const line = lashLine(scene, head, head.geometry.getAttribute('position'));
    expect([line[0], line[1]]).toEqual([1, 0]); // upper margin
    expect([line[2], line[3]]).toEqual([0, 1]); // lower margin
    expect([line[4], line[5]]).toEqual([0, 0]); // 16 mm away
    const browMaterial = brows.material,
      cleanup = configurePortraitMaterials(scene, null);
    expect(head.geometry.getAttribute('facsLashLine').count).toBe(3);
    const upper = lashes.geometry.getAttribute('facsUpperLash');
    expect([upper.getX(0), upper.getX(14), upper.getX(15), upper.getX(29)]).toEqual([1, 1, 0, 0]);
    const lash = lashes.material,
      lashSource = {
        vertexShader: ['common', 'begin_vertex']
          .map((k) => `#include <${k}>`)
          .join(String.fromCharCode(10)),
        uniforms: {},
      };
    lash.onBeforeCompile(lashSource as never, null as never);
    expect(lashSource.vertexShader).toContain(
      'transformed += normalize(objectNormal) * 0.00003 * facsUpperLash;',
    );
    expect(brows.material.color.r).toBeCloseTo(0.34, 6);
    expect((eye.material as MeshPhysicalMaterial).color.r).toBeCloseTo(1.35, 6);
    const skin = (head.material as MeshPhysicalMaterial[]).find((m) => m.name === 'FACS Skin')!;
    const skinSource = {
      vertexShader: ['common', 'uv_vertex', 'project_vertex']
        .map((k) => `#include <${k}>`)
        .join(String.fromCharCode(10)),
      fragmentShader: [
        'common',
        'map_fragment',
        'color_fragment',
        'roughnessmap_fragment',
        'normal_fragment_maps',
        'lights_fragment_end',
      ]
        .map((k) => `#include <${k}>`)
        .join(String.fromCharCode(10)),
      uniforms: {},
    };
    skin.onBeforeCompile(skinSource as never, null as never);
    // r81: the iris shader is centred on the corneal cap and keeps to the iris's dark texels.
    const iris = eye.material as MeshPhysicalMaterial,
      irisSource = {
        vertexShader: ['common', 'begin_vertex']
          .map((k) => `#include <${k}>`)
          .join(String.fromCharCode(10)),
        fragmentShader: ['common', 'color_fragment']
          .map((k) => `#include <${k}>`)
          .join(String.fromCharCode(10)),
        uniforms: {} as Record<string, { value: { x: number; y: number } }>,
      };
    iris.onBeforeCompile(irisSource as never, null as never);
    expect(irisSource.uniforms['facsIris']!.value.x).toBeCloseTo(1 / 3, 6); // the flat test eye: its centroid
    expect(irisSource.fragmentShader).toContain('sin(facsA * 60.0 + 2.5 * sin(facsR * 1.9))');
    expect(irisSource.fragmentShader).toContain('smoothstep(4.5, 5.4, facsR) * facsIrisOn');
    expect(irisSource.fragmentShader).toContain('float facsSclera = smoothstep(5.6, 6.6, facsR);');
    expect(irisSource.fragmentShader).toContain('smoothstep(1.2, 5.4, vFacsIris.y)');
    expect(iris.customProgramCacheKey()).toBe('facs-eye-v2-portrait-realism');
    for (const expected of [
      'vec3 facsWide = textureLod(map, vMapUv, 7.0).rgb * diffuse', // skin evenness against the surrounding 13 mm
      'vec3 facsTwin = texture2D(map, vec2(1.0 - vMapUv.x, vMapUv.y), facsBlur).rgb * diffuse;', // no midline step
      'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.03, 0.025), 0.8 * vFacsLashLine.x);', // lash line
      'roughnessFactor = mix(roughnessFactor, mix(0.62, 0.72, vFacsLipLower), vFacsLip);', // satin-matte vermilion
      'float facsLipGain = mix(1.0, 0.47 *', // even light on the upper vermilion
      'float facsMatte = max(max(mix(0.45, 0.75, vFacsLipLower) * vFacsLip, vFacsScalp.x), vFacsLashLine.x);',
      // r83: two-scale pore tile, skin zones, subsurface wrap, crease contrast in the shade
      'mat2(0.857, -0.515, 0.515, 0.857) * uv * 2.3 + vec2(0.37, 0.61)',
      'vec4 facsSkinZones() {',
      'roughnessFactor - (0.14 * facsZone.z + 0.1 * vFacsLashLine.y - 0.07 * facsZone.w)',
      'float facsBleed = max(0.0, (facsNdotL + 0.5) / 1.5) - max(0.0, facsNdotL);',
      'facsLipAlbedo *= 1.0 + 0.25 * facsLipCrease;',
      // r82: lip relief from the projected vermilion texture (darker than its surroundings = crease); r81: pore
      // grain and hairline shade
      'facsLipCrease = clamp(dot(texture2D(map, vMapUv).rgb - textureLod(map, vMapUv, 3.0).rgb',
      'vec2(dFdx(facsLipCrease), dFdy(facsLipCrease)) * 0.015 * facsLipOn',
      '(1.0 - vFacsCavity) * (1.0 - vFacsLip));', // no twin averaging on the one-photograph vermilion
      'mix(0.20 * (1.0 + 0.7 * facsZone.x - 0.5 * facsZone.y), 0.05, vFacsLip) + 0.65 * facsCompression',
      'diffuseColor.rgb *= 1.0 - 0.3 * vFacsScalp.y * (1.0 - vFacsScalp.x);',
      '0.007 * l1 * fine1 * along', // closed lid nearly smooth
      'max(facsAla, facsCheek) * (1.0 - smoothstep(-23.0, -14.0, facsGrainY))',
      '(1.0 - max(vFacsLashLine.x, vFacsLashLine.y)) * (1.0 - max(vFacsCavity, facsLipAnat.x))',
      'mix(vFacsObj, vFacsRest, facsLocalGrain)',
    ])
      expect(skinSource.fragmentShader).toContain(expected);
    cleanup();
    expect(brows.material).toBe(browMaterial);
    expect(lashes.geometry.getAttribute('facsUpperLash')).toBeUndefined();
  });

  it('darkens only the nostril vestibule, paints the scalp by real hair coverage and thickens the side strands', () => {
    // Nostril interior: a wall inside the vestibule ellipsoid facing its axis is masked; the outer alar rim (facing out) is not.
    const pts = new Float32BufferAttribute([0.0098, -0.0422, 0.0258, 0.0098, -0.0422, 0.0258], 3); // 3 mm off the axis
    const nrm = new Float32BufferAttribute([-0.86, -0.18, -0.48, 0.86, 0.18, 0.48], 3); // facing the axis / facing away
    expect(nostrilInterior(pts, nrm, 0)).toBeGreaterThan(0.5);
    expect(nostrilInterior(pts, nrm, 1)).toBe(0);
    // Hair coverage: a strand rooted beside one forehead vertex covers it, not one 3 cm away; side strands are widened.
    const scene = new Group();
    const head = surface('Head', [0, 0.07, 0.05, 0.03, 0.03, 0.05, 0.001, 0.07, 0.05]);
    const ring: number[] = [],
      uv: number[] = [];
    for (let k = 0; k < 6; k++)
      for (let v = 0; v < 4; v++) {
        ring.push(0, 0.07 + k * 0.002, 0.051);
        uv.push(k / 5, v / 3);
      }
    const strands = new Mesh(
      new BufferGeometry()
        .setAttribute('position', new Float32BufferAttribute(ring, 3))
        .setAttribute('uv', new Float32BufferAttribute(uv, 2)),
      new MeshPhysicalMaterial(),
    );
    strands.name = 'GEO-Reference-Short-Strands';
    strands.geometry.setIndex([0, 1, 2]);
    scene.add(head, strands);
    const cleanup = configurePortraitMaterials(scene, null),
      scalp = head.geometry.getAttribute('facsScalp');
    expect(scalp.getX(0)).toBe(0);
    expect(scalp.getY(0)).toBeGreaterThan(0); // one strand: hairline zone, not covered
    expect(scalp.getX(1)).toBe(0);
    expect(scalp.getY(1)).toBe(0);
    const hair = strands.material as MeshPhysicalMaterial;
    const hairSource = {
      vertexShader: `#include <common>
#include <begin_vertex>`,
      fragmentShader: `#include <common>
#include <clipping_planes_fragment>
#include <color_fragment>`,
      uniforms: {},
    };
    hair.onBeforeCompile(hairSource as never, null as never);
    expect(hairSource.vertexShader).toContain(
      'transformed += objectNormal * 0.000065 * facsWiden * facsSide;',
    ); // tapered at the root
    expect(hairSource.fragmentShader).toContain(
      'if (sin(facsPhase) < mix(-1.1, -0.3, vFacsHair.z)) discard;',
    ); // split into fine hairs
    expect(hairSource.fragmentShader).not.toContain('gl_FragCoord');
    expect(hairSource.fragmentShader).toContain(
      'diffuseColor.rgb *= mix(0.48, 1.08, smoothstep(0.0, 0.55, vFacsHair.x));',
    );
    expect(hair.envMapIntensity).toBeLessThanOrEqual(0.25);
    expect(hair.customProgramCacheKey()).toBe('facs-hair-v3-velvet-strands');
    const skin = (head.material as MeshPhysicalMaterial[]).find((m) => m.name === 'FACS Skin')!;
    const skinSource = {
      vertexShader: ['common', 'uv_vertex', 'project_vertex']
        .map((k) => `#include <${k}>`)
        .join(String.fromCharCode(10)),
      fragmentShader: ['common', 'map_fragment', 'color_fragment', 'lights_fragment_end']
        .map((k) => `#include <${k}>`)
        .join(String.fromCharCode(10)),
      uniforms: {},
    };
    skin.onBeforeCompile(skinSource as never, null as never);
    expect(skinSource.fragmentShader).toContain(
      'mix(facsSkin * 0.15, vec3(0.014, 0.011, 0.009), 0.92), vFacsScalp.x)',
    );
    expect(skinSource.fragmentShader).toContain(
      'reflectedLight.directDiffuse *= mix(1.0, 0.06, vFacsMasks.z);',
    );
    expect(skinSource.fragmentShader).toContain(
      'float facsFoldShade = vFacsMasks.w * (vFacsObj.x >= 0.0 ? facsActivity.x : facsActivity.y);',
    );
    cleanup();
    expect(strands.material).not.toBe(hair);
  });

  it('adds subdermal zoning, extended expression wrinkles, terminator scatter, and vellus rim uniforms', () => {
    const scene = new Group();
    const head = surface('Head', [0.02, 0.01, 0.02, 0.03, 0.01, 0.02, 0.025, 0.02, 0.02]);
    scene.add(head);
    const cleanup = configurePortraitMaterials(scene, null);
    const mats = Array.isArray(head.material) ? head.material : [head.material];
    const skin = mats.find((m) => m.name === 'FACS Skin') as MeshPhysicalMaterial;
    const skinSource = {
      vertexShader: ['common', 'uv_vertex', 'project_vertex']
        .map((k) => `#include <${k}>`)
        .join(String.fromCharCode(10)),
      fragmentShader: [
        'common',
        'map_fragment',
        'color_fragment',
        'roughnessmap_fragment',
        'lights_physical_fragment',
        'normal_fragment_maps',
        'lights_fragment_end',
      ]
        .map((k) => `#include <${k}>`)
        .join(String.fromCharCode(10)),
      uniforms: {} as Record<string, { value: unknown }>,
    };
    skin.onBeforeCompile(skinSource as never, null as never);
    expect(skinSource.fragmentShader).toContain('facsExpressionExtra');
    expect(skinSource.fragmentShader).toContain('facsSubdermalTint');
    expect(skinSource.fragmentShader).toContain('facsPoreOcc');
    expect(skinSource.fragmentShader).toContain('facsTermBand');
    expect(skinSource.fragmentShader).toContain('facsVellusRim');
    expect(skinSource.fragmentShader).toContain('facsCupidTopY');
    expect(skinSource.fragmentShader).toContain('facsAnatLipMask');
    expect(skinSource.fragmentShader).toContain('facsAnatLipSulci');
    expect(skinSource.fragmentShader).toContain('uniform vec4 facsActivity3;');
    expect(skinSource.fragmentShader).toContain('uniform vec4 facsActivity4;');
    expect(skinSource.fragmentShader).not.toMatch(/clamp\([^)]*,\s*\)/);

    updateSkinActivity(head.material, {
      AU1: { left: 0.8, right: 0.4 },
      AU2: { left: 0.6, right: 0.6 },
      AU17: { left: 0.7, right: 0.7 },
      AU18: { left: 0.5, right: 0.9 },
      AU7: { left: 0.3, right: 0.5 },
      AU10: { left: 0.4, right: 0.4 },
      AU14: { left: 0.2, right: 0.6 },
    });
    const act3 = skinSource.uniforms['facsActivity3']!.value as Vector4;
    const act4 = skinSource.uniforms['facsActivity4']!.value as Vector4;
    expect([act3.x, act3.y, act3.z, act3.w]).toEqual([0.8, 0.6, 0.7, 0.9]);
    expect([act4.x, act4.y, act4.z, act4.w]).toEqual([0.3, 0.5, 0.4, 0.6]);
    cleanup();
  });

  it('excludes baked face normal and occlusion maps from the portrait skin', () => {
    const scene = new Group();
    const head = surface('Head', [0.02, 0.01, 0.02, 0.03, 0.01, 0.02, 0.025, 0.02, 0.02]);
    const normalMap = new Texture();
    const aoMap = new Texture();
    const orig = head.material as MeshStandardMaterial;
    orig.normalMap = normalMap;
    orig.aoMap = aoMap;
    scene.add(head);

    const cleanup = configurePortraitMaterials(scene, null);
    const mats = head.material as MeshPhysicalMaterial[];
    const skin = mats.find((m) => m.name === 'FACS Skin')!;
    expect(skin.normalMap).toBeNull();
    expect(skin.aoMap).toBeNull();
    expect(skin.aoMapIntensity).toBe(0);
    cleanup();
    normalMap.dispose();
    aoMap.dispose();
  });
});
