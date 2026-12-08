export type FaviconTone = 'light-mono' | 'dark-mono' | 'normal';

const SAMPLE_SIZE = 16;
const PRIMARY_ALPHA_THRESHOLD = 128;
const FALLBACK_ALPHA_THRESHOLD = 32;
const MAX_CACHE_ENTRIES = 500;

// Background relative luminances matching style.css surface colors:
// Light surface (#ffffff): L = 1.0
// Dark surface (#111114):  L ≈ 0.0056
const LIGHT_SURFACE_LUMINANCE = 1;
const DARK_SURFACE_LUMINANCE = 0.005605;

// Thresholds for detecting achromatic, low-contrast icons while excluding colors, pastels,
// mid-grays, and mixed-contrast icons (e.g. black background with white glyphs).
const CHROMATIC_DIFF_STRONG = 16;
const CHROMATIC_DIFF_SOFT = 10;
const CHROMATIC_HSL_SATURATION = 0.25;
const MAX_CHROMATIC_PIXEL_RATIO = 0.08;
const MAX_MEAN_CHROMA = 12;
const LOW_CONTRAST_AVG_THRESHOLD = 1.8;
const DETAIL_CONTRAST_THRESHOLD = 2.5;
const MAX_DETAIL_PIXEL_RATIO = 0.05;

const toneCache = new Map<string, FaviconTone>();
let sharedCanvas: HTMLCanvasElement | null = null;
let themeListenerRegistered = false;

function toLinear(channel: number): number {
  const s = channel / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(r: number, g: number, b: number): number {
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(lumA: number, lumB: number): number {
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

function isChromaticPixel(r: number, g: number, b: number): { chromatic: boolean; chroma: number } {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const chroma = max - min;
  if (chroma >= CHROMATIC_DIFF_STRONG) {
    return { chromatic: true, chroma };
  }
  if (chroma >= CHROMATIC_DIFF_SOFT) {
    const lightnessSum = max + min;
    const denom = 255 - Math.abs(lightnessSum - 255);
    const hslSat = denom > 0 ? chroma / denom : 0;
    if (hslSat >= CHROMATIC_HSL_SATURATION) {
      return { chromatic: true, chroma };
    }
  }
  return { chromatic: false, chroma };
}

function samplePixels(data: Uint8ClampedArray, alphaThreshold: number): number[] {
  const indices: number[] = [];
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] >= alphaThreshold) {
      indices.push(i);
    }
  }
  return indices;
}

export function analyzeFaviconPixels(data: Uint8ClampedArray): FaviconTone {
  let indices = samplePixels(data, PRIMARY_ALPHA_THRESHOLD);
  if (indices.length === 0) {
    indices = samplePixels(data, FALLBACK_ALPHA_THRESHOLD);
  }
  if (indices.length === 0) {
    return 'normal';
  }

  let chromaticCount = 0;
  let chromaSum = 0;
  let luminanceSum = 0;
  let lightContrastDetailCount = 0;
  let darkContrastDetailCount = 0;

  for (const idx of indices) {
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];

    const { chromatic, chroma } = isChromaticPixel(r, g, b);
    if (chromatic) chromaticCount += 1;
    chromaSum += chroma;

    const lum = relativeLuminance(r, g, b);
    luminanceSum += lum;

    if (contrastRatio(lum, LIGHT_SURFACE_LUMINANCE) >= DETAIL_CONTRAST_THRESHOLD) {
      lightContrastDetailCount += 1;
    }
    if (contrastRatio(lum, DARK_SURFACE_LUMINANCE) >= DETAIL_CONTRAST_THRESHOLD) {
      darkContrastDetailCount += 1;
    }
  }

  const total = indices.length;
  if (chromaticCount / total > MAX_CHROMATIC_PIXEL_RATIO || chromaSum / total > MAX_MEAN_CHROMA) {
    return 'normal';
  }

  const meanLuminance = luminanceSum / total;
  const lightContrast = contrastRatio(meanLuminance, LIGHT_SURFACE_LUMINANCE);
  if (
    lightContrast < LOW_CONTRAST_AVG_THRESHOLD &&
    lightContrastDetailCount / total < MAX_DETAIL_PIXEL_RATIO
  ) {
    return 'light-mono';
  }

  const darkContrast = contrastRatio(meanLuminance, DARK_SURFACE_LUMINANCE);
  if (
    darkContrast < LOW_CONTRAST_AVG_THRESHOLD &&
    darkContrastDetailCount / total < MAX_DETAIL_PIXEL_RATIO
  ) {
    return 'dark-mono';
  }

  return 'normal';
}

