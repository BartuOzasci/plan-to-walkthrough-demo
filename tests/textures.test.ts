import { describe, expect, it } from 'vitest';
import { generateTextureSet, PROCEDURAL } from '../src/textures/procedural';

describe('procedural textures', () => {
  it('generates colour, normal and roughness maps of the declared size', () => {
    const t = generateTextureSet('subway');
    const n = PROCEDURAL.subway.size ** 2 * 4;
    expect(t.size).toBe(PROCEDURAL.subway.size);
    expect(t.color).toHaveLength(n);
    expect(t.normal).toHaveLength(n);
    expect(t.roughness).toHaveLength(n);
    // Tangent-space normals point out of the surface (blue channel above 0.5).
    let minZ = 255;
    for (let i = 2; i < t.normal.length; i += 4) minZ = Math.min(minZ, t.normal[i]);
    expect(minZ).toBeGreaterThan(128);
  });
});
