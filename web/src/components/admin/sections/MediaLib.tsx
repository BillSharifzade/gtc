'use client';
// Медиатека: the photos the site uses, uploads, and video links.
import { useState } from 'react';
import { videoSource } from '@/components/Blocks';
import { del, patch, post, put } from '@/lib/admin/api';
import { ago, count, ru, sizeOf } from '@/lib/admin/fmt';
import { refresh, useLoad } from '@/lib/admin/store';
import type { Course, Media, NewsDoc, Review, Settings } from '@/lib/admin/types';
import type { SectionProps } from '../Admin';
import { DropZone, uploadFiles, usePicker } from '../Picker';
import { A } from '../nav';
import { Icon, LoadState, PageHead, SureButton, Tabs, Thumb, fail, toast } from '../ui';

// Photo places on the home page: [title, where it is]
export const SLOT_META: Record<string, [string, string]> = {
  'about-1': ['О центре · фото 1', 'Большое, слева'],
  'about-2': ['О центре · фото 2', 'Вверху по центру'],
  'about-3': ['О центре · фото 3', 'Вверху справа'],
  'about-4': ['О центре · фото 4', 'Широкое, внизу'],
  vue: ['Экзамены Pearson VUE', 'Картинка справа от текста'],
  cta: ['Блок консультации', 'Если в «Внешнем виде» выбран вид «Фото»'],
};
const SLOT_DEFAULT: Record<string, string> = {
  'about-1': '/media/photo-stage.webp', 'about-2': '/media/photo-trainer.webp', 'about-3': '/media/photo-lab.webp',
  'about-4': '/media/photo-class.webp', vue: '/media/pearson-vue.webp', cta: '/media/cta-gtc.webp',
};

/** "YouTube", "Rutube", … for a video link the site can show; empty when it cannot. */
export function providerOf(url: string): string {
  if (!videoSource(url)) return '';
  return /youtu/.test(url) ? 'YouTube' : /rutube/.test(url) ? 'Rutube' : /vk(video)?\./.test(url) ? 'VK Видео' : 'видеофайл';
}

function Caption({ m }: { m: Media }) {
  const [text, setText] = useState(ru(m.name));
  const save = async () => {
    const name = text.trim();
    if (!name || name === ru(m.name)) { setText(ru(m.name)); return; }
    try { await patch(`/media/${m.id}`, { name: { ...m.name, ru: name } }); refresh('/media'); toast('Подпись сохранена'); } catch (e) { fail(e); }
  };
  return <input className="mitem__in" value={text} maxLength={80} aria-label="Подпись к фото" onChange={e => setText(e.target.value)} onBlur={save} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}

