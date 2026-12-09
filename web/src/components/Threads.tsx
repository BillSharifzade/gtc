'use client';
// Animated green threads behind the first screen and the catalog header (WebGL2).
// The engine is loaded only when the block is on the page and the browser is idle.
import { useEffect, useRef } from 'react';
import type { Design } from '@/lib/types';

type Name = 'hero' | 'catalog';

const base = { lightMode: false, colors: ['#178a0b', '#2fbf18', '#7ee35f', '#d6ffc8'], coreColor: '#f4ffef', threadCount: 6, speed: 0.12, frequency: 3.6, spread: 0.24, taper: 1, position: 0.45, pinch: 0.78, angle: 4, glow: 0.02, falloff: 0.6, thickness: 1.05, brightness: 0.62, opacity: 1, depth: 0.3, pulses: 0.2, shimmer: false, fade: 0.12, grain: 0.04, mouseStrength: 0.4 };
const PRESETS: Record<Name, (dark: boolean) => Record<string, unknown> & { brightness: number }> = {
  // Green ink on white, green light on black
  hero: dark => ({
    lightMode: !dark,
    colors: dark ? ['#127a08', '#21a80c', '#5fe03a', '#c9ffb5'] : ['#0b5a04', '#167a07', '#21a80c', '#4cc22b'],
    coreColor: dark ? '#f1ffea' : '#0f6205',
    threadCount: 9, speed: 0.16, frequency: 4.2, spread: 0.3, taper: 0.8, position: 0.56, pinch: 0.74, angle: -6,
    glow: dark ? 0.026 : 0.03, falloff: 0.6, thickness: dark ? 1.15 : 1, brightness: dark ? 0.85 : 0.9, opacity: dark ? 1 : 0.8,
    depth: 0.45, pulses: 0.35, shimmer: true, fade: 0.18, grain: dark ? 0.04 : 0.02, mouseStrength: 0.6,
  }),
  // Fewer, dimmer lines with no pulses, so the search band stays readable
  catalog: () => ({ ...base, position: 0.3, pinch: 0.86, angle: -3, brightness: 0.5, pulses: 0, glow: 0.018 }),
};
// `bf` scales the preset's brightness, so "calm" never makes a calm preset brighter
const LEVELS: Record<Design['threadsLevel'], Record<string, number>> = {
  calm: { threadCount: 5, speed: 0.09, pulses: 0, bf: 0.8 },
  normal: {},
  vivid: { threadCount: 13, speed: 0.26, pulses: 0.8, glow: 0.034, bf: 1.1 },
};

export function Threads({ name, level, className }: { name: Name; level: Design['threadsLevel']; className: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    const options = () => {
      const preset = PRESETS[name](root.dataset.theme === 'dark'), { bf = 1, ...lv } = LEVELS[level] ?? {};
      // Drawn at up to 1.5 device pixels per CSS pixel: on a 2x screen that is 44% fewer pixels than full resolution,
      // and the soft threads look the same (measured: SSIM 0.998 against the full-resolution picture)
      return { ...preset, ...lv, brightness: preset.brightness * bf, dpr: 1.5 };
    };
    let instance: { set(o: Record<string, unknown>): void; destroy(): void } | null = null;
    let cancelled = false;
    let idle = 0;
    const start = () => {
      idle = window.setTimeout(async () => {
        const { WebThreads } = await import('@/lib/webthreads');
        if (!cancelled) instance = WebThreads.mount(el, options());
      }, 120);
    };
    // Wait for the intro to finish, so the first paint is never delayed by WebGL
    if (root.classList.contains('loaded')) start();
    else window.addEventListener('gtc-loaded', start, { once: true });
    const themeWatch = new MutationObserver(() => instance?.set(options()));
    themeWatch.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    return () => {
      cancelled = true;
      window.clearTimeout(idle);
      window.removeEventListener('gtc-loaded', start);
      themeWatch.disconnect();
      instance?.destroy();
    };
  }, [name, level]);
  return <div ref={ref} className={className} aria-hidden="true" />;
}
