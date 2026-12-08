'use client';
// The block editor shared by news and custom pages: an ordered list of content blocks
// (page header, text, photo, gallery, video, request button, the centre's numbers).
import { useRef, useState } from 'react';
import { clip, ru } from '@/lib/admin/fmt';
import { useLoad } from '@/lib/admin/store';
import type { Block, BlockType, Loc, Media } from '@/lib/admin/types';
import { usePicker } from '../Picker';
import { Field, Icon, LocField, TextField, Thumb } from '../ui';
import { providerOf } from './MediaLib';

// [name, icon], in the order of the «Добавить блок» buttons
export const BLOCKS: Record<BlockType, [label: string, icon: string]> = {
  hero: ['Шапка', 'heading'], text: ['Текст', 'text'], image: ['Фото', 'image'], gallery: ['Галерея', 'grid'],
  video: ['Видео', 'video'], cta: ['Кнопка заявки', 'send'], stats: ['Цифры центра', 'hash'],
};

/** A block as it is when just added. */
export function newBlock(type: BlockType): Block {
  switch (type) {
    case 'hero': return { type, heading: { ru: 'Заголовок' }, text: { ru: '' } };
    case 'text': return { type, heading: { ru: '' }, text: { ru: '' } };
    case 'image': return { type, src: '', caption: { ru: '' } };
    case 'gallery': return { type, items: [] };
    case 'video': return { type, url: '', caption: { ru: '' } };
    case 'cta': return {
      type,
      heading: { ru: 'Остались вопросы?', en: 'Still have questions?' },
      text: { ru: 'Менеджер ответит и подберёт курс.', en: 'A manager will answer and help you choose a course.' },
      button: { ru: 'Оставить заявку', en: 'Send a request' },
    };
    case 'stats': return { type };
  }
}

/** A video link the site cannot show: the block would stay empty on the page. */
export const badVideo = (b: Block): boolean => b.type === 'video' && !!b.url.trim() && !providerOf(b.url);

/** The first text of a document, shortened: what search engines get when no description is written. */
export function firstText(blocks: Block[]): Loc {
  const b = blocks.find((x): x is Extract<Block, { text: Loc }> => 'text' in x && !!(x.text?.ru || x.text?.en));
  return { ru: clip(b?.text.ru ?? '', 160), en: clip(b?.text.en ?? '', 160) };
}

const optional = (label: string) => <>{label} <span className="opt">необязательно</span></>;

function BlockFields({ block: b, onChange, videos, strict }: { block: Block; onChange: (b: Block) => void; videos: Media[]; strict: boolean }) {
  const pick = usePicker();
  switch (b.type) {
    case 'hero':
      return (
        <>
          <LocField label="Заголовок" value={b.heading} onChange={heading => onChange({ ...b, heading })} maxLength={140} />
          <LocField area rows={2} label="Подзаголовок" value={b.text} onChange={text => onChange({ ...b, text })} />
        </>
      );
    case 'text':
      return (
        <>
          <LocField label={optional('Подзаголовок')} value={b.heading} onChange={heading => onChange({ ...b, heading })} maxLength={140} />
          <LocField area rows={5} label="Текст" hint="Пустая строка — новый абзац." value={b.text} onChange={text => onChange({ ...b, text })} />
        </>
      );
    case 'image':
      return (
        <>
          <div className="imgf">
            <span className="imgf__pv"><Thumb src={b.src} /></span>
            <div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={async () => { const src = await pick('Фото для блока'); if (src) onChange({ ...b, src }); }}>
                <Icon name="image" /> {b.src ? 'Заменить фото' : 'Выбрать фото'}
              </button>
            </div>
          </div>
          <LocField label={optional('Подпись под фото')} value={b.caption} onChange={caption => onChange({ ...b, caption })} maxLength={140} />
        </>
      );
    case 'gallery':
      return (
        <>
          <div className="thumbs">
            {b.items.map((src, j) => (
              <span className="thumb" key={`${j}-${src}`}>
                <img src={src} alt="" />
                <button type="button" aria-label={`Убрать фото ${j + 1}`} onClick={() => onChange({ ...b, items: b.items.filter((_, k) => k !== j) })}><Icon name="x" /></button>
              </span>
            ))}
            <button type="button" className="thumb thumb--add" aria-label="Добавить фото в галерею" onClick={async () => { const src = await pick('Добавить фото в галерею'); if (src) onChange({ ...b, items: [...b.items, src] }); }}>
              <Icon name="plus" />
            </button>
          </div>
          <span className="hint">Посетитель откроет фото крупно, нажав на него.</span>
        </>
      );
    case 'video': {
      const provider = providerOf(b.url), empty = !b.url.trim();
      const unknown = 'Ссылка не распознана — проверьте адрес';
      return (
        <>
          <TextField
            label="Ссылка на видео" inputMode="url" maxLength={300} placeholder="Ссылка на YouTube, Rutube, VK Видео или .mp4"
            value={b.url} onChange={url => onChange({ ...b, url })}
            hint={empty ? 'Скопируйте ссылку на видео из браузера' : provider ? `Распознано: ${provider}` : strict ? undefined : unknown}
            // Red only after an attempt to save: while the link is being typed it is just a hint
            error={strict && !empty && !provider ? `${unknown}. Подойдут YouTube, Rutube, VK Видео или прямая ссылка на файл .mp4.` : undefined}
          />
          {videos.length ? (
            <select className="select" aria-label="Видео из медиатеки" value={videos.some(m => m.url === b.url) ? b.url : ''} onChange={e => { if (e.target.value) onChange({ ...b, url: e.target.value }); }}>
              <option value="">Или выберите из медиатеки…</option>
              {videos.map(m => <option key={m.id} value={m.url}>{ru(m.name) || m.url}</option>)}
            </select>
          ) : null}
          <LocField label={optional('Подпись')} value={b.caption} onChange={caption => onChange({ ...b, caption })} maxLength={140} />
        </>
      );
    }
    case 'cta':
      return (
        <>
          <LocField label="Заголовок" value={b.heading} onChange={heading => onChange({ ...b, heading })} maxLength={140} />
          <LocField label={optional('Текст')} value={b.text} onChange={text => onChange({ ...b, text })} maxLength={200} />
          <LocField label="Текст кнопки" value={b.button} onChange={button => onChange({ ...b, button })} maxLength={40} />
          <span className="hint">Кнопка открывает форму заявки — заявка придёт в раздел «Заявки».</span>
        </>
      );
    case 'stats':
      return <p className="hint">Цифры берутся из «Тексты сайта → О центре» — там их можно изменить.</p>;
  }
}