function Slots({ settings }: { settings: Settings }) {
  const pick = usePicker();
  const reviews = useLoad<Review[]>('/r/reviews').data ?? [], courses = useLoad<Course[]>('/r/courses').data ?? [], news = useLoad<NewsDoc[]>('/r/news').data ?? [];
  const team = settings.texts.team ?? [];
  const setSlot = async (k: string, path: string, message: string) => {
    try { await put('/settings/slots', { [k]: path }); refresh('/settings', '/media', '/feed'); toast(message, ['Посмотреть', '/']); } catch (e) { fail(e); }
  };
  const other: [href: string, src: string | undefined, title: string, sub: string][] = [
    ['/admin/texts?b=cta', team.find(m => m.photo)?.photo, 'Менеджеры офисов', `${team.filter(m => m.photo).length} из ${team.length} с фото · Тексты сайта → Консультация`],
    ['/admin/reviews', reviews.find(r => r.photo)?.photo, 'Авторы отзывов', `${reviews.filter(r => r.photo).length} из ${reviews.length} с фото · раздел «Отзывы»`],
    ['/admin/courses', courses.find(c => c.cover)?.cover, 'Обложки курсов', `${count(courses.filter(c => c.cover).length, ['курс', 'курса', 'курсов'])} с фото · карточка курса`],
    ['/admin/news', news.find(n => n.cover)?.cover, 'Новости и страницы', 'Обложки, фото и галереи · в редакторе публикации'],
  ];
  return (
    <>
      <section className="acard fcard">
        <h2><Icon name="image" />Фотографии в блоках главной<small>Нажмите «Заменить», чтобы загрузить новое фото или выбрать из медиатеки. Замена сразу появляется на сайте.</small></h2>
        <div className="slots">
          {Object.entries(SLOT_META).map(([k, [title, where]]) => {
            const cur = settings.slots[k] || SLOT_DEFAULT[k];
            return (
              <div className="slot" key={k}>
                <span className="slot__img tone"><Thumb src={cur} /></span>
                <span>
                  <b>{title}</b><small>{where}</small>
                  <span className="slot__acts">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={async () => { const p = await pick(`Фото: ${title}`); if (p) void setSlot(k, p, 'Фото заменено — уже на сайте'); }}><Icon name="upload" /> Заменить</button>
                    {cur !== SLOT_DEFAULT[k] ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSlot(k, SLOT_DEFAULT[k], 'Вернули прежнее фото')}>Вернуть</button> : null}
                  </span>
                </span>
              </div>
            );
          })}
        </div>
      </section>
      <section className="acard fcard">
        <h2><Icon name="users" />Фото в других разделах</h2>
        <div className="slots">
          {other.map(([href, src, title, sub]) => <A className="slot" href={href} key={href}><span className="slot__img"><Thumb src={src} /></span><span><b>{title}</b><small>{sub}</small></span></A>)}
        </div>
      </section>
    </>
  );
}

