// Shapes of what the admin API returns. Content rows come straight from the database, so the
// keys are column names and every translatable text is { ru, en }.

/** A text in both languages. Russian is required; empty English falls back to Russian on the site. */
export type Loc = { ru: string; en?: string };
export type LocList = { ru: string[]; en?: string[] };
export type Lang = 'ru' | 'en';

export type Role = 'owner' | 'manager' | 'editor';
export type User = { id: string; email: string; name: string; role: Role };
export type UserRow = User & { active: boolean; created_at: string; last_login_at: string | null };

export type VendorFilters = { cat: boolean; dir: boolean; lvl: boolean; len: boolean; ex: boolean; dated: boolean };
export type Vendor = { id: string; position: number; name: Loc; description: Loc; kind: 'authorized' | 'technology' | 'own'; filters: VendorFilters; hidden: boolean };
export type Category = { id: string; vendor_id: string; position: number; name: Loc; hidden: boolean };
export type Direction = { id: string; position: number; name: Loc; icon: string; hidden: boolean };
export type Office = {
  id: string; position: number; city: Loc; country: Loc; address: Loc; tz: string;
  phone: string; phone2: string; phone_cc: string; telegram: string; whatsapp: string; note: Loc;
  /** Not on the site; its course dates are hidden with it. */
  hidden: boolean;
};

export type Seo = { title?: Loc; description?: Loc; index?: boolean; image?: string };
export type Module = { title: Loc; topics: LocList };
export type Level = 'entry' | 'entry_mid' | 'basic' | 'pro' | 'expert';
export type Course = {
  id: string; slug: string; code: string; short_name: string; vendor_id: string; category_id: string | null; direction_id: string | null;
  title: Loc; subtitle: Loc; description: Loc; goals: LocList; outcomes: LocList; audience: LocList; prerequisites: Loc; program: Module[];
  exam: string; level: Level; days: number; hours: number; price: number | null; currency: string; cover: string;
  published: boolean; show_catalog: boolean; show_home: boolean; show_schedule: boolean; seo: Seo;
  created_at: string; updated_at: string;
};
export type Mode = 'offline' | 'online' | 'hybrid';
export type Session = {
  id: string; course_id: string; starts_on: string; office_id: string | null; mode: Mode;
  seats: number; booked: number; auto_seats: boolean; hidden: boolean; created_at: string;
};

export type Block =
  | { type: 'hero'; heading: Loc; text: Loc }
  | { type: 'text'; heading: Loc; text: Loc }
  | { type: 'image'; src: string; caption: Loc }
  | { type: 'gallery'; items: string[] }
  | { type: 'video'; url: string; caption: Loc }
  | { type: 'cta'; heading: Loc; text: Loc; button: Loc }
  | { type: 'stats' };
export type BlockType = Block['type'];
export type DocStatus = 'draft' | 'published';
export type NewsKind = 'event' | 'report' | 'vendor' | 'announce' | 'article';
export type NewsDoc = {
  id: string; slug: string; kind: NewsKind; date: string; title: Loc; excerpt: Loc; cover: string;
  pinned: boolean; registration: boolean; status: DocStatus; blocks: Block[]; seo: Seo; created_at: string; updated_at: string;
};
export type PageDoc = { id: string; slug: string; title: Loc; status: DocStatus; in_menu: boolean; blocks: Block[]; seo: Seo; created_at: string; updated_at: string };
export type Review = { id: string; position: number; visible: boolean; photo: string; name: string; role: Loc; company: Loc; course: string; body: Loc; created_at: string };
export type Redirect = { from_path: string; to_path: string };
export type Media = {
  id: string; kind: 'image' | 'video'; path: string; thumb: string; url: string; name: Loc;
  width: number | null; height: number | null; bytes: number | null; created_at: string;
  /** Places on the site that show this file (from GET /media only). */
  used?: string[];
};

export type LeadStatus = 'new' | 'work' | 'enrolled' | 'declined';
export type LeadKind = 'course' | 'corp' | 'exam' | 'pick' | 'program' | 'event';
export type Lead = {
  id: number; created_at: string; status: LeadStatus; kind: LeadKind; name: string; phone: string; email: string; company: string;
  format: '' | 'offline' | 'online'; seats: number; comment: string; topic: string; note: string; source: string; locale: Lang;
  course: { id: string; slug: string; code: string; title: string } | null;
  session: { id: string; starts_on: string; ends_on: string; office: string | null } | null;
  changed_at: string | null;
  events?: LeadEvent[];
};
export type LeadEvent = { at: string; kind: 'new' | 'status' | 'note'; body: string; channels: string[]; by: string | null };
export type LeadList = { counts: Partial<Record<LeadStatus, number>>; items: Lead[] };

