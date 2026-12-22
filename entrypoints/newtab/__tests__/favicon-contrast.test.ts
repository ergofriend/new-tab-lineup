import { describe, expect, it } from 'vitest';
import { analyzeFaviconPixels } from '../ui/favicon-contrast';

// Each six-digit RGB color fills a run of opaque pixels. Leave the rest transparent.
function icon(...regions: [rgb: string, count: number][]) {
  const pixels = new Uint8ClampedArray(16 * 16 * 4);
  const rgba = regions.map(([rgb, count]) => (rgb + 'ff').repeat(count)).join('');
  pixels.set(Uint8Array.fromHex(rgba));
  return pixels;
}

describe('favicon-contrast', () => {
  it.each([
    ['recognizes pure white icons', ['ffffff'], 'light-mono'],
    ['recognizes very light gray (#e4e4e7) icons', ['e4e4e7'], 'light-mono'],
    ['keeps mid-gray (#71717a) icons neutral', ['71717a'], 'normal'],
    ['recognizes dark gray (#27272a) icons', ['27272a'], 'dark-mono'],
    ['recognizes black (#000 / #18181b) icons', ['000000', '18181b'], 'dark-mono'],
    [
      'excludes pastel and lightly tinted icons in both modes',
      ['fca5a5', 'bfdbfe', 'fef08a', 'dbeafe', 'eef2ff'],
      'normal',
    ],
  ] as const)('%s', (_name, colors, tone) => {
    for (const rgb of colors) {
      expect(analyzeFaviconPixels(icon([rgb, 120]))).toBe(tone);
    }
  });

  it('excludes vibrant single-color and multi-color icons in both modes', () => {
    const colors = ['ea4335', '4285f4', 'fbbc05', '34a853'];
    for (const rgb of colors) {
      expect(analyzeFaviconPixels(icon([rgb, 120]))).toBe('normal');
    }
    const multicolor = icon(...colors.map((rgb): [string, number] => [rgb, 30]));
    expect(analyzeFaviconPixels(multicolor)).toBe('normal');
  });

  it('excludes mixed-contrast icons such as black background with white text in both modes', () => {
    const dark = icon(['000000', 220], ['ffffff', 36]);
    const light = icon(['ffffff', 220], ['000000', 36]);
    expect(analyzeFaviconPixels(dark)).toBe('normal');
    expect(analyzeFaviconPixels(light)).toBe('normal');
  });

  it('returns normal for fully transparent images', () => {
    expect(analyzeFaviconPixels(icon())).toBe('normal');
  });
});
