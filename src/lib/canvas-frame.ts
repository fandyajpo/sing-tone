/**
 * Prepares the hand overlay canvas once per display frame: sizes the backing
 * store for the current device pixel ratio, resets the transform, clears the
 * last frame, and measures the elapsed display time for particle animation.
 *
 * Both instruments draw the same overlay under the camera; keeping the setup
 * here means a zero-sized canvas or a missing 2D context is handled once.
 */

/** Longest display step handed to the renderer, so a stall cannot jump it. */
const MAX_DT = 0.06;
const MIN_DT = 0.001;
const MAX_DPR = 2;

export interface CanvasFrame {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  /** Seconds since the previous prepared frame. */
  dt: number;
}

export class CanvasFrameSource {
  private last = performance.now();

  begin(canvas: HTMLCanvasElement, now: number): CanvasFrame | null {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return null;

    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    const dt = Math.min(MAX_DT, Math.max(MIN_DT, (now - this.last) / 1000));
    this.last = now;

    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const pixelWidth = Math.round(width * dpr);
    const pixelHeight = Math.round(height * dpr);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    return { ctx, width, height, dt };
  }
}
