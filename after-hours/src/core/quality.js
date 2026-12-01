// Quality presets. "low" is tuned for iPhone Safari at 30 fps+ while still using
// baked lighting, real PBR textures and the camera-simulation post stack.

export const IS_TOUCH = typeof window !== 'undefined' && (('ontouchstart' in window) || navigator.maxTouchPoints > 1);
export const IS_IOS = typeof navigator !== 'undefined' && (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
export const IS_MOBILE = IS_TOUCH && typeof window !== 'undefined' && Math.min(screen.width, screen.height) < 900;

export const PRESETS = {
  low: {
    name: 'low', pixelRatioCap: 1.0, renderScale: 1.0, texTier: '1k', shadowMap: 512,
    ao: false, aoScale: 0.5, ssr: false, bloomLevels: 4, motionBlur: false, antiTile: false,
    anisotropy: 2, dust: 120, volumetric: true, chromatic: true, maxDecals: 260, fxaa: true,
    probeLighting: true, flashlightShadow: true,
  },
  medium: {
    name: 'medium', pixelRatioCap: 1.25, renderScale: 1.0, texTier: '1k', shadowMap: 1024,
    ao: true, aoScale: 0.5, ssr: false, bloomLevels: 5, motionBlur: true, antiTile: true,
    anisotropy: 4, dust: 260, volumetric: true, chromatic: true, maxDecals: 500, fxaa: true,
    probeLighting: true, flashlightShadow: true,
  },
  high: {
    name: 'high', pixelRatioCap: 1.5, renderScale: 1.0, texTier: '2k', shadowMap: 1024,
    ao: true, aoScale: 0.5, ssr: true, ssrScale: 0.5, bloomLevels: 6, motionBlur: true, antiTile: true,
    anisotropy: 8, dust: 420, volumetric: true, chromatic: true, maxDecals: 900, fxaa: true,
    probeLighting: true, flashlightShadow: true,
  },
  ultra: {
    name: 'ultra', pixelRatioCap: 2.0, renderScale: 1.0, texTier: '2k', shadowMap: 2048,
    ao: true, aoScale: 1.0, ssr: true, ssrScale: 1.0, bloomLevels: 6, motionBlur: true, antiTile: true,
    anisotropy: 16, dust: 700, volumetric: true, chromatic: true, maxDecals: 1400, fxaa: true,
    probeLighting: true, flashlightShadow: true,
  },
};

export function defaultPreset() {
  try {
    const saved = localStorage.getItem('ah.quality');
    if (saved && PRESETS[saved]) return saved;
  } catch { /* storage unavailable */ }
  if (IS_MOBILE) return 'low';
  if (IS_TOUCH) return 'medium';
  return 'high';
}
