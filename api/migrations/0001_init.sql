-- Green Train Center: initial schema.
--
-- Localized text is stored as jsonb {"ru": "...", "en": "..."} (lists as {"ru": [...], "en": [...]}).
-- The public API resolves it to one language and falls back to Russian when a translation is empty.

create function set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- Site-wide settings edited in the admin panel: design, texts, catalog, slots, seo, notify.
create table settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);
create trigger settings_updated before update on settings for each row execute function set_updated_at();

create table vendors (
  id          text primary key check (id ~ '^[a-z0-9-]+$'),
  position    int not null default 0,
  name        jsonb not null,
  description jsonb not null default '{"ru": ""}',
  -- authorized: official vendor courses; technology: courses on a vendor's technology; own: the centre's own programmes
  kind        text not null default 'authorized' check (kind in ('authorized', 'technology', 'own')),
  -- which catalog filters a visitor sees on this vendor's tab
  filters     jsonb not null default '{"cat": true, "dir": false, "lvl": true, "len": false, "ex": true, "dated": true}'
);

create table vendor_categories (
  id        text primary key check (id ~ '^[a-z0-9-]+$'),
  vendor_id text not null references vendors (id) on delete cascade,
  position  int not null default 0,
  name      jsonb not null
);
create index vendor_categories_vendor on vendor_categories (vendor_id, position);

create table directions (
  id       text primary key check (id ~ '^[a-z0-9-]+$'),
  position int not null default 0,
  name     jsonb not null,
  icon     text not null default 'tag'
);

create table offices (
  id       text primary key check (id ~ '^[a-z0-9-]+$'),
  position int not null default 0,
  city     jsonb not null,
  country  jsonb not null,
  address  jsonb not null,
  tz       text not null,
  phone    text not null,
  phone_cc text not null,
  telegram text not null default '',
  whatsapp text not null default ''
);

