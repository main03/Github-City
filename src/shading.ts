import * as THREE from 'three';

/** Uniforms shared by reference between every material in the scene. */
export const shared = {
  uTime: { value: 0 },
  /** 0 = flat contribution graph on dark, 1 = daylight city */
  uDay: { value: 0 },
  uFogColor: { value: new THREE.Color('#a3b7b9') },
  uFogDensity: { value: 0 },
};

export const FOG_GLSL = /* glsl */ `
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  vec3 applyFog(vec3 color, float dist) {
    float f = dist * uFogDensity;
    return mix(uFogColor, color, exp(-f * f));
  }
`;

interface Paint {
  /** identifies the shader program */
  key: string;
  uniforms?: Record<string, THREE.IUniform>;
  vertexPars?: string;
  vertex?: string;
  fragmentPars?: string;
  /** GLSL that sets `diffuseColor.rgb` (lit) and may set `flatColor` (unlit, shown before the city rises) */
  fragment?: string;
}

/** Matte material with sunlight and shadows, plus custom colouring and haze. */
export function matte(paint: Paint): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial();
  material.customProgramCacheKey = () => paint.key;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, paint.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${paint.vertexPars ?? ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${paint.vertex ?? ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nuniform float uDay;\nuniform float uTime;\n${FOG_GLSL}\n${paint.fragmentPars ?? ''}`,
      )
      .replace('#include <color_fragment>', `#include <color_fragment>\nvec3 flatColor = diffuseColor.rgb;\n${paint.fragment ?? ''}`)
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>\ngl_FragColor.rgb = mix(flatColor, applyFog(gl_FragColor.rgb, length(vViewPosition)), uDay);`,
      );
  };
  return material;
}
