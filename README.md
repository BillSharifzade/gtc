# Green Train Center — site

The production site of Green Train Center (an IT training centre with offices in Almaty, Bishkek, Tashkent and Dushanbe). It replaces the old WordPress site and follows the concept the client approved (`../gtc/index.html`).

Everything is self-hosted: the site, the API, the database and uploaded media run on our own server. No external hosting, CDN or SaaS is required. The only outside services are optional: Telegram (staff notifications) and analytics counters the client may switch on.

| Part | Folder | Stack |
| --- | --- | --- |
| Site | `web/` | Next.js 16 (App Router, standalone server), React 19, TypeScript, plain CSS |
| API | `api/` | Rust (axum, sqlx), PostgreSQL 17 |
| Deployment | `deploy/`, `compose.prod.yaml` | Docker Compose, Caddy (HTTPS) |

**Status.** Built: the database, the API, the public site in Russian and English, the application forms, the admin panel (`/admin`) and the Docker deployment. Not done: importing real content from the old WordPress site, and a native speaker's review of the English texts (the starting content is the concept's demo data).

## Run it locally

Needs Docker, Rust and Node.js 20.9 or newer.

```bash
docker compose up -d                 # PostgreSQL on 127.0.0.1:55440

cd api
cp .env.example .env
cargo run -- seed                    # first time only: starting content and photos
cargo run -- user add you@example.com --name "Your name"    # first time only: an owner account; prints its password
cargo run                            # API on http://localhost:8080

cd ../web
npm install
npm run dev                          # site on http://localhost:3000 (English at /en), admin panel at /admin
```

Open the admin panel at `http://localhost:3000/admin`, not `127.0.0.1`: the API accepts changes only from the address in `SITE_URL`. For saved changes to show on the site at once, set the same `REVALIDATE_SECRET` in `api/.env` and `web/.env.local`; without it they show within a minute.

Checks:

```bash
cd api && cargo test                         # unit tests
node tests/api.mjs                           # the admin API end to end (needs the dev database and `cargo build`)
cd web && npm run lint && npm run typecheck  # ESLint, then route types + TypeScript
cd web && npm run build                      # production build (does not need the API)
```

Post a test application:

```bash
curl -X POST localhost:8080/api/v1/leads -H 'Content-Type: application/json' \
  -d '{"kind":"pick","name":"Тест Тестов","phone":"+992 90 123 45 67","consent":true}'
```

## Deploy to the server

```bash
git clone https://github.com/BillSharifzade/gtc.git /opt/gtc-site && cd /opt/gtc-site
cp .env.example .env                  # fill in the domain, passwords and the Telegram bot
docker compose -f compose.prod.yaml up -d --build
docker compose -f compose.prod.yaml run --rm api gtc-api seed    # first start only
docker compose -f compose.prod.yaml run --rm api gtc-api user add owner@example.com --name "Name"   # the first owner; prints the password
```

- Point the domain's DNS at the server before starting: Caddy gets the HTTPS certificate by itself.
- Update: `git pull && docker compose -f compose.prod.yaml up -d --build`. Database migrations are applied when the API starts.
- More staff accounts are added by an owner in the admin panel («Пользователи»). `gtc-api user add` with an existing e-mail sets a new password, which is the way back in if the only owner forgets theirs.
- Backups: `deploy/backup.sh` dumps the database and the media folder into `backups/` (the script has a ready cron line). Copy that folder off the server regularly: a backup that lives only on the same disk does not survive losing the disk.
- Restore (on the same server or a freshly installed one, after `up -d --build`):

  ```bash
  docker compose -f compose.prod.yaml stop web api
  docker compose -f compose.prod.yaml exec -T db pg_restore -U gtc -d gtc --clean --if-exists < backups/db_DATE.dump
  docker compose -f compose.prod.yaml run --rm -T api tar -C /data -xzf - < backups/media_DATE.tar.gz
  docker compose -f compose.prod.yaml up -d --force-recreate web api    # recreating `web` also drops its page cache
  ```

  Accounts, sign-in sessions, applications, content and uploaded photos all come back.
