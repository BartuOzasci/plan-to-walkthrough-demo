/**
 * Room masks for shadow-free lights. Point and rect-area lights have no shadows, so on their own
 * they would shine through walls into the neighbouring rooms. Every lit material is patched to
 * multiply each point / rect-area light by a mask that is 1 inside that light's room (a few
 * axis-aligned boxes covering the room polygon, grown by a small margin so the room's own wall
 * faces are lit) and 0 elsewhere.
 *
 * The masks are indexed like three.js orders the lights: shadow-free lights keep their scene
 * traversal order, so the lights must stay visible (switch them off with intensity, never with
 * `visible`, which would also recompile every shader).
 */
import * as THREE from 'three';

/** Boxes per light. */
export const MASK_BOXES = 4;
const NONE = new THREE.Vector4(1, 1, -1, -1); // empty box (min > max)

const DECLARATIONS = /* glsl */ `
#define EV_K ${MASK_BOXES}
#if NUM_POINT_LIGHTS > 0
uniform vec4 evPointBox[ NUM_POINT_LIGHTS * EV_K ];
#endif
#if NUM_RECT_AREA_LIGHTS > 0
uniform vec4 evRectBox[ NUM_RECT_AREA_LIGHTS * EV_K ];
#endif
float evBoxMask( vec4 b, vec2 p ) {
  vec2 d = max( b.xy - p, p - b.zw );
  return 1.0 - smoothstep( 0.0, 0.02, max( d.x, d.y ) );
}
`;

function patchedLightsChunk(): string {
  let c = THREE.ShaderChunk.lights_fragment_begin;
  const must = (from: string, to: string): void => {
    if (!c.includes(from)) throw new Error(`lightmask: three.js shader chunk changed (missing "${from.trim()}")`);
    c = c.replace(from, to);
  };
  must(
    'IncidentLight directLight;',
    `IncidentLight directLight;
vec2 evP = ( ( vec4( geometryPosition, 1.0 ) - viewMatrix[ 3 ] ) * viewMatrix ).xz;
float evM;`,
  );
  must(
    'getPointLightInfo( pointLight, geometryPosition, directLight );',
    `getPointLightInfo( pointLight, geometryPosition, directLight );
		evM = 0.0;
		for ( int j = 0; j < EV_K; j ++ ) evM = max( evM, evBoxMask( evPointBox[ UNROLLED_LOOP_INDEX * EV_K + j ], evP ) );
		directLight.color *= evM;`,
  );
  must(
    'rectAreaLight = rectAreaLights[ i ];',
    `rectAreaLight = rectAreaLights[ i ];
		evM = 0.0;
		for ( int j = 0; j < EV_K; j ++ ) evM = max( evM, evBoxMask( evRectBox[ UNROLLED_LOOP_INDEX * EV_K + j ], evP ) );
		rectAreaLight.color *= evM;`,
  );
  return c;
}

export class LightMasks {
  readonly uniforms = {
    evPointBox: { value: [] as THREE.Vector4[] },
    evRectBox: { value: [] as THREE.Vector4[] },
  };
  private chunk: string | null = null;

  /** Masks (world XZ boxes: x0, z0, x1, z1) for the point lights, in scene order. */
  setPointMasks(boxes: THREE.Vector4[][]): void {
    this.uniforms.evPointBox.value = LightMasks.flatten(boxes);
  }
  setRectMasks(boxes: THREE.Vector4[][]): void {
    this.uniforms.evRectBox.value = LightMasks.flatten(boxes);
  }

  private static flatten(boxes: THREE.Vector4[][]): THREE.Vector4[] {
    const out: THREE.Vector4[] = [];
    for (const list of boxes) for (let j = 0; j < MASK_BOXES; j++) out.push((list[j] ?? NONE).clone());
    return out;
  }

  /** Patch a lit material (standard / physical / lambert / phong). */
  patch(material: THREE.Material): void {
    if (material.userData.evMasked) return;
    material.userData.evMasked = true;
    const prev = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      prev.call(material, shader, renderer);
      this.chunk ??= patchedLightsChunk();
      shader.uniforms.evPointBox = this.uniforms.evPointBox;
      shader.uniforms.evRectBox = this.uniforms.evRectBox;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${DECLARATIONS}`)
        .replace('#include <lights_fragment_begin>', this.chunk);
    };
    const prevKey = material.customProgramCacheKey.bind(material);
    material.customProgramCacheKey = () => `${prevKey()}|evmask`;
    material.needsUpdate = true;
  }
}
