import { useMemo, useState } from 'preact/hooks';
import { getFaviconUrl } from '@/shared/browser/runtime';
import { faviconTone, type FaviconTone } from './favicon-contrast';

const globe =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='%23888892' stroke-width='1.5'%3E%3Ccircle cx='10' cy='10' r='7.3'/%3E%3Cellipse cx='10' cy='10' rx='3' ry='7.3'/%3E%3Cpath d='M3 10h14'/%3E%3C/svg%3E";

export function Favicon({ url, fallback }: { url: string; fallback?: string }) {
  const src = useMemo(() => getFaviconUrl(url, fallback), [url, fallback]);
  const [loaded, setLoaded] = useState<{ src: string; tone: FaviconTone | 'failed' }>();
  const tone = loaded?.src === src ? loaded.tone : undefined;
  const missing = !src || tone === 'failed';
  return (
    <img
      key={src}
      class="favicon"
      alt=""
      loading="lazy"
      src={missing ? globe : src}
      data-favicon-tone={missing ? 'normal' : tone}
      onLoad={({ currentTarget }) => {
        if (!missing) setLoaded({ src, tone: faviconTone(currentTarget) });
      }}
      onError={() => {
        if (!missing) setLoaded({ src, tone: 'failed' });
      }}
    />
  );
}
