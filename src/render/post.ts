/**
 * Post-processing with pmndrs/postprocessing: render → N8AO ambient occlusion → bloom + tone
 * mapping → SMAA. Rendering happens in half-float HDR targets; tone mapping (and the exposure
 * from the time of day, renderer.toneMappingExposure) is applied by ToneMappingEffect. With
 * post-processing off, the renderer tone-maps directly.
 */
import { N8AOPostPass } from 'n8ao';
import { BloomEffect, EffectComposer, EffectPass, RenderPass, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import { CONFIG } from '../config';

export interface PostSettings {
  enabled: boolean;
  ao: boolean;
  aoIntensity: number;
  aoRadius: number;
  bloom: boolean;
  bloomIntensity: number;
  smaa: boolean;
}

const RENDERER_TONE: Record<typeof CONFIG.post.toneMapping, THREE.ToneMapping> = {
  ACES_FILMIC: THREE.ACESFilmicToneMapping,
  AGX: THREE.AgXToneMapping,
  NEUTRAL: THREE.NeutralToneMapping,
};

export class PostProcessing {
  readonly settings: PostSettings;
  private composer: EffectComposer;
  private ao: N8AOPostPass | null = null;
  private bloom: BloomEffect | null = null;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
  ) {
    const P = CONFIG.post;
    this.settings = {
      enabled: P.enabled,
      ao: P.ao.enabled,
      aoIntensity: P.ao.intensity,
      aoRadius: P.ao.radius,
      bloom: P.bloom.enabled,
      bloomIntensity: P.bloom.intensity,
      smaa: P.smaa,
    };
    this.composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
    this.rebuild();
  }

  /** Recreate the pass chain after a settings change. */
  rebuild(): void {
    const P = CONFIG.post;
    const s = this.settings;
    for (const p of [...this.composer.passes]) {
      this.composer.removePass(p);
      p.dispose();
    }
    this.ao = null;
    this.bloom = null;
    this.renderer.toneMapping = s.enabled ? THREE.NoToneMapping : RENDERER_TONE[P.toneMapping];
    if (!s.enabled) return;

    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    if (s.ao) {
      const ao = new N8AOPostPass(this.scene, this.camera, size.x, size.y);
      ao.setQualityMode(P.ao.quality);
      const c = ao.configuration;
      c.aoRadius = s.aoRadius;
      c.distanceFalloff = P.ao.distanceFalloff;
      c.intensity = s.aoIntensity;
      c.halfRes = this.aoHalfRes();
      c.gammaCorrection = false;
      this.composer.addPass(ao);
      this.ao = ao;
    }
    const effects = [];
    if (s.bloom) {
      this.bloom = new BloomEffect({
        intensity: s.bloomIntensity,
        luminanceThreshold: P.bloom.threshold,
        luminanceSmoothing: P.bloom.smoothing,
        mipmapBlur: true,
        radius: P.bloom.radius,
      });
      effects.push(this.bloom);
    }
    effects.push(new ToneMappingEffect({ mode: ToneMappingMode[P.toneMapping] }));
    this.composer.addPass(new EffectPass(this.camera, ...effects));
    if (s.smaa) this.composer.addPass(new EffectPass(this.camera, new SMAAEffect({ preset: SMAAPreset.HIGH })));
  }

  /** Cheap live updates (no rebuild). */
  applyLive(): void {
    const s = this.settings;
    if (this.ao) {
      this.ao.configuration.intensity = s.aoIntensity;
      this.ao.configuration.aoRadius = s.aoRadius;
    }
    if (this.bloom) this.bloom.intensity = s.bloomIntensity;
  }

  setSize(w: number, h: number): void {
    this.composer.setSize(w, h);
    if (this.ao) this.ao.configuration.halfRes = this.aoHalfRes();
  }

  /** Half-resolution AO on large drawing buffers (CONFIG.performance.aoHalfResAboveMP). */
  private aoHalfRes(): boolean {
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    return CONFIG.post.ao.halfRes || (s.x * s.y) / 1e6 > CONFIG.performance.aoHalfResAboveMP;
  }

  render(dt: number): void {
    if (this.settings.enabled) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
  }

  /** Human-readable pass chain. */
  describe(): string {
    const s = this.settings;
    if (!s.enabled) return 'off (renderer tone mapping)';
    return ['render', s.ao ? 'N8AO' : null, s.bloom ? 'bloom' : null, `tone mapping (${CONFIG.post.toneMapping})`, s.smaa ? 'SMAA' : null].filter(Boolean).join(' → ');
  }
}