export function shouldInvertFavicon(tone: FaviconTone, isDark: boolean): boolean {
  return isDark ? tone === 'dark-mono' : tone === 'light-mono';
}

export function isDarkColorScheme(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false;
  } catch {
    return false;
  }
}

function getOffscreenContext(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!sharedCanvas) {
    sharedCanvas = document.createElement('canvas');
    sharedCanvas.width = SAMPLE_SIZE;
    sharedCanvas.height = SAMPLE_SIZE;
  }
  return sharedCanvas.getContext('2d', { willReadFrequently: true });
}

function analyzeImageElement(img: HTMLImageElement): FaviconTone {
  try {
    const ctx = getOffscreenContext();
    if (!ctx || img.naturalWidth === 0 || img.naturalHeight === 0) {
      return 'normal';
    }
    ctx.clearRect(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    ctx.drawImage(img, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    const { data } = ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    return analyzeFaviconPixels(data);
  } catch {
    return 'normal';
  }
}

function cacheTone(key: string, tone: FaviconTone): void {
  if (toneCache.size >= MAX_CACHE_ENTRIES && !toneCache.has(key)) {
    const oldestKey = toneCache.keys().next().value;
    if (oldestKey !== undefined) toneCache.delete(oldestKey);
  }
  toneCache.set(key, tone);
}

function applyTone(img: HTMLImageElement, tone: FaviconTone, isDark: boolean): void {
  img.dataset.faviconTone = tone;
  img.classList.toggle('favicon-invert', shouldInvertFavicon(tone, isDark));
}

export function refreshFaviconContrast(
  root: ParentNode = document,
  isDark = isDarkColorScheme(),
): void {
  for (const img of root.querySelectorAll<HTMLImageElement>('img.favicon[data-favicon-tone]')) {
    const tone = img.dataset.faviconTone;
    if (tone === 'light-mono' || tone === 'dark-mono' || tone === 'normal') {
      img.classList.toggle('favicon-invert', shouldInvertFavicon(tone, isDark));
    }
  }
}

function ensureThemeListener(): void {
  if (themeListenerRegistered) return;
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
  themeListenerRegistered = true;
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  media.addEventListener('change', (event) => {
    refreshFaviconContrast(document, event.matches);
  });
}

export function attachFaviconContrast(img: HTMLImageElement, fallbackSrc?: string): void {
  ensureThemeListener();

  const srcKey = img.src;
  if (!srcKey || srcKey === fallbackSrc) {
    applyTone(img, 'normal', isDarkColorScheme());
    return;
  }

  const cached = toneCache.get(srcKey);
  if (cached !== undefined) {
    applyTone(img, cached, isDarkColorScheme());
    return;
  }

  const evaluate = () => {
    const activeSrc = img.currentSrc || img.src;
    if (!activeSrc || activeSrc === fallbackSrc) {
      applyTone(img, 'normal', isDarkColorScheme());
      return;
    }
    const existing = toneCache.get(activeSrc);
    const tone = existing ?? analyzeImageElement(img);
    if (existing === undefined) {
      cacheTone(activeSrc, tone);
      if (srcKey !== activeSrc) cacheTone(srcKey, tone);
    }
    applyTone(img, tone, isDarkColorScheme());
  };

  if (img.complete && img.naturalWidth > 0) {
    evaluate();
  } else {
    img.addEventListener('load', evaluate, { once: true });
  }
}

export function clearFaviconContrastCache(): void {
  toneCache.clear();
}
