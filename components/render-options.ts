import type { Aspect } from "./Panels";
import profiles from "../bridge/render-profiles.json";

export const RESOLUTIONS = [720, 1080, 1440, 2160] as const;
export const FRAME_RATES = [24, 30, 60] as const;
export const QUALITIES = ["standard", "high", "maximum"] as const;
export type RenderOptions = {
  resolution: typeof RESOLUTIONS[number];
  fps: typeof FRAME_RATES[number];
  quality: typeof QUALITIES[number];
};
export const DEFAULT_RENDER_OPTIONS: RenderOptions = { resolution: 1080, fps: 30, quality: "high" };

export function normalizeRenderOptions(value: unknown): RenderOptions {
  const options = (value && typeof value === "object" ? value : {}) as Partial<RenderOptions>;
  return {
    resolution: RESOLUTIONS.find(n => n === options.resolution) ?? DEFAULT_RENDER_OPTIONS.resolution,
    fps: FRAME_RATES.find(n => n === options.fps) ?? DEFAULT_RENDER_OPTIONS.fps,
    quality: QUALITIES.find(q => q === options.quality) ?? DEFAULT_RENDER_OPTIONS.quality,
  };
}
export function renderDimensions(aspect: Aspect, resolution: RenderOptions["resolution"]): [number, number] {
  const [w, h] = aspect.split(":").map(Number);
  const scale = resolution / Math.min(w, h);
  return [2 * Math.round(w * scale / 2), 2 * Math.round(h * scale / 2)];
}
export function encodingSettings(width: number, height: number, options: RenderOptions) {
  const profile = profiles[options.quality];
  return {
    bitrate: Math.round(width * height * options.fps * profile.bitsPerPixel),
    supersample: profile.supersample,
  };
}