function Files({ images }: { images: Media[] }) {
  const [busy, setBusy] = useState(false);
  const add = async (files: FileList | null) => {
    setBusy(true);
    const saved = await uploadFiles(files);
    setBusy(false);
    if (saved.length) toast(saved.length === 1 ? 'Фото загружено' : `Загружено: ${count(saved.length, ['фото', 'фото', 'фото'])}`);
  };
  const remove = async (m: Media) => {
    try { await del(`/media/${m.id}`); refresh('/media'); toast('Фото удалено'); } catch (e) { fail(e); }
  };
  return (
    <>
      <section className="acard fcard">
        <h2><Icon name="upload" />Загрузить фото</h2>
        <DropZone multiple busy={busy} onFiles={add} title="Выберите фото или перетащите их сюда" hint="JPG, PNG или WebP · до 12 файлов за раз · большие фото уменьшим автоматически" />
      </section>
      <section className="acard fcard">
        <h2><Icon name="grid" />Все фото · {images.length}<small>Подпись к фото нужна поисковикам и людям с плохим зрением.</small></h2>
        <div className="mgrid">
          {images.map(m => {
            const used = m.used ?? [];
            return (
              <div className="mitem" key={m.id}>
                <span className="mitem__img"><Thumb src={m.thumb || m.path} /></span>
                <Caption m={m} />
                <span className="mitem__t">
                  <span>
                    <small className={used.length ? 'use' : undefined} title={used.join(', ')}>{used.length ? `На сайте: ${used[0]}${used.length > 1 ? ` и ещё ${used.length - 1}` : ''}` : 'Не используется'}</small>
                    <small>{sizeOf(m.bytes) || 'встроенное'}{m.width ? ` · ${m.width}×${m.height}` : ''}</small>
                  </span>
                  {used.length
                    ? <button type="button" className="btn btn-ghost btn-icon" disabled title="Фото показано на сайте — сначала замените его там" aria-label="Удалить нельзя: фото используется"><Icon name="lock" /></button>
                    : <SureButton icon className="btn btn-ghost btn-icon btn-danger" label="" onConfirm={() => remove(m)} />}
                </span>
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}

function Videos({ videos }: { videos: Media[] }) {
  const [url, setUrl] = useState(''), [name, setName] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const add = async () => {
    if (!providerOf(url)) { setError('Не получилось распознать ссылку. Подойдут YouTube, Rutube, VK Видео или прямая ссылка на файл .mp4.'); return; }
    setError(''); setBusy(true);
    try { await post('/media/video', { url: url.trim(), name: name.trim() }); refresh('/media'); setUrl(''); setName(''); toast('Видео добавлено — выберите его в блоке «Видео»'); } catch (e) { fail(e); }
    setBusy(false);
  };
  const remove = async (m: Media) => {
    try { await del(`/media/${m.id}`); refresh('/media'); toast('Видео удалено из медиатеки'); } catch (e) { fail(e); }
  };
  return (
    <>
      <section className="acard fcard">
        <h2><Icon name="video" />Добавить видео<small>Ссылка на YouTube, Rutube, VK Видео или файл .mp4. Видео вставляется в страницы и новости блоком «Видео».</small></h2>
        <form className="vform" noValidate onSubmit={e => { e.preventDefault(); void add(); }}>
          <input className="input" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" aria-label="Ссылка на видео" />
          <input className="input" value={name} onChange={e => setName(e.target.value)} placeholder="Название, например «Экскурсия по центру»" aria-label="Название видео" maxLength={80} />
          <button className="btn btn-primary" type="submit" disabled={busy}><Icon name="plus" /> Добавить</button>
        </form>
        {error ? <p className="err">{error}</p> : null}
      </section>
      <section className="acard fcard">
        <h2><Icon name="play" />Видео · {videos.length}</h2>
        {videos.length ? (
          <div className="mgrid">
            {videos.map(m => (
              <div className="mitem" key={m.id}>
                <span className="mitem__img"><Icon name="video" /><span className="vtag"><Icon name="play" />{providerOf(m.url) || 'видео'}</span></span>
                <span className="mitem__t"><span><b>{ru(m.name)}</b><small>{providerOf(m.url) || 'видео'} · {ago(m.created_at)}</small></span><SureButton icon className="btn btn-ghost btn-icon btn-danger" label="" onConfirm={() => remove(m)} /></span>
              </div>
            ))}
          </div>
        ) : <p className="hint">Видео пока нет. Добавьте ссылку выше — потом её можно выбрать в блоке «Видео» на любой странице.</p>}
      </section>
    </>
  );
}

export function MediaLib({ q }: SectionProps) {
  const tab = ['files', 'video'].includes(q.get('tab') ?? '') ? q.get('tab')! : 'slots';
  const media = useLoad<Media[]>('/media'), settings = useLoad<Settings>('/settings');
  const [busy, setBusy] = useState(false);
  if (!media.data || !settings.data) return <div className="apage"><LoadState error={media.error ?? settings.error} retry={media.error ? media.reload : settings.reload} /></div>;
  const images = media.data.filter(m => m.kind === 'image'), videos = media.data.filter(m => m.kind === 'video');
  const quick = async (files: FileList | null) => {
    setBusy(true);
    const saved = await uploadFiles(files);
    setBusy(false);
    if (saved.length) toast(`Загружено: ${count(saved.length, ['фото', 'фото', 'фото'])}`, ['Все фото', '/admin/media?tab=files']);
  };
  return (
    <div className="apage">
      <PageHead title="Медиатека" sub="Фото и видео сайта: замените любую фотографию на главной, загрузите новые для страниц и новостей, добавьте видео.">
        <label className={busy ? 'btn btn-primary is-busy' : 'btn btn-primary'}><Icon name="upload" /> {busy ? 'Загружаем…' : 'Загрузить фото'}<input type="file" accept="image/*" multiple hidden onChange={e => { void quick(e.target.files); e.target.value = ''; }} /></label>
      </PageHead>
      <Tabs label="Раздел медиатеки" current={tab} items={[['slots', 'Фото на сайте', '/admin/media', Object.keys(SLOT_META).length], ['files', 'Все фото', '/admin/media?tab=files', images.length], ['video', 'Видео', '/admin/media?tab=video', videos.length]]} />
      <div className="fcards">
        {tab === 'slots' ? <Slots settings={settings.data} /> : tab === 'files' ? <Files images={images} /> : <Videos videos={videos} />}
      </div>
    </div>
  );
}