/**
 * The list of blocks with «add», «move», «repeat» and «remove». `types` are the blocks that can be
 * added here; `strict` turns problems into errors once the person has tried to save.
 */
export function BlockList({ blocks, onChange, types, strict }: { blocks: Block[]; onChange: (blocks: Block[]) => void; types: BlockType[]; strict: boolean }) {
  const videos = (useLoad<Media[]>('/media').data ?? []).filter(m => m.kind === 'video');
  // Blocks have no ids of their own, so each gets one here: a block keeps its fields (and focus) when it moves
  const [order, setOrder] = useState(() => ({ ids: blocks.map((_, i) => i), next: blocks.length }));
  const ids = order.ids.length === blocks.length ? order.ids : blocks.map((_, i) => -1 - i);
  const box = useRef<HTMLDivElement>(null);

  const apply = (nextBlocks: Block[], nextIds: number[], added = 0) => {
    setOrder({ ids: nextIds, next: order.next + added });
    onChange(nextBlocks);
  };
  const add = (type: BlockType) => {
    apply([...blocks, newBlock(type)], [...ids, order.next], 1);
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    requestAnimationFrame(() => box.current?.lastElementChild?.scrollIntoView({ block: 'nearest', behavior: smooth ? 'smooth' : 'auto' }));
  };
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= blocks.length) return;
    const b = [...blocks], k = [...ids];
    [b[i], b[j]] = [b[j], b[i]];
    [k[i], k[j]] = [k[j], k[i]];
    apply(b, k);
  };
  const repeat = (i: number) => apply(
    [...blocks.slice(0, i + 1), structuredClone(blocks[i]), ...blocks.slice(i + 1)],
    [...ids.slice(0, i + 1), order.next, ...ids.slice(i + 1)],
    1,
  );
  const remove = (i: number) => apply(blocks.filter((_, k) => k !== i), ids.filter((_, k) => k !== i));
  const edit = (i: number, b: Block) => onChange(blocks.map((x, k) => (k === i ? b : x)));

  return (
    <>
      <div className="pblocks" ref={box}>
        {blocks.length ? blocks.map((b, i) => (
          <div className="pblock" key={ids[i]}>
            <div className="pblock__head">
              <span className="fic"><Icon name={BLOCKS[b.type][1]} /></span><b>{BLOCKS[b.type][0]}</b>
              <button type="button" className="btn btn-ghost btn-icon" aria-label={`Поднять блок ${i + 1}`} disabled={!i} onClick={() => move(i, -1)}><Icon name="chev-up" /></button>
              <button type="button" className="btn btn-ghost btn-icon" aria-label={`Опустить блок ${i + 1}`} disabled={i === blocks.length - 1} onClick={() => move(i, 1)}><Icon name="chev-down" /></button>
              <button type="button" className="btn btn-ghost btn-icon" aria-label={`Повторить блок ${i + 1}`} title="Повторить" onClick={() => repeat(i)}><Icon name="copy" /></button>
              <button type="button" className="btn btn-ghost btn-icon btn-danger" aria-label={`Удалить блок ${i + 1}`} title="Удалить" onClick={() => remove(i)}><Icon name="trash" /></button>
            </div>
            <BlockFields block={b} onChange={x => edit(i, x)} videos={videos} strict={strict} />
          </div>
        )) : <p className="hint">Блоков пока нет — добавьте первый кнопками ниже.</p>}
      </div>
      <Field label="Добавить блок">
        <div className="addblk">
          {types.map(t => <button key={t} type="button" className="btn btn-secondary btn-sm" onClick={() => add(t)}><Icon name={BLOCKS[t][1]} /> {BLOCKS[t][0]}</button>)}
        </div>
      </Field>
    </>
  );
}
