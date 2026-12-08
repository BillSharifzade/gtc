import type { CSSProperties } from 'react';
import { SPRITE } from './sprite';

/** The hidden sprite every <Icon> and <VendorLogo> points into. Rendered once, in the layout. */
export function Sprite() {
  return <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" dangerouslySetInnerHTML={{ __html: SPRITE }} />;
}

export function Icon({ name, className }: { name: string; className?: string }) {
  return (
    <svg className={className ? `i ${className}` : 'i'} aria-hidden="true">
      <use href={`#i-${name}`} />
    </svg>
  );
}

/** The GTC mark on its own, e.g. in the header. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg className={className} aria-hidden="true">
      <use href="#gtc-mark" />
    </svg>
  );
}

// [name, viewBox of the symbol, brand colour on hover, height in px, wordmark next to the sign]
const LOGOS: Record<string, [string, string, string, number, string?]> = {
  cisco: ['Cisco', '-0.04 5.63 24.08 12.74', '#1BA0D7', 32],
  vmware: ['VMware', '-0.04 10.06 24.08 3.88', '#717074', 17],
  fortinet: ['Fortinet', '-0.04 3.38 24.08 17.23', '#EE3124', 22, 'FORTINET'],
  huawei: ['Huawei', '-0.04 2.92 24.08 18.16', '#E40F20', 26, 'HUAWEI'],
  pearson: ['Pearson VUE', '0.96 -0.04 22.08 24.08', '#0A5DA8', 26, 'Pearson VUE'],
  comptia: ['CompTIA', '-0.04 9.33 24.08 5.34', '#C8202F', 19],
  isc2: ['ISC2', '-0.04 7.51 24.08 8.98', '#3AA346', 21],
  citrix: ['Citrix', '3.86 -0.04 16.28 24.08', '#5A3F99', 26, 'citrix'],
  netapp: ['NetApp', '-0.04 1.96 24.08 20.08', '#0067C5', 19, 'NetApp'],
};
export const hasLogo = (id: string) => id in LOGOS;

/** Official vendor logo. `bare` drops the wordmark; `text` is used for vendors without a logo of their own (GTC). */
export function VendorLogo({ id, bare, text }: { id: string; bare?: boolean; text?: string }) {
  const logo = LOGOS[id];
  if (!logo) {
    const label = text || 'GTC';
    return (
      <span className="lg lg--gtc" role="img" aria-label={label} style={{ '--c': 'var(--brand)', '--h': '28px', '--ar': '.875' } as CSSProperties}>
        <svg className="mk" viewBox="0 0 700 800" aria-hidden="true">
          <use href="#gtc-mark" />
        </svg>
        <span aria-hidden="true">{label}</span>
      </span>
    );
  }
  const [name, viewBox, color, height, wordmark] = logo;
  const [, , w, h] = viewBox.split(' ').map(Number);
  return (
    <span className={`lg lg--${id}`} role="img" aria-label={name} style={{ '--c': color, '--h': `${height}px`, '--ar': (w / h).toFixed(3) } as CSSProperties}>
      <svg viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
        <use href={`#lg-${id}`} />
      </svg>
      {wordmark && !bare ? <span aria-hidden="true">{wordmark}</span> : null}
    </span>
  );
}
