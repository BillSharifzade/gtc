'use client';
// Внешний вид: style, font, colour, animations and the order of the home-page blocks.
// The right-hand frame shows the real site with the unsaved draft; visitors see it after «Опубликовать».
import { useState } from 'react';
import { put } from '@/lib/admin/api';
import { same } from '@/lib/admin/fmt';
import { remember, refresh, useLoad } from '@/lib/admin/store';
import type { Design, Settings } from '@/lib/admin/types';
import { A, useDirty } from '../nav';
import { PreviewFrame, playIntro } from '../Preview';
import { Field, Icon, LangSwitch, LoadState, LocField, PageHead, SaveBar, Seg, SelectField, Switch, SwitchRow, fail, toast } from '../ui';

type SectionId = Design['sections'][number]['id'];
const SECTION_META: Record<SectionId, [string, string]> = {
  logos: ['Лента логотипов', 'Cisco, VMware, Fortinet, Huawei и другие'],
  dirs: ['Направления', 'Карточки вендоров и кнопка подбора курса'],
  steps: ['Как проходит обучение', 'Четыре шага от заявки до сертификата'],
  corp: ['Компаниям и отзывы', 'Обучение команд и отзывы слушателей'],
  news: ['Новости и события', 'Три последние публикации из раздела «Новости»'],
  vue: ['Экзамены Pearson VUE', 'Тёмно-зелёный блок с ноутбуком'],
  about: ['О центре и фотографии', 'Цифры и фотогалерея'],
  cta: ['Блок консультации', 'Зелёный баннер «Не знаете, с чего начать?»'],
  contacts: ['Офисы и контакты', 'Адреса, телефоны и мессенджеры'],
};
const PRESETS: [string, string, string, Partial<Design>][] = [
  ['strict', 'Строгий', 'Без нитей и карточек, минимум движения, чёрно-белые фото', { threads: false, badges: false, reveal: false, preloader: false, marquee: 'off', photos: 'mono' }],
  ['balanced', 'Сбалансированный', 'Спокойные нити, мягкие фото — рекомендуем', { threads: true, threadsLevel: 'calm', badges: true, reveal: true, preloader: true, marquee: 'normal', photos: 'soft' }],
  ['vivid', 'Яркий', 'Насыщенные нити и анимации, фото как есть', { threads: true, threadsLevel: 'vivid', badges: true, reveal: true, preloader: true, marquee: 'fast', photos: 'natural' }],
];
// [name, description, CSS family] — the files are in /public/fonts
const FONTS: [Design['font'], string, string, string][] = [
  ['geist', 'Geist', 'Один шрифт для всего сайта — чистый и современный', '"Geist"'],
  ['onest', 'Onest', 'Создан для кириллицы — мягче и хорошо читается', '"Onest"'],
  ['manrope', 'Manrope', 'Округлый и дружелюбный', '"Manrope"'],
  ['tech', 'Geist + моноширинный', 'Коды курсов и подписи — моноширинным', '"Geist"'],
];
const ACCENTS: [Design['accent'], string, string][] = [
  ['green', 'Фирменный', '#21a80c'], ['forest', 'Лесной', '#15803d'], ['emerald', 'Изумрудный', '#10b981'], ['lime', 'Лаймовый', '#65a30d'], ['teal', 'Бирюзовый', '#0d9488'],
];
/** What «Стандартный вид» returns to (the announcement keeps its own text). */
const STANDARD: Omit<Design, 'bar'> = {
  sections: (Object.keys(SECTION_META) as SectionId[]).map(id => ({ id, on: true })),
  accent: 'green', theme: 'light', font: 'geist', photos: 'soft', threads: true, threadsLevel: 'calm', announce: true, badges: true, boardRows: 6, newsHero: false, ctaMode: 'team',
  preloader: true, reveal: true, marquee: 'normal',
};