create table courses (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  code          text not null default '',
  short_name    text not null default '',
  vendor_id     text not null references vendors (id),
  category_id   text references vendor_categories (id) on delete set null,
  direction_id  text references directions (id) on delete set null,
  title         jsonb not null,
  subtitle      jsonb not null default '{"ru": ""}',
  description   jsonb not null default '{"ru": ""}',
  audience      jsonb not null default '{"ru": []}',
  prerequisites jsonb not null default '{"ru": ""}',
  -- [{"title": {ru, en}, "topics": {"ru": [...], "en": [...]}}]
  program       jsonb not null default '[]',
  exam          text not null default '',
  level         text not null default 'pro' check (level in ('entry', 'entry_mid', 'basic', 'pro', 'expert')),
  days          int not null default 5 check (days between 1 and 60),
  hours         int not null default 40 check (hours between 1 and 600),
  price         numeric(12, 2) check (price is null or price >= 0),
  currency      text not null default 'USD' check (currency in ('USD', 'KZT', 'KGS', 'UZS', 'TJS')),
  cover         text not null default '',
  published     boolean not null default true,
  -- where a published course appears
  show_catalog  boolean not null default true,
  show_home     boolean not null default true,
  show_schedule boolean not null default true,
  -- {"title": {ru, en}, "description": {ru, en}, "index": true, "og": "/media/..."}
  seo           jsonb not null default '{}',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index courses_vendor on courses (vendor_id);
create trigger courses_updated before update on courses for each row execute function set_updated_at();

-- A dated run of a course. office_id null means online.
create table course_sessions (
  id         uuid primary key default gen_random_uuid(),
  course_id  uuid not null references courses (id) on delete cascade,
  starts_on  date not null,
  office_id  text references offices (id) on delete restrict,
  mode       text not null default 'offline' check (mode in ('offline', 'online', 'hybrid')),
  seats      int not null default 12 check (seats between 1 and 500),
  booked     int not null default 0 check (booked >= 0),
  -- true: booked is counted from leads with the status "enrolled" instead of the booked column
  auto_seats boolean not null default false,
  created_at timestamptz not null default now()
);
create index course_sessions_start on course_sessions (starts_on);
create index course_sessions_course on course_sessions (course_id, starts_on);

create table news (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  kind         text not null check (kind in ('event', 'report', 'vendor', 'announce')),
  date         date not null,
  title        jsonb not null,
  excerpt      jsonb not null default '{"ru": ""}',
  cover        text not null default '',
  pinned       boolean not null default false,
  registration boolean not null default false,
  status       text not null default 'draft' check (status in ('draft', 'published')),
  -- [{"type": "text" | "image" | "gallery" | "video" | "cta" | "stats" | "hero", ...}]
  blocks       jsonb not null default '[]',
  seo          jsonb not null default '{}',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index news_date on news (date desc);
create trigger news_updated before update on news for each row execute function set_updated_at();

create table pages (
  id         uuid primary key default gen_random_uuid(),
  slug       text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title      jsonb not null,
  status     text not null default 'draft' check (status in ('draft', 'published')),
  in_menu    boolean not null default false,
  blocks     jsonb not null default '[]',
  seo        jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger pages_updated before update on pages for each row execute function set_updated_at();

create table reviews (
  id         uuid primary key default gen_random_uuid(),
  position   int not null default 0,
  visible    boolean not null default true,
  photo      text not null default '',
  name       text not null,
  role       jsonb not null default '{"ru": ""}',
  company    jsonb not null default '{"ru": ""}',
  course     text not null default '',
  body       jsonb not null,
  created_at timestamptz not null default now()
);

-- The media library. Images live in MEDIA_DIR and are served at /media/...; videos are links.
create table media (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null default 'image' check (kind in ('image', 'video')),
  path       text not null default '',
  url        text not null default '',
  name       jsonb not null default '{"ru": ""}',
  width      int,
  height     int,
  bytes      bigint,
  created_at timestamptz not null default now()
);
create unique index media_path on media (path) where path <> '';

-- Old-site addresses that must keep working (301).
create table redirects (
  from_path  text primary key check (from_path ~ '^/'),
  to_path    text not null check (to_path ~ '^/'),
  created_at timestamptz not null default now()
);

-- Admin panel accounts.
create table users (
  id            uuid primary key default gen_random_uuid(),
  email         text not null,
  name          text not null default '',
  role          text not null default 'manager' check (role in ('owner', 'manager', 'editor')),
  password_hash text not null,
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  last_login_at timestamptz
);
create unique index users_email on users (lower(email));

create table auth_sessions (
  token_hash bytea primary key,
  user_id    uuid not null references users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  user_agent text not null default ''
);
create index auth_sessions_user on auth_sessions (user_id);

create table leads (
  id           bigint generated always as identity primary key,
  created_at   timestamptz not null default now(),
  status       text not null default 'new' check (status in ('new', 'work', 'enrolled', 'declined')),
  kind         text not null check (kind in ('course', 'corp', 'exam', 'pick', 'program', 'event')),
  name         text not null,
  phone        text not null,
  phone_digits text not null,
  email        text not null default '',
  company      text not null default '',
  course_id    uuid references courses (id) on delete set null,
  session_id   uuid references course_sessions (id) on delete set null,
  news_id      uuid references news (id) on delete set null,
  format       text not null default '',
  seats        int not null default 1 check (seats between 1 and 500),
  comment      text not null default '',
  topic        text not null default '',
  note         text not null default '',
  source       text not null default 'site',
  locale       text not null default 'ru'
);
create index leads_created on leads (created_at desc);
create index leads_status on leads (status, created_at desc);
create index leads_enrolled on leads (session_id) where status = 'enrolled';
create index leads_phone on leads (phone_digits, created_at desc);

-- History of a lead: when it arrived, who changed its status, notes.
create table lead_events (
  id       bigint generated always as identity primary key,
  lead_id  bigint not null references leads (id) on delete cascade,
  at       timestamptz not null default now(),
  kind     text not null check (kind in ('new', 'status', 'note')),
  body     text not null default '',
  actor_id uuid references users (id) on delete set null,
  channels text[] not null default '{}'
);
create index lead_events_lead on lead_events (lead_id, at);

-- Seats taken in a session: counted from enrolled leads when auto_seats is on.
create function session_booked(s course_sessions) returns int language sql stable as $$
  select case
    when s.auto_seats then least(s.seats, coalesce((select sum(l.seats)::int from leads l where l.session_id = s.id and l.status = 'enrolled'), 0))
    else least(s.seats, s.booked)
  end
$$;
