'use client';
// «Для поисковиков»: the title and description a page shows in Google and Yandex, with a
// preview of the search result. Shared by the course, news and page editors and the SEO screen.
import { useId } from 'react';
import { Mark } from '@/components/Icon';
import { plural } from '@/lib/admin/fmt';
import type { Loc, Seo } from '@/lib/admin/types';
import { Icon, Switch, useLang } from './ui';

/** The search result as it would look. */
export function Snippet({ title, description, path }: { title: string; description: string; path: string }) {
  return (
    <div className="snip" aria-label="Так страница выглядит в поиске">
      <span className="snip__site"><i><Mark /></i><span>Green Train Center<small>greentraincenter.com{path}</small></span></span>
      <span className="snip__t">{title}</span>
      <span className="snip__d">{description || 'Описание не заполнено — поисковик возьмёт случайный кусок текста со страницы.'}</span>
    </div>
  );
}
function Counter({ len, lo, hi }: { len: number; lo: number; hi: number }) {
  return <span className={`cnt ${len > hi ? 'over' : len >= lo ? 'ok' : ''}`}>{len} {plural(len, ['символ', 'символа', 'символов'])} · лучше {lo}–{hi}{len > hi ? ' — обрежется в поиске' : ''}</span>;
}

/**
 * The two SEO fields with counters and the snippet. `fallback` is what the site uses when a field
 * is empty (the page's own title and description, in both languages); `path` is the page address.
 * With `indexable`, a switch lets the page be hidden from search engines.
 */
export function SeoFields({ value, onChange, fallback, path, indexable }: {
  value: Seo; onChange: (v: Seo) => void; fallback: { title: Loc; description: Loc }; path: string; indexable?: boolean;
}) {
  const { lang } = useLang(), idT = useId(), idD = useId();
  const of = (v: Loc | undefined) => ((lang === 'ru' ? v?.ru : v?.en || v?.ru) ?? '').trim();
  const own = (v: Loc | undefined) => (lang === 'ru' ? v?.ru : v?.en) ?? '';
  const set = (key: 'title' | 'description', text: string) => {
    const cur = value[key] ?? { ru: '' };
    onChange({ ...value, [key]: lang === 'ru' ? { ...cur, ru: text } : { ...cur, en: text } });
  };
  const fbTitle = of(fallback.title), fbDesc = of(fallback.description);
  const title = of(value.title) || fbTitle, description = of(value.description) || fbDesc;
  return (
    <>
      <div className="field">
        <label htmlFor={idT}>Заголовок в поиске <span className="langtag">{lang.toUpperCase()}</span></label>
        <input className="input" id={idT} value={own(value.title)} placeholder={fbTitle} maxLength={90} onChange={e => set('title', e.target.value)} />
        <Counter len={title.length} lo={30} hi={60} />
      </div>
      <div className="field">
        <label htmlFor={idD}>Описание в поиске <span className="langtag">{lang.toUpperCase()}</span></label>
        <textarea className="textarea" id={idD} rows={2} value={own(value.description)} placeholder={fbDesc || 'Пара предложений о странице'} maxLength={220} onChange={e => set('description', e.target.value)} />
        <Counter len={description.length} lo={70} hi={160} />
      </div>
      <Snippet title={title} description={description} path={`${lang === 'en' ? '/en' : ''}${path}`} />
      {indexable ? (
        <div className="vrow">
          <span><b>Показывать в поисковиках</b><small>Выключите, если страница служебная и её не должны находить в Google и Яндексе.</small></span>
          <Switch checked={value.index !== false} onChange={index => onChange({ ...value, index })} label="Показывать в поисковиках" />
        </div>
      ) : null}
    </>
  );
}
/** The whole card, as the editors show it. */
export function SeoCard(props: Parameters<typeof SeoFields>[0] & { what?: string }) {
  return (
    <section className="acard fcard">
      <h2><Icon name="globe" />Для поисковиков (SEO)<small>Как {props.what ?? 'страница'} выглядит в Google и Яндексе. Пусто — возьмём из названия и описания.</small></h2>
      <SeoFields {...props} />
    </section>
  );
}