function Blocks({ sections, onChange }: { sections: Design['sections']; onChange: (s: Design['sections']) => void }) {
  // Index of the block being dragged, and of the one it is over
  const [drag, setDrag] = useState(-1), [over, setOver] = useState(-1);
  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= sections.length) return;
    const next = [...sections], [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onChange(next);
  };
  return (
    <ol className="blocks">
      <li className="block is-locked"><span className="block__grip"><Icon name="lock" /></span><span className="block__t"><b>Первый экран и табло</b><small>Всегда первым на странице</small></span></li>
      {sections.map((s, i) => {
        const [title, hint] = SECTION_META[s.id];
        return (
          <li
            key={s.id}
            className={`block${s.on ? '' : ' is-off'}${drag === i ? ' drag' : ''}${over === i && drag !== i ? ' over' : ''}`}
            draggable
            onDragStart={e => { setDrag(i); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)); }}
            onDragOver={e => { if (drag < 0) return; e.preventDefault(); setOver(i); }}
            onDrop={e => { e.preventDefault(); move(drag, i); setDrag(-1); setOver(-1); }}
            onDragEnd={() => { setDrag(-1); setOver(-1); }}
          >
            <span className="block__grip" aria-hidden="true"><Icon name="grip" /></span>
            <span className="block__t"><b>{title}</b><small>{hint}</small></span>
            <span className="block__acts">
              <button type="button" className="btn btn-ghost btn-icon" aria-label={`Поднять блок «${title}»`} disabled={!i} onClick={() => move(i, i - 1)}><Icon name="chev-up" /></button>
              <button type="button" className="btn btn-ghost btn-icon" aria-label={`Опустить блок «${title}»`} disabled={i === sections.length - 1} onClick={() => move(i, i + 1)}><Icon name="chev-down" /></button>
              <Switch checked={s.on} label={`Показывать блок «${title}»`} onChange={on => onChange(sections.map((x, n) => (n === i ? { ...x, on } : x)))} />
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Editor({ settings }: { settings: Settings }) {
  const saved = settings.design;
  const [D, setD] = useState<Design>(saved);
  const [saving, setSaving] = useState(false);
  const dirty = !same(D, saved);
  useDirty(dirty);
  const set = (p: Partial<Design>) => setD(v => ({ ...v, ...p }));
  const bar = (p: Partial<Design['bar']>) => setD(v => ({ ...v, bar: { ...v.bar, ...p } }));
  const presetOn = (p: Partial<Design>) => (Object.entries(p) as [keyof Design, unknown][]).every(([k, v]) => D[k] === v || (k === 'threadsLevel' && !D.threads));

  const save = async () => {
    setSaving(true);
    try {
      const next = await put<Design>('/settings/design', D);
      remember('/settings', { ...settings, design: next });
      setD(next);
      refresh('/feed', '/dashboard');
      toast('Опубликовано — сайт выглядит как в предпросмотре', ['Посмотреть', '/']);
    } catch (e) {
      fail(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="apage apage--wide">
      <PageHead title="Внешний вид сайта" sub="Стиль, шрифт, цвет, анимации и блоки главной страницы. Справа — живой предпросмотр: изменения видны сразу, а посетители увидят их после публикации.">
        <button type="button" className="btn btn-secondary" onClick={() => { setD(v => ({ ...STANDARD, bar: { ...v.bar, on: false } })); toast('Вернули стандартный вид — опубликуйте, чтобы применить на сайте'); }}><Icon name="rotate" /> Стандартный вид</button>
      </PageHead>
      <div className="dlay">
        <div className="dcol">
          <section className="acard fcard">
            <h2><Icon name="sparkle" />Общий стиль<small>Быстро меняет анимации и фото разом. Потом любую настройку можно поправить ниже.</small></h2>
            <div className="presets">
              {PRESETS.map(([k, title, hint, values]) => (
                <button key={k} type="button" className="presetopt" aria-pressed={presetOn(values)} onClick={() => { set(values); toast(`Стиль «${title}» — посмотрите в предпросмотре и опубликуйте`); }}><b>{title}</b><span>{hint}</span></button>
              ))}
            </div>
          </section>

          <section className="acard fcard">
            <h2><Icon name="type" />Шрифт<small>Один шрифт для заголовков, текста, кодов курсов и цифр.</small></h2>
            <div className="fonts">
              {FONTS.map(([k, title, hint, family]) => (
                <button key={k} type="button" className="fontopt" aria-pressed={D.font === k} onClick={() => set({ font: k })}>
                  <span className="fontopt__s" style={{ fontFamily: `${family},sans-serif` }}>Курс {k === 'tech' ? <span style={{ fontFamily: '"Geist Mono",monospace', fontSize: '.82em' }}>CCNA 07.12</span> : 'CCNA · 07.12'}</span>
                  <b>{title}</b><span>{hint}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="acard fcard">
            <h2><Icon name="layers" />Блоки главной страницы<small>Перетащите блок за ручку или двигайте стрелками. Выключенный блок пропадёт с сайта, но не удалится.</small></h2>
            <Blocks sections={D.sections} onChange={sections => set({ sections })} />
          </section>

          <section className="acard fcard">
            <h2><Icon name="palette" />Цвет, тема и фотографии</h2>
            <Field label="Оттенок фирменного цвета">
              <div className="swatches">
                {ACCENTS.map(([k, title, colour]) => (
                  <button key={k} type="button" className="swatch" aria-pressed={D.accent === k} style={{ '--sw': colour } as React.CSSProperties} onClick={() => set({ accent: k })}><i /><span>{title}</span></button>
                ))}
              </div>
            </Field>
            <Field label="Тема для новых посетителей" hint="Посетитель всё равно может переключить тему сам.">
              <Seg value={D.theme} onChange={theme => set({ theme })} options={[['light', 'Светлая'], ['dark', 'Тёмная'], ['auto', 'Как в системе']]} label="Тема" />
            </Field>
            <Field label="Обработка фотографий" hint="Приводит фото из разных съёмок к одному виду: «О центре», новости, страницы.">
              <Seg value={D.photos} onChange={photos => set({ photos })} options={[['natural', 'Как есть'], ['soft', 'Мягкие'], ['mono', 'Чёрно-белые'], ['brand', 'В цвете бренда']]} label="Обработка фотографий" />
            </Field>
          </section>

          <section className="acard fcard">
            <h2><Icon name="monitor" />Первый экран</h2>
            <SwitchRow kind="drow" title="Анимированные нити на фоне" hint="Зелёные линии за заголовком и в каталоге" checked={D.threads} onChange={threads => set({ threads })} />
            {D.threads ? (
              <Field label="Насыщенность нитей">
                <Seg value={D.threadsLevel} onChange={threadsLevel => set({ threadsLevel })} options={[['calm', 'Спокойно'], ['normal', 'Обычно'], ['vivid', 'Ярко']]} label="Насыщенность нитей" />
              </Field>
            ) : null}
            <SwitchRow kind="drow" title="Плашка «Скоро» над заголовком" hint="Ближайший старт из расписания" checked={D.announce} onChange={announce => set({ announce })} />
            <SwitchRow kind="drow" title="Карточки-преимущества" hint="Три карточки справа от заголовка" checked={D.badges} onChange={badges => set({ badges })} />
            <SwitchRow kind="drow" title="Колонка новостей рядом с табло" hint="Три свежие новости справа от ближайших стартов" checked={D.newsHero} onChange={newsHero => set({ newsHero })} />
            <div className="field">
              <label className="flabel" htmlFor="d-rows">Строк в табло стартов: <b>{D.boardRows}</b></label>
              <input type="range" id="d-rows" className="range" min={3} max={8} step={1} value={D.boardRows} onChange={e => set({ boardRows: Number(e.target.value) })} />
            </div>
          </section>

          <section className="acard fcard">
            <h2><Icon name="users" />Блок консультации</h2>
            <Field label="Что показать справа" hint={<>Имена и фото менеджеров — в <A className="link" href="/admin/texts?b=cta">Текстах сайта</A>, фото для вида «Фото» — в <A className="link" href="/admin/media">Медиатеке</A>.</>}>
              <Seg value={D.ctaMode} onChange={ctaMode => set({ ctaMode })} options={[['team', 'Менеджеры офисов'], ['photo', 'Фото']]} label="Что показать справа" />
            </Field>
          </section>

          <section className="acard fcard">
            <h2><Icon name="play" />Анимации</h2>
            <SwitchRow kind="drow" title="Заставка при загрузке" hint="Логотип GTC рисуется, пока сайт загружается. Посетитель видит её один раз за визит." checked={D.preloader} onChange={preloader => set({ preloader })}
              extra={D.preloader ? <button type="button" className="btn btn-ghost btn-sm" onClick={playIntro}>Посмотреть</button> : null} />
            <SwitchRow kind="drow" title="Плавное появление блоков" hint="Блоки мягко выезжают при прокрутке" checked={D.reveal} onChange={reveal => set({ reveal })} />
            <Field label="Лента логотипов">
              <Seg value={D.marquee} onChange={marquee => set({ marquee })} options={[['slow', 'Медленно'], ['normal', 'Обычно'], ['fast', 'Быстро'], ['off', 'Стоит']]} label="Лента логотипов" />
            </Field>
          </section>

          <section className="acard fcard">
            <h2><Icon name="megaphone" />Объявление над меню<small>Посетитель может закрыть объявление — тогда он увидит его снова, только когда текст изменится.</small></h2>
            <LangSwitch />
            <SwitchRow kind="drow" title="Показывать объявление" hint="Зелёная полоса над меню на всех страницах" checked={D.bar.on} onChange={on => bar({ on })} />
            <LocField label="Текст" value={D.bar.text} onChange={text => bar({ text })} maxLength={110} />
            <div className="grid2">
              <LocField label="Текст ссылки" value={D.bar.cta} onChange={cta => bar({ cta })} maxLength={24} />
              <SelectField label="Куда ведёт" value={D.bar.link} onChange={link => bar({ link })} options={[['next', 'Ближайший курс'], ['/courses', 'Каталог курсов'], ['/schedule', 'Расписание'], ['/news', 'Новости'], ['/#vue', 'Экзамены Pearson VUE'], ['', 'Никуда, только текст']]} />
            </div>
          </section>
        </div>
        <PreviewFrame kind="design" data={D} address="/" />
      </div>
      <SaveBar dirty={dirty} saving={saving} onSave={save} onCancel={() => { setD(saved); toast('Изменения отменены'); }} save="Опубликовать"
        clean="Изменений нет · сайт выглядит как в предпросмотре" changed="Есть неопубликованные изменения — они видны только в предпросмотре" />
    </div>
  );
}

export function DesignSection() {
  const settings = useLoad<Settings>('/settings');
  if (!settings.data) return <div className="apage"><LoadState error={settings.error} retry={settings.reload} /></div>;
  return <Editor settings={settings.data} />;
}