export type FeedKind = 'new' | 'status' | 'seats' | 'full' | 'site';
export type FeedItem = { id: number; at: string; kind: FeedKind; body: string; lead_id: number | null; channels: string[]; by: string | null; unread: boolean };
export type Feed = { unread: number; items: FeedItem[] };

export type Dashboard = {
  new_leads: number; series: number[];
  recent: { id: number; name: string; status: LeadStatus; created_at: string; kind: LeadKind; topic: string; course: string | null }[];
  next: { id: string; starts_on: string; ends_on: string; seats: number; booked: number; title: string; office: string | null } | null;
  few: { name: string; starts_on: string; left: number }[];
  no_price: number; no_program: number; drafts: number; courses: number;
};

// ---- settings ----
export type SectionId = 'logos' | 'dirs' | 'steps' | 'corp' | 'news' | 'vue' | 'about' | 'cta' | 'contacts';
export type Design = {
  sections: { id: SectionId; on: boolean }[];
  accent: 'green' | 'forest' | 'emerald' | 'lime' | 'teal'; theme: 'light' | 'dark' | 'auto'; font: 'geist' | 'onest' | 'manrope' | 'tech';
  photos: 'natural' | 'soft' | 'mono' | 'brand'; threads: boolean; threadsLevel: 'calm' | 'normal' | 'vivid';
  announce: boolean; badges: boolean; boardRows: number; newsHero: boolean; ctaMode: 'team' | 'photo';
  preloader: boolean; reveal: boolean; marquee: 'slow' | 'normal' | 'fast' | 'off';
  bar: { on: boolean; text: Loc; cta: Loc; link: string };
};
export type TitleText = { title: Loc; text: Loc };
export type Texts = {
  eyebrow: Loc; h1: Loc; h1b: Loc; lead: Loc;
  dirsK: Loc; dirsH: Loc;
  stepsK: Loc; stepsH: Loc; steps: TitleText[];
  corpK: Loc; corpH: Loc; corpSub: Loc; corpChecks: TitleText[]; corpBtn: Loc; trusted: Loc[];
  newsK: Loc; newsH: Loc;
  vueK: Loc; vueH: Loc; vueSub: Loc; vueSteps: Loc[]; vueBtn: Loc;
  aboutK: Loc; aboutH: Loc; aboutP1: Loc; aboutP2: Loc; statsOn: boolean; stats: { value: number; suffix: string; label: Loc }[]; caps: Loc[];
  ctaK: Loc; ctaH: Loc; ctaSub: Loc; ctaNote: Loc; team: { name: string; role: Loc; office_id: string; photo: string; telegram: string }[];
  contactsK: Loc; contactsH: Loc; email: string;
  /** The badges beside the first screen's heading; a missing part shows the standard text. */
  badges?: HeroBadges;
};
export type HeroBadges = {
  auth?: { on?: boolean; title?: Loc; sub?: Loc };
  trained?: { on?: boolean; value?: number; suffix?: string; label?: Loc };
  vue?: { on?: boolean; title?: Loc; sub?: Loc };
};
export type FooterColumn = 'learn' | 'center' | 'contact';
export type FooterStandard = 'catalog' | 'schedule' | 'exams' | 'corporate' | 'about' | 'news' | 'reviews' | 'offices' | 'email' | 'phones';
export type FooterLink = { label: Loc; url: string; col: FooterColumn };
export type FooterSettings = { blurb: Loc; copyright: Loc; links: FooterLink[]; hide: FooterStandard[] };
/** Replaced interface texts: «nav.apply» → text, per language. */
export type DictOverrides = { v?: number; ru: Record<string, string>; en: Record<string, string> };
export type SeoPage = { title: Loc; description: Loc; index: boolean };
export type SeoSettings = {
  pages: Record<'home' | 'courses' | 'schedule' | 'news', SeoPage>;
  ga: string; ym: string; webvisor: boolean; gsc: string; ywm: string;
  goals: Record<'lead' | 'phone' | 'messenger' | 'event', boolean>;
};
export type NotifyRule = { admin: boolean; tg: boolean; email: boolean };
export type NotifySettings = {
  events: Record<FeedKind, NotifyRule>;
  telegram?: { chat_id: number; name: string; on: boolean }[];
  email?: { addr: string; on: boolean }[];
};
export type Settings = {
  design: Design; texts: Texts; catalog: { filters: Omit<VendorFilters, 'cat'> }; slots: Record<string, string>; seo: SeoSettings;
  /** Missing until first saved. */
  footer?: FooterSettings;
  dict?: DictOverrides;
  /** Present for owners only. */
  notify?: NotifySettings;
};
export type SettingKey = keyof Settings;
