import { describe, expect, it } from 'vitest';
import { MeshPhysicalMaterial } from 'three';
import { cavityShader, setOralAperture } from './oral-cavity-shader';

describe('oral light state before WebGL compilation', () => {
  it('retains closed and open jaw values before the first compile and across recompiles', () => {
    const material = new MeshPhysicalMaterial();
    cavityShader(material, true);
    const compile = () => {
      const shader = {
        vertexShader: '#include <common>',
        fragmentShader: '#include <common>',
        uniforms: {} as Record<string, { value: number }>,
      };
      material.onBeforeCompile(shader as never, null as never);
      return shader.uniforms;
    };
    setOralAperture(material, 0.25, 0);
    const first = compile();
    expect(first['facsJawDrop']!.value).toBe(0);
    expect(first['facsAperture']!.value).toBe(0.25);
    setOralAperture(material, 1, 1);
    expect(first['facsJawDrop']!.value).toBe(1);
    const second = compile();
    expect(second['facsJawDrop']).toBe(first['facsJawDrop']);
    expect(second['facsAperture']!.value).toBe(1);
    material.dispose();
  });
});
