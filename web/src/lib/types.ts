// Shapes returned by the API (api/src/public.rs), already reduced to one language.

export type Locale = 'ru' | 'en';

export type FilterGroups = { cat?: boolean; dir: boolean; lvl: boolean; len: boolean; ex: boolean; dated: boolean };

export type Vendor = {
  id: string;
  name: string;
  description: string;
  kind: 'authorized' | 'technology' | 'own';
  filters: FilterGroups;
  categories: { id: string; name: string }[];
};
export type Direction = { id: string; name: string; icon: string };
export type Office = {
  id: string;
  city: string;
  country: string;
  address: string;
  tz: string;
  phone: string;
  /** A second number, shown under the first; may be empty. */
  phone2?: string;
  phone_cc: string;
  telegram: string;
  whatsapp: string;
  /** A short line under the address («совместно с …», hours); may be empty. */
  note?: string;
};

export type SectionId = 'logos' | 'dirs' | 'steps' | 'corp' | 'news' | 'vue' | 'about' | 'cta' | 'contacts';
export type Design = {
  sections: { id: SectionId; on: boolean }[];
  accent: 'green' | 'forest' | 'emerald' | 'lime' | 'teal';
  theme: 'light' | 'dark' | 'auto';
  font: 'geist' | 'onest' | 'manrope' | 'tech';
  photos: 'natural' | 'soft' | 'mono' | 'brand';
  threads: boolean;
  threadsLevel: 'calm' | 'normal' | 'vivid';
  announce: boolean;
  badges: boolean;
  boardRows: number;
  newsHero: boolean;
  ctaMode: 'team' | 'photo';
  preloader: boolean;
  reveal: boolean;
  marquee: 'slow' | 'normal' | 'fast' | 'off';
  bar: { on: boolean; text: string; cta: string; link: string };
};
export type Pair = { title: string; text: string };
export type Texts = {
  eyebrow: string; h1: string; h1b: string; lead: string;
  dirsK: string; dirsH: string;
  stepsK: string; stepsH: string; steps: Pair[];
  corpK: string; corpH: string; corpSub: string; corpChecks: Pair[]; corpBtn: string; trusted: string[];
  newsK: string; newsH: string;
  vueK: string; vueH: string; vueSub: string; vueSteps: string[]; vueBtn: string;
  aboutK: string; aboutH: string; aboutP1: string; aboutP2: string;
  statsOn: boolean; stats: { value: number; suffix: string; label: string }[]; caps: string[];
  ctaK: string; ctaH: string; ctaSub: string; ctaNote: string;
  team: { name: string; role: string; office_id: string; photo: string; telegram: string }[];
  contactsK: string; contactsH: string; email: string;
  /** The badges beside the first screen's heading. Missing parts take the interface texts. */
  badges?: {
    auth?: { on?: boolean; title?: string; sub?: string };
    trained?: { on?: boolean; value?: number; suffix?: string; label?: string };
    vue?: { on?: boolean; title?: string; sub?: string };
  };
};
/** Where an extra footer link goes: «Обучение», «Центр» or «Связаться». */
export type FooterColumn = 'learn' | 'center' | 'contact';
/** Standard footer links that can be hidden in the admin panel. */
export type FooterStandard = 'catalog' | 'schedule' | 'exams' | 'corporate' | 'about' | 'news' | 'reviews' | 'offices' | 'email' | 'phones';
export type FooterSettings = {
  blurb?: string;
  copyright?: string;
  links?: { label: string; url: string; col: FooterColumn }[];
  hide?: FooterStandard[];
};
/** Interface texts replaced in the admin panel, by language: «nav.apply» → text. Both languages come to every site. */
export type DictOverrides = { v?: number; ru?: Record<string, string>; en?: Record<string, string> };
export type SeoPage = { title: string; description: string; index: boolean };
export type Settings = {
  design: Design;
  texts: Texts;
  catalog: { filters: FilterGroups };
  slots: Record<string, string>;
  seo: { pages: Record<string, SeoPage>; ga: string; ym: string; webvisor: boolean; gsc: string; ywm: string; goals: Record<string, boolean> };
  footer?: FooterSettings;
  dict?: DictOverrides;
};
export type Site = {
  vendors: Vendor[];
  directions: Direction[];
  offices: Office[];
  menu_pages: { slug: string; title: string }[];
  settings: Settings;
};

export type Level = 'entry' | 'entry_mid' | 'basic' | 'pro' | 'expert';
export type Mode = 'offline' | 'online' | 'hybrid';
export type SessionCore = { id: string; starts_on: string; office_id: string | null; mode: Mode; seats: number; booked: number };
export type CourseSession = SessionCore & { ends_on: string };
export type BoardSession = CourseSession & {
  course: { slug: string; code: string; short_name: string; title: string; subtitle: string; vendor_id: string; days: number };
};

export type CourseCard = {
  slug: string; code: string; short_name: string;
  vendor_id: string; category_id: string | null; direction_id: string | null;
  title: string; subtitle: string; level: Level; days: number; hours: number;
  price: number | null; currency: string; exam: string; show_home: boolean; has_program: boolean;
  next: SessionCore | null;
};
export type Seo = { title?: string; description?: string; index?: boolean; og?: string };
export type Course = {
  slug: string; code: string; short_name: string; title: string; subtitle: string; description: string;
  goals: string[]; outcomes: string[]; audience: string[]; prerequisites: string; program: { title: string; topics: string[] }[];
  exam: string; level: Level; days: number; hours: number; price: number | null; currency: string;
  cover: string; seo: Seo; updated_at: string;
  vendor: { id: string; name: string; kind: Vendor['kind'] };
  category: { id: string; name: string } | null;
  direction: { id: string; name: string } | null;
  sessions: CourseSession[];
  related: { slug: string; code: string; title: string; next: { starts_on: string; office_id: string | null } | null }[];
};

export type NewsKind = 'event' | 'report' | 'vendor' | 'announce' | 'article';
export type Block =
  | { type: 'hero'; heading: string; text: string }
  | { type: 'text'; heading: string; text: string }
  | { type: 'image'; src: string; caption: string }
  | { type: 'gallery'; items: string[] }
  | { type: 'video'; url: string; caption: string }
  | { type: 'cta'; heading: string; text: string; button: string }
  | { type: 'stats' };
export type NewsCard = {
  slug: string; kind: NewsKind; date: string; title: string; excerpt: string; cover: string;
  pinned: boolean; registration: boolean; upcoming: boolean; has_gallery: boolean;
};
export type NewsItem = Omit<NewsCard, 'pinned' | 'has_gallery'> & { blocks: Block[]; seo: Seo; updated_at: string };
export type Page = { slug: string; title: string; blocks: Block[]; seo: Seo; updated_at: string };
export type Review = { id: string; photo: string; name: string; role: string; company: string; course: string; body: string };
