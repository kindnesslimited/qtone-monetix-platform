/** Match encoded density to Chromium's real backing store, never upscale it. */
export const BROWSER_BACKING_SCALE = 2;

export function browserRenderDensity(size: { width: number; height: number }, requested: unknown): number {
  return Math.min(Math.max(1, Math.min(BROWSER_BACKING_SCALE, Number(requested) || 1)),
    3840 / size.width, 4096 / size.height, Math.sqrt(3840 * 2160 / (size.width * size.height)));
}
