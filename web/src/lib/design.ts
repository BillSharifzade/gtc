// Turns the design settings from the admin panel into CSS and the tiny script that runs before first paint.
import type { Design, Locale } from './types';

// [brand, accent (light), accent hover (light), accent (dark), accent hover (dark)]
const ACCENTS: Record<Design['accent'], [string, string, string, string, string]> = {
  green: ['#21a80c', '#167a07', '#0f6205', '#2fbf18', '#46d12e'],
  forest: ['#15803d', '#166534', '#14532d', '#4ade80', '#86efac'],
  emerald: ['#10b981', '#047857', '#065f46', '#34d399', '#6ee7b7'],
  lime: ['#65a30d', '#4d7c0f', '#3f6212', '#a3e635', '#bef264'],
  teal: ['#0d9488', '#0f766e', '#115e59', '#2dd4bf', '#5eead4'],
};
// CSS family and the file prefix in /public/fonts
const FONTS: Record<Design['font'], [string, string]> = { geist: ['Geist', 'geist'], onest: ['Onest', 'onest'], manrope: ['Manrope', 'manrope'], tech: ['Geist', 'geist'] };
const MARQUEE = { slow: '80s', normal: '46s', fast: '24s', off: '46s' };

export function designCss(D: Design): string {
  const [family] = FONTS[D.font] ?? FONTS.geist;
  let css = `:root{--font-sans:"${family}";${D.font === 'tech' ? '--font-mono:"Geist Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;' : ''}--mq:${MARQUEE[D.marquee] ?? '46s'}}`;
  const a = ACCENTS[D.accent];
  if (a && D.accent !== 'green') {
    const [brand, acc, accH, accD, accDH] = a;
    css += `:root{--brand:${brand};--accent:${acc};--accent-hover:${accH};--accent-soft:color-mix(in srgb,${brand} 10%,#fff);--accent-line:color-mix(in srgb,${brand} 34%,#fff)}`
      + `[data-theme=dark]{--brand:${accD};--accent:${accD};--accent-hover:${accDH};--accent-soft:color-mix(in srgb,${accD} 12%,transparent);--accent-line:color-mix(in srgb,${accD} 32%,transparent)}`;
  }
  return css;
}

/** Font files worth preloading: the scripts this language actually uses. */
export function fontPreloads(D: Design, locale: Locale): string[] {
  const [, file] = FONTS[D.font] ?? FONTS.geist;
  return [...(locale === 'ru' ? ['cyrillic'] : []), 'latin'].map(s => `/fonts/${file}-${s}-wght-normal.woff2`);
}

/**
 * Runs in <head> before anything is painted: picks the theme (the visitor's choice, else the site default),
 * enables entrance animations, and plays the intro once per browser session. Everything it hides is
 * visible again without JavaScript, and a watchdog shows the page if the app is slow to start.
 */
export function bootScript(D: Design): string {
  // The announcement text is free-form: keep it from closing the <script> element it is embedded in
  const cfg = JSON.stringify({ theme: D.theme, reveal: D.reveal, pre: D.preloader, bar: D.bar.on ? D.bar.text : '' }).replaceAll('<', '\\u003c');
  return `(function(){var h=document.documentElement,D=${cfg},mm=window.matchMedia,t=null,seen='1';`
    + `try{t=localStorage.getItem('gtc-theme')}catch(e){}`
    + `if(t!=='dark'&&t!=='light')t=D.theme==='dark'||(D.theme==='auto'&&mm('(prefers-color-scheme: dark)').matches)?'dark':'light';`
    + `h.dataset.theme=t;`
    + `var red=mm('(prefers-reduced-motion: reduce)').matches;`
    + `try{seen=sessionStorage.getItem('gtc-pre')}catch(e){}`
    + `try{if(D.bar&&localStorage.getItem('gtc-bar')===D.bar)h.classList.add('abar-off')}catch(e){}`
    + `if(D.reveal&&!red){h.classList.add('anim');setTimeout(function(){if(!window.__gtcReady)h.classList.remove('anim')},5000)}`
    + `function done(){h.classList.add('loaded');window.dispatchEvent(new Event('gtc-loaded'))}`
    + `if(!D.pre||red||seen){h.classList.add('loaded');return}`
    + `try{sessionStorage.setItem('gtc-pre','1')}catch(e){}`
    + `h.classList.remove('no-pre');`
    + `var t0=performance.now(),ready=document.readyState==='complete';`
    + `if(!ready)window.addEventListener('load',function(){ready=true},{once:true});`
    + `function step(now){var el=now-t0,p=Math.min(1,el/1100);if(!ready&&el<3500)p=Math.min(p,.9);`
    + `var n=document.getElementById('prePct'),b=document.getElementById('preBar');`
    + `if(n)n.textContent=('00'+Math.round(p*100)).slice(-3);if(b)b.style.transform='scaleX('+p+')';`
    + `if(p>=1){done();return}requestAnimationFrame(step)}`
    + `requestAnimationFrame(step)})()`;
}
