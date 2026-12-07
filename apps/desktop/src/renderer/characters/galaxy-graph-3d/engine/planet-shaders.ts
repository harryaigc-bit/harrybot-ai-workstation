import { ShaderMaterial } from 'three';

/**
 * Calm, editorial Matte Velvet 3D sphere shader:
 * - Soft 45-deg top-left key diffuse light + smooth limb highlight
 * - Clean circular selection rim when focused/selected
 * - Zero noisy continents or HDR bloom haze so names & relationship links read like razors
 */
export function createMatteSphereMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uLightMode: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aBaseColor;
      attribute vec3 aAccentColor;
      attribute float aFocusState;
      attribute float aSelected;

      varying vec3 vViewNormal;
      varying vec3 vViewDir;
      varying vec3 vBaseColor;
      varying vec3 vAccentColor;
      varying float vFocus;
      varying float vSelected;

      void main() {
        #ifdef USE_INSTANCING
          mat4 instMat = instanceMatrix;
        #else
          mat4 instMat = mat4(1.0);
        #endif
        vec4 worldPos = modelMatrix * instMat * vec4(position, 1.0);
        vec4 mvPos = viewMatrix * worldPos;

        vViewNormal = normalize(normalMatrix * mat3(instMat) * normal);
        vViewDir = normalize(-mvPos.xyz);
        vBaseColor = aBaseColor;
        vAccentColor = aAccentColor;
        vFocus = aFocusState;
        vSelected = aSelected;

        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uLightMode;

      varying vec3 vViewNormal;
      varying vec3 vViewDir;
      varying vec3 vBaseColor;
      varying vec3 vAccentColor;
      varying float vFocus;
      varying float vSelected;

      void main() {
        vec3 N = normalize(vViewNormal);
        vec3 V = normalize(vViewDir);
        vec3 L = normalize(vec3(-0.55, 0.65, 0.52));

        float ndl = smoothstep(-0.35, 0.92, dot(N, L));
        float ndv = max(0.0, dot(N, V));
        float fresnel = pow(1.0 - ndv, 3.0);

        vec3 matte = mix(vBaseColor * 0.54, vBaseColor * 1.06, ndl);
        vec3 softRim = vAccentColor * fresnel * (uLightMode > 0.5 ? 0.16 : 0.28);

        // Crisp subtle halo ring on the single selected node
        float selRing = smoothstep(0.68, 0.92, 1.0 - ndv) * vSelected;
        vec3 selTint = uLightMode > 0.5 ? vec3(0.15, 0.39, 0.92) : vec3(1.0);

        vec3 color = matte + softRim + selTint * selRing * 0.72;
        if (vFocus < 0.5) {
          color = mix(uLightMode > 0.5 ? vec3(0.92) : vec3(0.09, 0.11, 0.14), color, 0.24);
        }
        float alpha = mix(0.22, 1.0, vFocus);
        gl_FragColor = vec4(color, alpha);
      }
    `,
    transparent: true,
    depthWrite: true,
  });
}
