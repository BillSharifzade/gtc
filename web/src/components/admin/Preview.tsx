'use client';
// The live preview: an unsaved draft is sent to the server, and the real site renders it inside
// this frame (/preview/<lang>/<key>). Visitors keep seeing the published version until it is saved.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { put } from '@/lib/admin/api';
import { Icon, useLang } from './ui';

export type PreviewKind = 'design' | 'texts' | 'footer' | 'dict' | 'page' | 'news' | 'course';
const WIDTH = { desktop: 1280, tablet: 820, phone: 390 } as const;
type Device = keyof typeof WIDTH;
const DEVICES: [Device, string, string][] = [['desktop', 'Компьютер', 'monitor'], ['tablet', 'Планшет', 'tablet'], ['phone', 'Телефон', 'mobile']];

/** Plays the site's intro inside the preview frame (the frame itself never shows it on load). */
export function playIntro() {
  document.querySelector<HTMLIFrameElement>('.pvf iframe')?.contentWindow?.postMessage({ type: 'gtc-preview-intro' }, window.location.origin);
}

/**
 * `data` is the draft (its shape depends on `kind`); `address` is what the fake address bar shows;
 * `scroll` names the home-page block to bring into view (its element id).
 */
export function PreviewFrame({ kind, data, address = '', scroll, label = 'Предпросмотр сайта' }: { kind: PreviewKind; data: unknown; address?: string; scroll?: string; label?: string }) {
  const { lang } = useLang();
  const [device, setDevice] = useState<Device>('desktop');
  const [key, setKey] = useState('');
  const [nonce, setNonce] = useState(0);
  const [failed, setFailed] = useState(false);
  const stage = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null), frame = useRef<HTMLIFrameElement>(null);
  const sent = useRef('');
  // Whether the page in the frame is listening yet, and whether a draft was saved while it was still loading
  const ready = useRef(false), stale = useRef(false);
  const json = JSON.stringify(data);
  const src = key ? `/preview/${lang}/${key}?n=${nonce}` : '';

  // Send the draft a moment after the last change, then tell the frame to redraw
  useEffect(() => {
    const t = setTimeout(async () => {
      if (sent.current === json) return;
      try {
        const res = await put<{ key: string }>('/preview', { kind, data: JSON.parse(json) });
        sent.current = json;
        setFailed(false);
        setKey(res.key);
        if (ready.current) frame.current?.contentWindow?.postMessage({ type: 'gtc-preview' }, window.location.origin);
        else stale.current = true;
      } catch {
        setFailed(true);
      }
    }, sent.current ? 350 : 0);
    return () => clearTimeout(t);
  }, [json, kind]);

  // A new address means a new page load: wait until it says it is listening
  useEffect(() => {
    ready.current = false;
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== frame.current?.contentWindow || e.data?.type !== 'gtc-preview-ready') return;
      ready.current = true;
      if (stale.current) { stale.current = false; frame.current?.contentWindow?.postMessage({ type: 'gtc-preview' }, window.location.origin); }
      if (scroll) frame.current?.contentWindow?.postMessage({ type: 'gtc-preview-scroll', scroll, instant: true }, window.location.origin);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
    // `scroll` is read when the page reports in; moving between blocks is the next effect's job
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  // Moving to another block of the page scrolls the frame without a redraw
  useEffect(() => {
    if (scroll && ready.current) frame.current?.contentWindow?.postMessage({ type: 'gtc-preview-scroll', scroll }, window.location.origin);
  }, [scroll]);

  // The site inside is laid out at a real device width and scaled down to fit the panel
  useLayoutEffect(() => {
    const fit = () => {
      const s = stage.current, b = box.current, f = frame.current;
      if (!s || !b || !f) return;
      const w = WIDTH[device], sw = s.clientWidth - 28, sh = s.clientHeight - 28, scale = Math.min(1, sw / w);
      f.style.width = `${w}px`;
      f.style.height = `${sh / scale}px`;
      f.style.transform = `scale(${scale})`;
      b.style.width = `${w * scale}px`;
      b.style.height = `${sh}px`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    if (stage.current) ro.observe(stage.current);
    return () => ro.disconnect();
  }, [device, key]);

  return (
    <div className="pvf" aria-label={label}>
      <div className="pvf__bar">
        <div className="seg seg--icons" role="group" aria-label="Устройство">
          {DEVICES.map(([k, t, i]) => <button key={k} type="button" aria-pressed={device === k} aria-label={t} title={t} onClick={() => setDevice(k)}><Icon name={i} /></button>)}
        </div>
        <span className="pvf__url"><Icon name="lock" /><span>greentraincenter.com{lang === 'en' ? '/en' : ''}{address}</span></span>
        <span className="pvf__live"><i />{failed ? 'Нет связи' : 'Предпросмотр'}</span>
        <button type="button" className="btn btn-ghost btn-icon" aria-label="Обновить предпросмотр" title="Обновить" onClick={() => setNonce(n => n + 1)}><Icon name="rotate" /></button>
      </div>
      <div className="pvf__stage" ref={stage}>
        <div className={device === 'phone' ? 'pvf__frame is-phone' : 'pvf__frame'} ref={box}>
          {src ? <iframe ref={frame} src={src} title={label} /> : null}
        </div>
      </div>
    </div>
  );
}
