/** Minimal typings for n8ao (the package ships none). */
declare module 'n8ao' {
  import type { Pass } from 'postprocessing';
  import type { Camera, Color, Scene } from 'three';

  export interface N8AOConfiguration {
    aoRadius: number;
    distanceFalloff: number;
    intensity: number;
    color: Color;
    halfRes: boolean;
    screenSpaceRadius: boolean;
    gammaCorrection: boolean;
    aoSamples: number;
    denoiseSamples: number;
    denoiseRadius: number;
    accumulate: boolean;
    transparencyAware: boolean;
  }

  export type N8AOQuality = 'Performance' | 'Low' | 'Medium' | 'High' | 'Ultra';

  export class N8AOPostPass extends Pass {
    constructor(scene: Scene, camera: Camera, width?: number, height?: number);
    configuration: N8AOConfiguration;
    setQualityMode(mode: N8AOQuality): void;
  }
}
