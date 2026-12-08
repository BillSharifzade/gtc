'use client';
// Choosing a photo: upload a new one or take one from the media library. Any screen can ask for
// a photo with `const pick = usePicker(); const path = await pick('Обложка курса')`.
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { upload } from '@/lib/admin/api';
import { count, ru, sizeOf } from '@/lib/admin/fmt';
import { refresh, useLoad } from '@/lib/admin/store';
import type { Media } from '@/lib/admin/types';
import { Field, Icon, LoadState, Modal, Thumb, fail } from './ui';

type Pick = (title: string) => Promise<string | null>;
const PickCtx = createContext<Pick>(() => Promise.resolve(null));
/** Returns a function that opens the picker and resolves with the photo's path, or null if cancelled. */
export const usePicker = () => useContext(PickCtx);

/** Sends chosen files to the server and reports problems. Returns the new library entries. */
export async function uploadFiles(list: FileList | File[] | null): Promise<Media[]> {
  const files = [...(list ?? [])];
  const photos = files.filter(f => f.type.startsWith('image/')).slice(0, 12);
  if (!photos.length) {
    if (files.length) fail({});
    return [];
  }
  try {
    const saved = await upload(photos);
    refresh('/media');
    return saved;
  } catch (e) {
    fail(e);
    return [];
  }
}

/** The dashed "choose or drop photos here" area. */
export function DropZone({ title, hint, multiple, onFiles, busy }: { title: string; hint: string; multiple?: boolean; onFiles: (files: FileList | null) => void; busy?: boolean }) {
  const [over, setOver] = useState(false);
  return (
    <label
      className={`drop${over ? ' over' : ''}${busy ? ' is-busy' : ''}`}
      onDragOver={e => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={e => { e.preventDefault(); setOver(false); onFiles(e.dataTransfer.files); }}
    >
      <Icon name="upload" />
      <b>{busy ? 'Загружаем…' : title}</b>
      <small>{hint}</small>
      <input type="file" accept="image/*" multiple={multiple} hidden onChange={e => { onFiles(e.target.files); e.target.value = ''; }} />
    </label>
  );
}

function PickerDialog({ title, done }: { title: string; done: (path: string | null) => void }) {
  const { data, error, reload } = useLoad<Media[]>('/media');
  const [busy, setBusy] = useState(false);
  const images = (data ?? []).filter(m => m.kind === 'image');
  const add = async (files: FileList | null) => {
    setBusy(true);
    const [first] = await uploadFiles(files);
    setBusy(false);
    if (first) done(first.path);
  };
  return (
    <Modal
      wide title={title} sub="Загрузите новое фото или выберите из медиатеки" onClose={() => done(null)}
      foot={<><span className="hint">В медиатеке {count(images.length, ['фото', 'фото', 'фото'])}</span><div><button type="button" className="btn btn-secondary" onClick={() => done(null)}>Отмена</button></div></>}
    >
      <DropZone title="Загрузить с компьютера или телефона" hint="JPG, PNG или WebP · можно перетащить сюда" onFiles={add} busy={busy} />
      {!data ? <LoadState error={error} retry={reload} /> : (
        <div className="mgrid">
          {images.map(m => (
            <button key={m.id} type="button" className="mitem" onClick={() => done(m.path)}>
              <span className="mitem__img"><Thumb src={m.thumb || m.path} /></span>
              <span className="mitem__t"><span><b>{ru(m.name) || 'Фото'}</b><small>{sizeOf(m.bytes) || 'встроенное'}</small></span></span>
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}

export function PickerHost({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<{ title: string; resolve: (path: string | null) => void } | null>(null);
  const pick = useCallback<Pick>(title => new Promise(resolve => setOpen({ title, resolve })), []);
  return (
    <PickCtx.Provider value={pick}>
      {children}
      {open ? <PickerDialog title={open.title} done={path => { open.resolve(path); setOpen(null); }} /> : null}
    </PickCtx.Provider>
  );
}

/** A photo field: a preview with «Выбрать» and «Убрать». */
export function ImageField({ label, hint, value, onChange, title }: { label: ReactNode; hint?: ReactNode; value: string; onChange: (path: string) => void; title: string }) {
  const pick = usePicker();
  return (
    <Field label={label} hint={hint}>
      <div className="imgf">
        <span className="imgf__pv"><Thumb src={value} /></span>
        <div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={async () => { const p = await pick(title); if (p) onChange(p); }}><Icon name="upload" /> {value ? 'Заменить' : 'Выбрать фото'}</button>
          {value ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange('')}>Убрать</button> : null}
        </div>
      </div>
    </Field>
  );
}
