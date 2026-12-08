// Content blocks that news items and custom pages are built from in the admin panel.
import { Icon } from './Icon';
import type { Dict } from '@/lib/i18n';
import { nf } from '@/lib/i18n';
import { applyAttr, tidy } from '@/lib/ui';
import type { Block, Locale, Texts } from '@/lib/types';

/** Recognises a link to a hosted video and returns what to embed. */
export function videoSource(raw: string): { kind: 'iframe' | 'file'; src: string } | null {
  const u = (raw || '').trim();
  let m = u.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/);
  if (m) return { kind: 'iframe', src: `https://www.youtube-nocookie.com/embed/${m[1]}` };
  m = u.match(/rutube\.ru\/(?:video|play\/embed)\/([\da-f]{32})/i);
  if (m) return { kind: 'iframe', src: `https://rutube.ru/play/embed/${m[1]}` };
  m = u.match(/vk(?:video)?\.(?:com|ru)\/(?:.*[?&]z=)?video(-?\d+)_(\d+)/);
  if (m) return { kind: 'iframe', src: `https://vk.com/video_ext.php?oid=${m[1]}&id=${m[2]}` };
  if (/^(https?:\/\/|\/media\/)\S+\.(mp4|webm)(\?\S*)?$/i.test(u)) return { kind: 'file', src: u };
  return null;
}

const paragraphs = (text: string) => (text || '').split(/\n\s*\n/).map(s => s.trim()).filter(Boolean);

type Props = { blocks: Block[]; d: Dict; locale: Locale; stats: Texts['stats']; /** A page (not a news item): the first "hero" block carries the page's h1. */ page?: boolean };

export function Blocks({ blocks, d, locale, stats, page }: Props) {
  return (
    <>
      {blocks.map((b, i) => {
        switch (b.type) {
          case 'hero': {
            const H = i === 0 && page ? 'h1' : 'h2';
            return (
              <section key={i} className="pb pb-hero">
                <H>{tidy(b.heading)}</H>
                {paragraphs(b.text).map((p, j) => <p key={j}>{p}</p>)}
              </section>
            );
          }
          case 'text':
            if (!b.heading && !b.text) return null;
            return (
              <section key={i} className="pb">
                {b.heading ? <h2>{tidy(b.heading)}</h2> : null}
                {paragraphs(b.text).map((p, j) => <p key={j}>{p}</p>)}
              </section>
            );
          case 'image':
            if (!b.src) return null;
            return (
              <figure key={i} className="pb pbf">
                <div className="pbf__img tone"><img src={b.src} alt={b.caption || ''} loading="lazy" decoding="async" /></div>
                {b.caption ? <figcaption>{b.caption}</figcaption> : null}
              </figure>
            );
          case 'gallery':
            if (!b.items?.length) return null;
            return (
              <div key={i} className="pb gallery">
                {b.items.map((src, j) => (
                  <button key={j} type="button" className="tone" data-lightbox={src} aria-label={d.news.openPhoto}>
                    <img src={src} alt="" loading="lazy" decoding="async" />
                  </button>
                ))}
              </div>
            );
          case 'video': {
            const v = videoSource(b.url);
            // A video block without a link is still being prepared in the admin panel: show nothing
            if (!v) return null;
            return (
              <figure key={i} className="pb pbf">
                <div className="video">
                  {v.kind === 'file' ? (
                    <video src={v.src} controls preload="metadata" />
                  ) : (
                    <iframe src={v.src} title={b.caption || 'Video'} loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
                  )}
                </div>
                {b.caption ? <figcaption>{b.caption}</figcaption> : null}
              </figure>
            );
          }
          case 'cta':
            return (
              <section key={i} className="pb pb-cta">
                <div>
                  <h2>{tidy(b.heading)}</h2>
                  {b.text ? <p>{b.text}</p> : null}
                </div>
                <button type="button" className="btn btn-primary btn-lg" data-apply={applyAttr({ mode: 'pick' })}>{b.button || d.nav.apply} <Icon name="arrow-right" /></button>
              </section>
            );
          case 'stats':
            return (
              <ul key={i} className="pb stats">
                {stats.map((s, j) => (
                  <li key={j}><b>{nf(locale, s.value)}{s.suffix}</b><span>{s.label}</span></li>
                ))}
              </ul>
            );
          default:
            return null;
        }
      })}
    </>
  );
}
