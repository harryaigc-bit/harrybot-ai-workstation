import type { Material, MeshStandardMaterial } from 'three';

const apertures = new WeakMap<Material, { value: number }>(),
  jaws = new WeakMap<Material, { value: number }>();
/** How far the mouth is open for the teeth's light, 0 (lips barely parted) to 1 (jaw dropped). */
export function setOralAperture(
  materials: Material | Material[],
  value: number,
  jaw = value,
): void {
  for (const material of Array.isArray(materials) ? materials : [materials]) {
    const uniform = apertures.get(material);
    if (uniform) uniform.value = Math.max(0, Math.min(1, value));
    const drop = jaws.get(material);
    if (drop) drop.value = Math.max(0, Math.min(1, jaw));
  }
}

// Oral diffuse follows depth: ~0.75 at the aperture down to 0.12 at the pharynx; only the deepest back stays dark.
export const CAVITY_RESPONSE = `
float facsCavity = clamp(vFacsCavity, 0.0, 1.0);
float facsDepthResponse = clamp(exp(-max(0.0, vFacsDepth) * 85.0), 0.12, 1.0);
float facsCavityResponse = mix(1.0, max(0.12, 0.75 * facsDepthResponse), facsCavity);
reflectedLight.directDiffuse *= facsCavityResponse;
reflectedLight.indirectDiffuse *= facsCavityResponse;
reflectedLight.directSpecular *= 1.0 - facsCavity;
reflectedLight.indirectSpecular *= 1.0 - facsCavity;
#ifdef USE_CLEARCOAT
clearcoatSpecularDirect *= 1.0 - facsCavity;
clearcoatSpecularIndirect *= 1.0 - facsCavity;
#endif
totalEmissiveRadiance *= facsCavityResponse;`;

// Teeth mesh: enamel is the white of the base colour (crowns of both arches), never gums or tongue. Enamel: albedo
// (0.86, 0.83, 0.78) carrying the texture's own shading, roughness 0.15, clearcoat 0.8. Its light follows the buccal
// corridor: incisors keep at least 0.60 (times 0.3 behind lips that are only parted, facsAperture 0, rising to 1 with
// the jaw dropped: the reference's parted lips show the incisor edges in shade), and from the canines back (lateral distance from the midline, or depth behind
// the arch front) it falls to 0.17 with 85 % less specular and clearcoat, as the cheeks shade the side teeth, and warms
// to shadowed ivory (the cheek-lit corridor is never neutral grey: grey read as stone). Gums and tongue keep the depth
// response and a faint wet sheen.
const DENTAL_RESPONSE = `
float facsCavity = clamp(vFacsCavity, 0.0, 1.0);
float facsDepthResponse = clamp(exp(-max(0.0, vFacsDepth) * 85.0), 0.12, 1.0);
float facsTissue = mix(1.0, max(0.12, 0.75 * facsDepthResponse), facsCavity);
float facsBuccal = clamp(smoothstep(0.009, 0.019, abs(vFacsLateral)) + smoothstep(0.006, 0.016, vFacsDepth), 0.0, 1.0);
float facsOralDiffuse = mix(facsTissue, mix(max(0.60, facsTissue) * mix(0.3, 1.0, max(facsAperture, smoothstep(0.0, 0.15, facsJawDrop))), 0.17, facsBuccal), facsEnamelMix) * mix(1.0, mix(0.12, 1.0, smoothstep(0.0, 0.15, facsJawDrop)), vFacsLowerArch);
float facsGloss = mix(1.0, 0.15, facsBuccal) * mix(0.2, 1.0, max(facsAperture, smoothstep(0.0, 0.15, facsJawDrop)));
vec3 facsIvory = mix(vec3(1.0), vec3(1.0, 0.88, 0.78), facsBuccal * facsEnamelMix);
reflectedLight.directDiffuse *= facsOralDiffuse * facsIvory;
reflectedLight.indirectDiffuse *= facsOralDiffuse * facsIvory;
// Side and far teeth (from 14-20 mm lateral, behind the arch front): the light keeps its level but takes the warm amber of
// the oral cavity around them (0.28, 0.16, 0.13) and loses every reflection, so no cold grey shows at the back.
float facsFar = smoothstep(0.014, 0.020, abs(vFacsLateral)) * smoothstep(0.0, 0.010, vFacsDepth) * facsEnamelMix;
vec3 facsAmber = vec3(0.28, 0.16, 0.13) / dot(vec3(0.28, 0.16, 0.13), vec3(0.2126, 0.7152, 0.0722));
reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, dot(reflectedLight.directDiffuse, vec3(0.2126, 0.7152, 0.0722)) * facsAmber, facsFar);
reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, dot(reflectedLight.indirectDiffuse, vec3(0.2126, 0.7152, 0.0722)) * facsAmber, facsFar);
reflectedLight.directSpecular *= mix(0.35 * facsTissue, facsOralDiffuse * facsGloss, facsEnamelMix) * (1.0 - facsFar);
reflectedLight.indirectSpecular *= mix(0.35 * facsTissue, facsOralDiffuse * facsGloss, facsEnamelMix) * (1.0 - facsFar);
#ifdef USE_CLEARCOAT
clearcoatSpecularDirect *= mix(1.0, facsGloss, facsEnamelMix) * (1.0 - facsFar);
clearcoatSpecularIndirect *= mix(1.0, facsGloss, facsEnamelMix) * (1.0 - facsFar);
#endif
totalEmissiveRadiance *= facsOralDiffuse;`;