- Logs: `docker compose -f compose.prod.yaml logs -f api web caddy`.
- E-mail through Microsoft 365. The API sends through Microsoft Graph over HTTPS, so the server needs no open mail port (many hosts block them) and the domain's DNS stays as it is. An administrator of the organisation's Microsoft 365:
  1. In the Microsoft Entra admin center, «App registrations» → «New registration» (e.g. "GTC website", this organisation only). The overview shows the Application (client) ID and the Directory (tenant) ID.
  2. «Certificates & secrets» → «New client secret». Its value is shown once. A secret expires (at most after 24 months); after that the API log says "Microsoft refused the sign-in" and e-mail stops until a new secret is put in `.env`.
  3. Allow it to send, in one of two ways:
     - for one mailbox only (recommended): grant nothing in Entra, and in Exchange Online PowerShell run
       ```powershell
       New-ServicePrincipal -AppId <client id> -ObjectId <object id of the app in «Enterprise applications»> -DisplayName "GTC website"
       New-ManagementScope -Name "GTC website sender" -RecipientRestrictionFilter "PrimarySmtpAddress -eq 'info@greentraincenter.com'"
       New-ManagementRoleAssignment -App <client id> -Role "Application Mail.Send" -CustomResourceScope "GTC website sender"
       ```
     - or for any mailbox of the organisation: «API permissions» → «Add a permission» → Microsoft Graph → Application permissions → `Mail.Send`, then «Grant admin consent».
  4. In `.env`: `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET` and `MS_SENDER` (the sending mailbox: a user's or a shared one), then `docker compose -f compose.prod.yaml up -d api` and «Отправить тестовое уведомление» in «Уведомления».

## Content from the old site

The starting content in `api/seed/` (vendors, categories, courses, upcoming dates, redirects from old addresses, and the blog's articles in `news.json`) is built from the old WordPress site, greentraincenter.com:

```bash
python3 tools/old-site-import/fetch.py                       # saves the old site's courses and blog into .tmp/old-site/ (about an hour; resumable)
python3 tools/old-site-import/build_seed.py --check          # shows what would be written and what looks odd
python3 tools/old-site-import/build_seed.py                  # writes vendors, categories, courses, dates and redirects
python3 tools/old-site-import/build_news.py                  # writes news.json: the blog posts as articles («Статья»)
cd api && cargo run -- seed --reset                          # loads it (keeps applications and accounts)
```

- The old site's certificate expired on 2026-12-08 and was renewed by 2026-12-14. If it lapses again, `OLD_SITE_INSECURE=1` in front of `fetch.py` skips the check. `fetch.py --posts` saves only the blog, in seconds.
- The blog is in Russian only. Its English is written by hand in `tools/old-site-import/news_en.json`, block for block; `build_news.py` stops if a post and its translation stop matching. List items become paragraphs («— …», «1. …») and links inside the text are dropped, because a text block holds a heading and paragraphs only.
- Taken from the old site as is: names in both languages, codes, duration, price, dates, «Этот курс поможет», the programme, «Вы научитесь», prerequisites, vendor and category. English courses whose Russian version is unpublished there are imported hidden.
- Not on the old site and set by rule in `build_seed.py`: the level, the subject area, and the exam number (only where the text names it). Course pictures: the old site shows one shared classroom photo for every course, so courses keep the drawn cover.
- Every old course and category address, in both languages, becomes a redirect to its new page.
- Run it again before launch if courses were edited on the old site meanwhile. `seed --reset` replaces all content edited in the admin panel (it keeps only applications and accounts), so on a live server import first and edit after.

## How it fits together

```
visitor ──► Caddy (HTTPS) ──┬─► web  (Next.js)  ──► api (server-side data)
                            └─► api  (/api/*, /media/*) ──► PostgreSQL, media folder
```

- **Languages.** Russian is the default and has no prefix (`/courses`); English lives under `/en`. `web/src/proxy.ts` rewrites `/courses` to the internal `/ru/courses` route and redirects old WordPress addresses (table `redirects`) to their new pages. The list is kept in memory and re-read the moment it is edited in the admin panel; a redirect can only lead to a page of this site.
- **Localized content.** Every translatable field is stored as `{"ru": "...", "en": "..."}` in a `jsonb` column. The public API takes `?lang=ru|en` and returns plain strings, falling back to Russian when a translation is empty (`api/src/i18n.rs`). Interface strings live in `web/src/dict/ru.ts` and `en.ts`.
- **Caching.** Pages are rendered on first visit and cached; API responses are cached for 60 seconds (`web/src/lib/api.ts`). After every save in the admin panel the API calls `POST /hooks/revalidate` on the site (internal, protected by `REVALIDATE_SECRET`), so changes show at once.
- **Design settings.** Order and visibility of home-page blocks, accent colour, font, photo treatment, animations and all home-page texts are data (table `settings`), exactly as in the concept's «Внешний вид» and «Тексты сайта» screens.
- **Applications.** `POST /api/v1/leads` validates, rate-limits (8 per minute and 40 per hour per address), ignores bots (honeypot field) and double submits, stores the lead with its history, then notifies staff.
- **Analytics.** Off by default. When a Google Analytics or Yandex Metrika id is entered in the admin panel, the site loads that counter's script from Google or Yandex — the only third-party code a visitor can receive — and reports the goals switched on there (`goal()` in `web/src/lib/client.ts`).

## Admin panel

`/admin` is a single-page app in Russian (`web/src/components/admin/`) that talks to `/api/v1/admin/*`. It follows the admin screens of the approved concept.

- **Accounts.** E-mail and password (Argon2), a session cookie for 14 days. Three roles: owner (everything, including accounts and notifications), manager (applications and the schedule), editor (the site's content and the schedule). Ten wrong passwords from one address lock sign-in for ten minutes.
- **Sections.** Сводка, Заявки (statuses with history, notes, Excel export), Расписание (dates, seats counted by hand or from «Записан» applications), Курсы, Новости, Страницы (built from blocks, drafts, copies), Тексты сайта, Медиатека (photo places, uploads, video links), Отзывы, Внешний вид, Фильтры каталога (vendors, categories, filters, subject areas), SEO и аналитика (snippets, counters, goals, redirects from old addresses), Офисы и контакты, Уведомления, Пользователи.
- **Two languages.** Every translatable field has a Russian and an English value; the switch at the top of a screen chooses which one is being edited. Empty English falls back to Russian on the site.
- **Live preview.** Внешний вид, Тексты сайта, Новости and Страницы show the real site with the unsaved draft next to the form. The draft is stored in the `previews` table for a day and rendered at `/preview/<lang>/<key>`; visitors see nothing until it is saved.
- **Notifications.** Events (new application, status change, few seats left, group full, site changes) go to the bell in the admin panel, to Telegram chats and to e-mail addresses, as set in «Уведомления». A Telegram chat is connected by opening a link the panel gives; e-mail needs either Microsoft 365 (`MS_*`) or a mail server (`SMTP_URL`).
- **Checked on the server.** What the panel refuses, the API refuses too: links and photos that go into the pages, counter ids, time zones, redirects away from the site or from its own sections.
- **Uploads.** Photos are resized to at most 1920 px, get a 480 px thumbnail and are stored in the media folder. A photo that is shown on the site cannot be deleted.

## API

All under `/api/v1`, JSON, `?lang=ru|en` where content is localized.

| Endpoint | Returns |
| --- | --- |
| `GET /site` | vendors with categories (only vendors that have a published course in the catalog), subject areas, offices, menu pages, public settings |
| `GET /courses` | catalog cards with the nearest session |
| `GET /courses/{slug}` | a course: programme, sessions, related courses |
| `GET /sessions?scope=home\|schedule` | upcoming sessions |
| `GET /news`, `GET /news/{slug}` | news and events |
| `GET /pages/{slug}` | a page built from blocks |
| `GET /reviews`, `GET /redirects`, `GET /sitemap` | reviews, old-site redirects, sitemap data |
| `POST /leads` | saves an application |

`GET /healthz` reports whether the API can reach the database. Photos are served at `/media/...`.

The admin panel's endpoints are under `/api/v1/admin` and need a signed-in session; changes are accepted only from the site's own address (`Origin` check).

| Endpoint | Does |
| --- | --- |
| `POST /login`, `POST /logout`, `GET /me`, `POST /me/password` | session and own password |
| `GET/POST /r/{resource}`, `GET/PUT/DELETE /r/{resource}/{id}` | content: `courses`, `sessions`, `news`, `pages`, `reviews`, `vendors`, `categories`, `directions`, `offices`, `redirects` |
| `GET /settings`, `PUT /settings/{key}` | `design`, `texts`, `catalog`, `slots`, `seo`, `notify` |
| `GET /leads`, `GET/PATCH/DELETE /leads/{id}`, `GET /leads.csv` | applications |
| `GET /media`, `POST /media/upload`, `POST /media/video`, `PATCH/DELETE /media/{id}` | media library |
| `GET /dashboard`, `GET /feed`, `POST /feed/seen` | summary and the notification bell |
| `GET/POST /users`, `PATCH/DELETE /users/{id}` | staff accounts (owner) |
| `GET /notify/status`, `POST /notify/telegram-link`, `POST /notify/test` | notification channels (owner) |
| `PUT /preview` | stores a draft for the live preview; `GET /api/v1/preview/{key}` returns it |

## Environment

| Variable | Used by | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | api | PostgreSQL connection string |
| `BIND` | api | listen address, default `127.0.0.1:8080` |
| `MEDIA_DIR`, `SEED_DIR` | api | media folder and seed folder |
| `SITE_TZ` | api | time zone for "today", default `Asia/Almaty` |
| `TRUST_PROXY` | api | `true` behind our reverse proxy (client address from `X-Forwarded-For`) |
| `TELEGRAM_BOT_TOKEN` | api | the bot that sends notifications; chats are connected in the admin panel |
| `TELEGRAM_CHAT_IDS` | api | optional fixed chats that always get notifications (comma-separated ids) |
| `SMTP_URL`, `SMTP_FROM` | api | mail server and sender for e-mail notifications, e.g. `smtps://user:password@mail.example.com` |
| `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET` | api | Microsoft 365 app registration for e-mail through Microsoft Graph; when set (with `MS_SENDER`), `SMTP_URL` is not used |
| `MS_SENDER` | api | the Microsoft 365 mailbox the e-mail is sent from |
| `MS_LOGIN_URL`, `MS_GRAPH_URL` | api | Microsoft's addresses; changed only in tests |
| `WEB_URL` | api | the site as the API reaches it, for the cache refresh; defaults to `SITE_URL` |
| `API_URL` | web | address of the API as the site's server sees it |
| `SITE_URL` | web, api | public address of the site |
| `REVALIDATE_SECRET` | web, api | shared secret for `/hooks/revalidate` |
| `SITE_NOINDEX` | web | `true` keeps a staging copy out of search engines |
