-- Admin panel: activity feed, live-preview drafts, Telegram chat linking, media thumbnails.

-- The bell in the admin panel: new applications, status changes, seat warnings, changes to the site.
create table activity (
  id       bigint generated always as identity primary key,
  at       timestamptz not null default now(),
  kind     text not null check (kind in ('new', 'status', 'seats', 'full', 'site')),
  body     text not null,
  lead_id  bigint references leads (id) on delete cascade,
  actor_id uuid references users (id) on delete set null,
  channels text[] not null default '{}'
);
create index activity_at on activity (at desc);

-- Everything newer than this is "unread" for the user.
alter table users add column feed_seen_at timestamptz not null default now();

-- An unsaved draft shown in the admin panel's live preview: one per user and kind.
create table previews (
  key        uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users (id) on delete cascade,
  kind       text not null check (kind in ('design', 'texts', 'page', 'news', 'course')),
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  unique (user_id, kind)
);

-- One-time codes that connect a Telegram chat to notifications (the bot receives "/start <code>").
create table telegram_links (
  code       text primary key,
  created_by uuid references users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- A small copy of an uploaded photo for lists in the admin panel.
alter table media add column thumb text not null default '';