export function cavityShader(material: MeshStandardMaterial, dental = false): void {
  // AU state can arrive before WebGL compiles this material. Retain it from installation,
  // and reuse the same uniforms when shadows/context changes trigger recompilation.
  if (dental) {
    apertures.set(material, { value: 0 });
    jaws.set(material, { value: 0 });
  }
  material.customProgramCacheKey = () => `facs-oral-cavity-v11-${dental ? 'enamel' : 'background'}`;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float facsCavity;\nvarying float vFacsCavity;\nvarying float vFacsDepth;',
      )
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFacsCavity = facsCavity;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvFacsDepth = .026 - 15.0 * transformed.x * transformed.x - transformed.z;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vFacsCavity;\nvarying float vFacsDepth;',
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>\n${dental ? DENTAL_RESPONSE : CAVITY_RESPONSE}`,
      );
    if (dental) {
      const aperture = apertures.get(material) ?? { value: 1 };
      apertures.set(material, aperture);
      shader.uniforms['facsAperture'] = aperture;
      const drop = jaws.get(material) ?? { value: 1 };
      jaws.set(material, drop);
      shader.uniforms['facsJawDrop'] = drop;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute float facsEnamel;\nattribute float facsLowerArch;\nvarying float vFacsEnamel;\nvarying float vFacsLowerArch;\nvarying float vFacsLateral;',
        )
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvFacsEnamel = facsEnamel;\nvFacsLowerArch = facsLowerArch;\nvFacsLateral = transformed.x;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform float facsAperture;\nuniform float facsJawDrop;\nvarying float vFacsEnamel;\nvarying float vFacsLowerArch;\nvarying float vFacsLateral;',
        )
        .replace(
          '#include <color_fragment>',
          '#include <color_fragment>\nfloat facsEnamelMix = vFacsEnamel * smoothstep(0.55, 0.70, diffuseColor.g / max(diffuseColor.r, 1e-3));\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.83, 0.78) * clamp(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)) / 0.5, 0.55, 1.1), facsEnamelMix);',
        )
        .replace(
          '#include <roughnessmap_fragment>',
          '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.15, facsEnamelMix);',
        )
        .replace(
          '#include <lights_physical_fragment>',
          '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= facsEnamelMix;\n#endif',
        );
    }
  };
}
