import { beforeEach, describe, expect, it } from 'vitest';
import {
  analyzeFaviconPixels,
  clearFaviconContrastCache,
  shouldInvertFavicon,
} from '../favicon-contrast';

type Rgba = readonly [number, number, number, number];

function parseHex(hex: string, alpha = 255): Rgba {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  return [
    Number.parseInt(full.slice(0, 2), 16),
    Number.parseInt(full.slice(2, 4), 16),
    Number.parseInt(full.slice(4, 6), 16),
    alpha,
  ];
}

function makeIconBuffer(
  regions: readonly { count: number; color: Rgba }[],
  totalPixels = 256,
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(totalPixels * 4);
  let offset = 0;
  for (const region of regions) {
    const [r, g, b, a] = region.color;
    for (let i = 0; i < region.count && offset < totalPixels; i += 1) {
      const idx = offset * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = a;
      offset += 1;
    }
  }
  return data;
}

describe('favicon-contrast', () => {
  beforeEach(() => {
    clearFaviconContrastCache();
  });

  it('inverts pure white icons in light mode only', () => {
    const data = makeIconBuffer([{ count: 120, color: parseHex('#fff') }]);
    const tone = analyzeFaviconPixels(data);
    expect(tone).toBe('light-mono');
    expect(shouldInvertFavicon(tone, false)).toBe(true);
    expect(shouldInvertFavicon(tone, true)).toBe(false);
  });

  it('inverts very light gray (#e4e4e7) icons in light mode only', () => {
    const data = makeIconBuffer([{ count: 120, color: parseHex('#e4e4e7') }]);
    const tone = analyzeFaviconPixels(data);
    expect(tone).toBe('light-mono');
    expect(shouldInvertFavicon(tone, false)).toBe(true);
    expect(shouldInvertFavicon(tone, true)).toBe(false);
  });

  it('does not invert mid-gray (#71717a) icons in either mode', () => {
    const data = makeIconBuffer([{ count: 120, color: parseHex('#71717a') }]);
    const tone = analyzeFaviconPixels(data);
    expect(tone).toBe('normal');
    expect(shouldInvertFavicon(tone, false)).toBe(false);
    expect(shouldInvertFavicon(tone, true)).toBe(false);
  });

  it('inverts dark gray (#27272a) icons in dark mode only', () => {
    const data = makeIconBuffer([{ count: 120, color: parseHex('#27272a') }]);
    const tone = analyzeFaviconPixels(data);
    expect(tone).toBe('dark-mono');
    expect(shouldInvertFavicon(tone, false)).toBe(false);
    expect(shouldInvertFavicon(tone, true)).toBe(true);
  });

  it('inverts black (#000 / #18181b) icons in dark mode only', () => {
    for (const hex of ['#000', '#18181b']) {
      const data = makeIconBuffer([{ count: 120, color: parseHex(hex) }]);
      const tone = analyzeFaviconPixels(data);
      expect(tone).toBe('dark-mono');
      expect(shouldInvertFavicon(tone, false)).toBe(false);
      expect(shouldInvertFavicon(tone, true)).toBe(true);
    }
  });

  it('excludes vibrant single-color and multi-color icons in both modes', () => {
    const vibrant = makeIconBuffer([
      { count: 30, color: parseHex('#ea4335') },
      { count: 30, color: parseHex('#4285f4') },
      { count: 30, color: parseHex('#fbbc05') },
      { count: 30, color: parseHex('#34a853') },
    ]);
    const tone = analyzeFaviconPixels(vibrant);
    expect(tone).toBe('normal');
    expect(shouldInvertFavicon(tone, false)).toBe(false);
    expect(shouldInvertFavicon(tone, true)).toBe(false);
  });

  it('excludes pastel and lightly tinted icons in both modes', () => {
    for (const pastel of ['#fca5a5', '#bfdbfe', '#fef08a', '#dbeafe', '#eef2ff']) {
      const data = makeIconBuffer([{ count: 120, color: parseHex(pastel) }]);
      const tone = analyzeFaviconPixels(data);
      expect(tone).toBe('normal');
      expect(shouldInvertFavicon(tone, false)).toBe(false);
      expect(shouldInvertFavicon(tone, true)).toBe(false);
    }
  });

  it('excludes mixed-contrast icons such as black background with white text in both modes', () => {
    const darkBgWhiteText = makeIconBuffer([
      { count: 220, color: parseHex('#000000') },
      { count: 36, color: parseHex('#ffffff') },
    ]);
    const toneDarkBg = analyzeFaviconPixels(darkBgWhiteText);
    expect(toneDarkBg).toBe('normal');
    expect(shouldInvertFavicon(toneDarkBg, false)).toBe(false);
    expect(shouldInvertFavicon(toneDarkBg, true)).toBe(false);

    const lightBgBlackText = makeIconBuffer([
      { count: 220, color: parseHex('#ffffff') },
      { count: 36, color: parseHex('#000000') },
    ]);
    const toneLightBg = analyzeFaviconPixels(lightBgBlackText);
    expect(toneLightBg).toBe('normal');
    expect(shouldInvertFavicon(toneLightBg, false)).toBe(false);
    expect(shouldInvertFavicon(toneLightBg, true)).toBe(false);
  });

  it('returns normal for fully transparent images', () => {
    const empty = new Uint8ClampedArray(256 * 4);
    expect(analyzeFaviconPixels(empty)).toBe('normal');
  });
});
