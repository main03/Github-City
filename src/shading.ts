import * as THREE from 'three';

export const SUN = new THREE.Vector3(34, 27, -58);

/** Uniforms shared by reference between every material in the scene. */
export const shared = {
  uTime: { value: 0 },
  /** 0 = flat contribution graph on black, 1 = city at dusk */
  uDay: { value: 0 },
  uFogDensity: { value: 0 },
  uSun: { value: SUN.clone().normalize() },
  /** the scene mirrored in the water, see Stage.render */
  uMirror: { value: null as THREE.Texture | null },
  uMirrorMatrix: { value: new THREE.Matrix4() },
};

/** Dusk sky by direction. Also what glass and water reflect, and the colour distant things fade to. */
export const SKY_GLSL = /* glsl */ `
  uniform vec3 uSun;
  uniform float uFogDensity;
  vec3 skyColor(vec3 dir) {
    float y = abs(dir.y);
    float toSun = 0.5 + 0.5 * dot(normalize(dir.xz + 1e-4), normalize(uSun.xz));
    vec3 horizon = mix(vec3(0.075, 0.095, 0.19), vec3(0.17, 0.085, 0.105), toSun * toSun * toSun);
    vec3 color = mix(horizon, vec3(0.045, 0.06, 0.155), smoothstep(0.0, 0.26, y));
    color = mix(color, vec3(0.008, 0.016, 0.05), smoothstep(0.16, 0.75, y));
    return color;
  }
  vec3 applyFog(vec3 color, vec3 toPoint) {
    float f = length(toPoint) * uFogDensity;
    return mix(skyColor(normalize(vec3(toPoint.x, 0.0, toPoint.z))), color, exp(-f * f));
  }
`;

interface Paint {
  /** identifies the shader program */
  key: string;
  uniforms?: Record<string, THREE.IUniform>;
  vertexPars?: string;
  vertex?: string;
  fragmentPars?: string;
  /**
   * GLSL that sets `diffuseColor.rgb` (lit by the sun). It may also set `flatColor` (shown before the
   * city rises) and `glowColor` (added on top: reflections and lit windows).
   */
  fragment?: string;
}

/** Sunlit material with shadows, plus custom colouring, reflections and haze. */
export function matte(paint: Paint): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial();
  material.customProgramCacheKey = () => paint.key;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, paint.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWorld;\n${paint.vertexPars ?? ''}`)
      .replace(
        '#include <project_vertex>',
        /* glsl */ `#include <project_vertex>
        vec4 worldPoint = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          worldPoint = instanceMatrix * worldPoint;
        #endif
        vWorld = (modelMatrix * worldPoint).xyz;
        ${paint.vertex ?? ''}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec3 vWorld;\nuniform float uDay;\nuniform float uTime;\n${SKY_GLSL}\n${paint.fragmentPars ?? ''}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>\nvec3 flatColor = diffuseColor.rgb * 0.2;\nvec3 glowColor = vec3(0.0);\n${paint.fragment ?? ''}`,
      )
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>\ngl_FragColor.rgb = mix(flatColor, applyFog(gl_FragColor.rgb + glowColor, vWorld - cameraPosition), uDay);`,
      );
  };
  return material;
}
