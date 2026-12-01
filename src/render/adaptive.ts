/**
 * Adaptive resolution: keeps the frame rate at the target by stepping the pixel ratio down
 * when frames are slow, and carefully back up (with back-off if that made it slow again).
 * The pixel ratio never exceeds min(devicePixelRatio, CONFIG.view.maxPixelRatio).
 */
import { CONFIG } from '../config';

export class AdaptiveResolution {
  enabled: boolean = CONFIG.performance.adaptiveResolution;
  readonly max: number;
  ratio: number;
  /** Smoothed frame time (s). */
  private ema = 1 / 60;
  private low = 0;
  private steady = 0;
  private warmup = 3;
  private upWait: number = CONFIG.performance.upAfter;
  private sinceUp = Infinity;

  constructor(private readonly apply: (ratio: number) => void) {
    this.max = Math.min(window.devicePixelRatio || 1, CONFIG.view.maxPixelRatio);
    this.ratio = this.max;
  }

  get fps(): number {
    return 1 / this.ema;
  }

  update(dt: number): void {
    if (dt <= 0 || dt > 0.25 || document.hidden) return;
    this.ema += (dt - this.ema) * 0.08;
    if (this.warmup > 0) {
      this.warmup -= dt;
      return;
    }
    if (!this.enabled) return;
    const P = CONFIG.performance;
    this.sinceUp += dt;
    if (this.fps < P.targetFps - P.tolerance) {
      this.low += dt;
      this.steady = 0;
      if (this.low > P.downAfter && this.ratio > P.minPixelRatio + 1e-6) {
        // Slowed down right after stepping up: wait longer before the next try.
        if (this.sinceUp < P.upAfter) this.upWait = Math.min(this.upWait * 2, 120);
        this.set(this.ratio - P.pixelRatioStep);
        this.low = 0;
      }
    } else {
      this.low = 0;
      if (this.ratio < this.max - 1e-6) {
        this.steady += dt;
        if (this.steady > this.upWait) {
          this.set(this.ratio + P.pixelRatioStep);
          this.steady = 0;
          this.sinceUp = 0;
        }
      }
    }
  }

  /** Back to full resolution (e.g. when switching adaptation off). */
  reset(): void {
    this.upWait = CONFIG.performance.upAfter;
    this.set(this.max);
  }

  private set(r: number): void {
    const next = Math.max(CONFIG.performance.minPixelRatio, Math.min(this.max, Math.round(r * 100) / 100));
    if (next === this.ratio) return;
    this.ratio = next;
    // Let the smoothed frame time settle at the new resolution.
    this.warmup = 1;
    this.apply(next);
  }
}
